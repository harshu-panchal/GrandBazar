import mongoose from "mongoose";
import Order from "../models/order.js";
import Product from "../models/product.js";
import Store from "../models/store.js";
import User from "../models/customer.js";
import DeliveryAssignment from "../models/deliveryAssignment.js";
import GuestCourierAssignment from "../models/guestCourierAssignment.js";
import {
  WORKFLOW_STATUS,
  legacyStatusFromWorkflow,
  DEFAULT_SELLER_TIMEOUT_MS,
  DEFAULT_SCHEDULED_SELLER_TIMEOUT_MS,
  FULFILLMENT_TYPE,
} from "../constants/orderWorkflow.js";
import { requireCanonicalOrderId } from "../utils/orderLookup.js";
import {
  releaseReservedStockForOrder,
  reserveStockForItems,
  computeStockReservationWindow,
} from "./stockService.js";
import {
  removeSellerTimeoutJob,
  removeDeliveryTimeoutJob,
  scheduleSellerTimeoutJob,
} from "./orderWorkflowService.js";
import { removeOrderActivationJob } from "./orderSchedulingService.js";
import { emitToSeller, emitOrderStatusUpdate } from "./orderSocketEmitter.js";
import { emitNotificationEvent } from "../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";
import { isStoreOperationallyOpen } from "./deliveryOptionResolver.js";
import { calculateDistance } from "../utils/helper.js";
import { buildCheckoutPricingSnapshot } from "./checkoutPricingService.js";
import { freezeFinancialSnapshot } from "./finance/orderFinanceService.js";
import { keepSplitDeliveryFee } from "./finance/splitDeliveryFee.js";
import { debitWallet, creditWallet } from "./finance/walletService.js";
import { createLedgerEntry } from "./finance/ledgerService.js";
import { issueCreditNoteAndRefund } from "./orderPriceAdjustmentService.js";
import { OWNER_TYPE, LEDGER_TRANSACTION_TYPE, LEDGER_DIRECTION } from "../constants/finance.js";
import { roundCurrency } from "../utils/money.js";
import {
  canReassignOrderBeforeDelivery,
  workflowStatusForReassignment,
} from "./orderReassignmentEligibility.js";

function assertOrderCanBeReassigned(order) {
  const workflowStatus = workflowStatusForReassignment(order);
  if (!canReassignOrderBeforeDelivery(order)) {
    throw httpError(
      `Order cannot be reassigned after it is ${workflowStatus.toLowerCase()}`,
      400,
    );
  }
  return workflowStatus;
}

function toId(value) {
  if (!value) return "";
  if (typeof value === "object" && value._id) return String(value._id);
  return String(value);
}

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function resolveOrderCustomerCoords(order) {
  const lat = Number(order?.address?.location?.lat);
  const lng = Number(order?.address?.location?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { valid: false, lat: null, lng: null };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { valid: false, lat: null, lng: null };
  }
  return { valid: true, lat, lng };
}

function getStoreCoords(store) {
  const coords = store?.location?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    return { valid: false, lat: null, lng: null };
  }
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { valid: false, lat: null, lng: null };
  }
  return { valid: true, lat, lng };
}

/**
 * Store must fall inside its own serviceRadius from the customer's delivery pin.
 */
function evaluateStoreInCustomerRange(store, customerLat, customerLng) {
  const storeCoords = getStoreCoords(store);
  if (!storeCoords.valid) {
    return {
      inCustomerRange: false,
      distanceKm: null,
      serviceRadiusKm: Number(store?.serviceRadius) || 5,
      rangeReason: "Store location missing",
    };
  }

  const distanceKm =
    Math.round(
      calculateDistance(customerLat, customerLng, storeCoords.lat, storeCoords.lng) * 10,
    ) / 10;
  const serviceRadiusKm = Number(store?.serviceRadius) || 5;
  const inCustomerRange = distanceKm <= serviceRadiusKm;

  return {
    inCustomerRange,
    distanceKm,
    serviceRadiusKm,
    rangeReason: inCustomerRange
      ? null
      : `Out of range (${distanceKm} km > ${serviceRadiusKm} km service radius)`,
  };
}

function productCoversOrderQty(product, qty, variantSku = "") {
  if (!product) return false;
  const need = Number(qty || 0);
  if (variantSku) {
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const hit = variants.find(
      (variant) => String(variant?.sku || "").trim() === variantSku,
    );
    if (!hit) return false;
    return Number(hit.stock || 0) >= need;
  }
  return Number(product.stock || 0) >= need;
}

async function loadOrderForReassign(orderId) {
  const canonical = await requireCanonicalOrderId(orderId);
  const order = await Order.findOne({ orderId: canonical });
  if (!order) throw httpError("Order not found", 404);
  return order;
}

/**
 * Resolve each order line to a product on the target store via catalogProductId,
 * then re-price the whole set against the target store's OWN live catalog
 * prices (not the original store's) via buildCheckoutPricingSnapshot —
 * different stores can price the same catalog product differently, and the
 * customer should end up paying/owing what the NEW store actually charges,
 * with the difference settled explicitly rather than silently carried over.
 */
async function resolveAndRepriceForTargetStore(order, targetStoreId, { session = null } = {}) {
  const sourceProductIds = order.items
    .map((item) => item.product)
    .filter(Boolean);

  const sourceProducts = await Product.find({ _id: { $in: sourceProductIds } })
    .select("_id catalogProductId name variants")
    .session(session || null)
    .lean();

  const sourceById = new Map(
    sourceProducts.map((product) => [String(product._id), product]),
  );

  const catalogIds = sourceProducts
    .map((product) => product.catalogProductId)
    .filter(Boolean)
    .map(String);

  if (!catalogIds.length) {
    throw httpError(
      "Order items are not linked to catalog products, so they cannot be auto-moved to another store.",
      400,
    );
  }

  const targetProducts = await Product.find({
    sellerId: targetStoreId,
    catalogProductId: { $in: catalogIds },
    status: "active",
    isPublished: { $ne: false },
  })
    .select("_id catalogProductId name mainImage price salePrice stock variants")
    .session(session || null)
    .lean();

  const targetByCatalogId = new Map(
    targetProducts.map((product) => [
      String(product.catalogProductId),
      product,
    ]),
  );

  const pricingInputItems = [];
  const reservePayload = [];
  const missing = [];

  for (const item of order.items) {
    const source = sourceById.get(String(item.product));
    if (!source?.catalogProductId) {
      missing.push({
        name: item.name || "Unknown item",
        reason: "No catalogProductId on source product",
      });
      continue;
    }

    const catalogId = String(source.catalogProductId);
    const target = targetByCatalogId.get(catalogId);
    if (!target) {
      missing.push({
        name: item.name || source.name || "Unknown item",
        catalogProductId: catalogId,
        reason: "Target store does not sell this catalog product",
      });
      continue;
    }

    const variantSku = String(item.variantSku || item.variantSlot || "").trim();
    if (variantSku) {
      const variants = Array.isArray(target.variants) ? target.variants : [];
      const hit = variants.find(
        (variant) => String(variant?.sku || "").trim() === variantSku,
      );
      if (!hit) {
        missing.push({
          name: item.name || target.name,
          catalogProductId: catalogId,
          reason: `Variant ${variantSku} not found on target store product`,
        });
        continue;
      }
      if (Number(hit.stock || 0) < Number(item.quantity || 0)) {
        missing.push({
          name: item.name || target.name,
          catalogProductId: catalogId,
          reason: `Insufficient variant stock (need ${item.quantity}, have ${hit.stock || 0})`,
        });
        continue;
      }
    } else if (Number(target.stock || 0) < Number(item.quantity || 0)) {
      missing.push({
        name: item.name || target.name,
        catalogProductId: catalogId,
        reason: `Insufficient stock (need ${item.quantity}, have ${target.stock || 0})`,
      });
      continue;
    }

    // No price here — pricingInputItems below is built with no price
    // override, so buildCheckoutPricingSnapshot falls back to the target
    // product's own live price instead of carrying over the old store's.
    pricingInputItems.push({
      product: target._id,
      variantSku: variantSku || "",
      quantity: item.quantity,
    });

    reservePayload.push({
      productId: target._id,
      productName: item.name || target.name,
      quantity: item.quantity,
      variantSku,
    });
  }

  if (missing.length) {
    const err = httpError(
      `Cannot reassign: ${missing.length} item(s) unavailable on target store`,
      409,
    );
    err.details = { missing };
    throw err;
  }

  const pricingSnapshot = await buildCheckoutPricingSnapshot({
    orderItems: pricingInputItems,
    address: order.address,
    tipAmount: Number(order.pricing?.tip || order.paymentBreakdown?.tipTotal || 0),
    discountTotal: Number(order.pricing?.discount || order.paymentBreakdown?.discountTotal || 0),
    session,
    // Candidate distance/service-radius is advisory only for admin
    // reassignment (see getOrderReassignCandidates) — must not block pricing
    // or confirmation the way it blocks a real customer checkout.
    skipRadiusCheck: true,
  });

  const sellerEntry = pricingSnapshot.sellerBreakdownEntries.find(
    (e) => String(e.sellerId) === String(targetStoreId),
  );
  if (!sellerEntry) {
    throw httpError("Unable to price this order against the target store", 400);
  }
  sellerEntry.breakdown = keepSplitDeliveryFee(order, sellerEntry.breakdown);

  const remappedItems = sellerEntry.items.map((item) => ({
    product: item.productId,
    name: item.productName,
    quantity: item.quantity,
    price: item.price,
    variantSlot: item.variantSku || undefined,
    image: item.image || "",
  }));

  const previousGrandTotal = Number(order.paymentBreakdown?.grandTotal || order.pricing?.total || 0);
  const newGrandTotal = Number(sellerEntry.breakdown?.grandTotal || 0);
  const delta = roundCurrency(newGrandTotal - previousGrandTotal);
  const direction = delta > 0.005 ? "increase" : delta < -0.005 ? "decrease" : "none";

  return {
    remappedItems,
    reservePayload,
    breakdown: sellerEntry.breakdown,
    previousGrandTotal,
    newGrandTotal,
    delta: Math.abs(delta),
    direction,
  };
}

async function clearDeliveryState(order, { session = null } = {}) {
  await DeliveryAssignment.updateMany(
    {
      orderId: order.orderId,
      status: { $in: ["broadcasting", "assigned"] },
    },
    {
      $set: {
        status: "superseded",
        meta: {
          supersededAt: new Date(),
          supersedeReason: "admin_store_reassign",
        },
      },
    },
    session ? { session } : {},
  );
  if (order.guestCourierAssignment) {
    await GuestCourierAssignment.updateOne(
      { _id: order.guestCourierAssignment, status: { $in: ["email_pending", "active", "email_failed"] } },
      { $set: { status: "revoked", revokedAt: new Date(), revocationReason: "Order store was reassigned" }, $inc: { tokenVersion: 1 } },
      session ? { session } : {},
    );
  }
}

function sellerTimeoutMsForOrder(order) {
  if (
    order.fulfillmentType === FULFILLMENT_TYPE.SCHEDULED ||
    order.fulfillmentType === FULFILLMENT_TYPE.PREORDER
  ) {
    return DEFAULT_SCHEDULED_SELLER_TIMEOUT_MS();
  }
  return DEFAULT_SELLER_TIMEOUT_MS();
}

/**
 * List all active approved stores. Product/stock compatibility determines
 * whether a store is selectable; delivery range is advisory for Admin.
 */
export async function getOrderReassignCandidates(orderId) {
  const order = await loadOrderForReassign(orderId);
  const workflowStatus = assertOrderCanBeReassigned(order);

  const customer = resolveOrderCustomerCoords(order);

  const sourceProductIds = order.items.map((item) => item.product).filter(Boolean);
  const sourceProducts = await Product.find({ _id: { $in: sourceProductIds } })
    .select("_id catalogProductId")
    .lean();
  const sourceById = new Map(
    sourceProducts.map((product) => [String(product._id), product]),
  );

  const catalogIds = [
    ...new Set(
      sourceProducts
        .map((product) => product.catalogProductId)
        .filter(Boolean)
        .map(String),
    ),
  ];

  if (!catalogIds.length) {
    return {
      orderId: order.orderId,
      currentStoreId: toId(order.seller),
      requiredCatalogCount: 0,
      candidates: [],
      message: "Order has no catalog-linked products to match against other stores.",
    };
  }

  const lineRequirementMap = new Map();
  for (const item of order.items) {
    const source = sourceById.get(String(item.product));
    if (!source?.catalogProductId) continue;
    const catalogId = String(source.catalogProductId);
    const variantSku = String(item.variantSku || item.variantSlot || "").trim();
    const key = `${catalogId}::${variantSku}`;
    const existing = lineRequirementMap.get(key);
    if (existing) {
      existing.quantity += Number(item.quantity || 0);
    } else {
      lineRequirementMap.set(key, {
        catalogId,
        quantity: Number(item.quantity || 0),
        variantSku,
      });
    }
  }
  const lineRequirements = [...lineRequirementMap.values()];

  const currentStoreId = toId(order.seller);
  const stores = await Store.find({
    _id: { $ne: currentStoreId },
    isActive: true,
    isVerified: true,
    applicationStatus: "approved",
  })
    .select("_id shopName name address locality location serviceRadius isOpen availability timezone ownerId")
    .limit(200)
    .lean();

  const storeIds = stores.map((store) => String(store._id));
  const matchedProducts = await Product.find({
    sellerId: { $in: storeIds },
    catalogProductId: { $in: catalogIds },
    status: "active",
    isPublished: { $ne: false },
  })
    .select("sellerId catalogProductId stock variants")
    .lean();

  const byStore = new Map();
  for (const product of matchedProducts) {
    const sid = String(product.sellerId);
    if (!byStore.has(sid)) byStore.set(sid, []);
    byStore.get(sid).push(product);
  }

  const candidates = [];
  for (const store of stores) {
    const sid = String(store._id);
    const products = byStore.get(sid) || [];
    const byCatalog = new Map(
      products.map((product) => [String(product.catalogProductId), product]),
    );

    let matchedCount = 0;
    let stockOk = true;
    const requiredLineCount = lineRequirements.length || catalogIds.length;

    for (const line of lineRequirements) {
      const product = byCatalog.get(line.catalogId);
      if (!product) {
        stockOk = false;
        continue;
      }
      matchedCount += 1;
      if (!productCoversOrderQty(product, line.quantity, line.variantSku)) {
        stockOk = false;
      }
    }

    const coveragePct = Math.round(
      (matchedCount / Math.max(requiredLineCount, 1)) * 100,
    );
    const range = customer.valid
      ? evaluateStoreInCustomerRange(store, customer.lat, customer.lng)
      : {
          inCustomerRange: null,
          distanceKm: null,
          serviceRadiusKm: Number(store?.serviceRadius) || 5,
          rangeReason: "Customer delivery location unavailable",
        };
    const productsAvailable = coveragePct === 100 && stockOk;
    // Do not send irrelevant stores to the Admin UI. A candidate must carry
    // every ordered catalog product/variant and have enough live stock for
    // the full requested quantity.
    if (!productsAvailable) continue;
    const openState = isStoreOperationallyOpen(store);

    candidates.push({
      storeId: sid,
      shopName: store.shopName || store.name || "Store",
      locality: store.locality || store.address || "",
      isOpenNow: Boolean(openState.open),
      openReason: openState.reason || null,
      matchedCatalogCount: matchedCount,
      requiredCatalogCount: requiredLineCount,
      coveragePct,
      stockOk,
      productsAvailable,
      inCustomerRange: range.inCustomerRange,
      distanceKm: range.distanceKm,
      serviceRadiusKm: range.serviceRadiusKm,
      rangeReason: range.rangeReason,
      canReassign: true,
    });
  }

  // Price each eligible candidate against its own catalog so the admin can
  // see the difference before choosing — read-only, nothing saved here.
  // Never lets a pricing hiccup for one candidate break the whole list.
  await Promise.all(
    candidates
      .filter((c) => c.canReassign)
      .map(async (candidate) => {
        try {
          const priced = await resolveAndRepriceForTargetStore(order, candidate.storeId);
          candidate.repricedTotal = priced.newGrandTotal;
          candidate.priceDelta = priced.delta;
          candidate.priceDirection = priced.direction;
        } catch {
          candidate.repricedTotal = null;
          candidate.priceDelta = null;
          candidate.priceDirection = null;
        }
      }),
  );

  candidates.sort((a, b) => {
    if (a.canReassign !== b.canReassign) return a.canReassign ? -1 : 1;
    if (a.inCustomerRange !== b.inCustomerRange) {
      return a.inCustomerRange ? -1 : 1;
    }
    if (
      a.distanceKm != null &&
      b.distanceKm != null &&
      a.distanceKm !== b.distanceKm
    ) {
      return a.distanceKm - b.distanceKm;
    }
    if (b.coveragePct !== a.coveragePct) return b.coveragePct - a.coveragePct;
    if (a.isOpenNow !== b.isOpenNow) return a.isOpenNow ? -1 : 1;
    return String(a.shopName).localeCompare(String(b.shopName));
  });

  return {
    orderId: order.orderId,
    currentStoreId,
    workflowStatus,
    requiredCatalogCount: lineRequirements.length || catalogIds.length,
    customerLocation: { lat: customer.lat, lng: customer.lng },
    candidates,
    message: candidates.length
      ? null
      : "No other active store has every ordered product/variant in the required quantity.",
  };
}

/**
 * Admin moves an order to another store when the original seller/store is unavailable.
 */
export async function adminReassignOrderToStore({
  orderId,
  targetStoreId,
  adminId,
  note = "",
  reason = "seller_unavailable",
  // Required only when the target store's live prices total more than what
  // the customer already paid/owes — admin's choice at confirmation time,
  // per the product decision this was built against (never assumed).
  priceDifferenceHandling = null,
}) {
  if (!targetStoreId || !mongoose.Types.ObjectId.isValid(String(targetStoreId))) {
    throw httpError("Valid targetStoreId is required", 400);
  }

  const order = await loadOrderForReassign(orderId);
  const workflowStatus = assertOrderCanBeReassigned(order);

  const fromStoreId = toId(order.seller);
  const toStoreId = String(targetStoreId);
  if (fromStoreId === toStoreId) {
    throw httpError("Target store is the same as the current store", 400);
  }

  const targetStore = await Store.findById(toStoreId)
    .select(
      "_id shopName name ownerId isActive isVerified applicationStatus location serviceRadius",
    )
    .lean();
  if (!targetStore) throw httpError("Target store not found", 404);
  if (!targetStore.isActive || !targetStore.isVerified) {
    throw httpError("Target store is not active/verified", 400);
  }
  if (targetStore.applicationStatus && targetStore.applicationStatus !== "approved") {
    throw httpError("Target store is not approved", 400);
  }

  const fromStore = fromStoreId
    ? await Store.findById(fromStoreId).select("_id shopName name").lean()
    : null;
  const fromShopName = fromStore?.shopName || fromStore?.name || "Previous store";
  const toShopName = targetStore.shopName || targetStore.name || "New store";

  const session = await mongoose.startSession();
  let updatedOrder;
  try {
    session.startTransaction();

    const locked = await Order.findOne({ orderId: order.orderId }).session(session);
    if (!locked) throw httpError("Order not found", 404);
    assertOrderCanBeReassigned(locked);
    if (toId(locked.seller) !== fromStoreId) {
      throw httpError("Order seller changed concurrently. Refresh and retry.", 409);
    }

    const {
      remappedItems,
      reservePayload,
      breakdown: newBreakdown,
      newGrandTotal,
      delta,
      direction,
    } = await resolveAndRepriceForTargetStore(locked, toStoreId, { session });

    if (direction === "increase" && !priceDifferenceHandling) {
      throw httpError(
        "Choose how to handle the price increase (customer pays or platform absorbs) before reassigning this order.",
        400,
      );
    }

    // Settle the price difference BEFORE locked.items/pricing are overwritten
    // below — issueCreditNoteAndRefund and the wallet-funded-portion credit
    // both need to read the order's still-original payment figures, same
    // ordering orderPriceAdjustmentService.js's finalizePendingAdjustment uses.
    let walletCreditedToCustomer = 0;
    let walletDebitedFromCustomer = 0;
    let codPendingAdded = 0;
    let platformAbsorbedAmount = 0;
    let pendingCodDue = null;
    const reassignmentNote = note || `Reassigned from ${fromShopName} to ${toShopName} (${reason})`;

    if (direction === "decrease") {
      await issueCreditNoteAndRefund(locked, delta, reassignmentNote, "admin");
      walletCreditedToCustomer = delta;
    } else if (direction === "increase" && priceDifferenceHandling === "platform_absorbs") {
      await debitWallet({
        ownerType: OWNER_TYPE.ADMIN,
        ownerId: null,
        amount: delta,
        bucket: "available",
        session,
      });
      await createLedgerEntry(
        {
          orderId: locked._id,
          actorType: OWNER_TYPE.ADMIN,
          actorId: adminId || null,
          type: LEDGER_TRANSACTION_TYPE.ADJUSTMENT,
          direction: LEDGER_DIRECTION.DEBIT,
          amount: delta,
          description: "Platform absorbed store-reassignment price increase",
          reference: `REASSIGN-${locked.orderId}-${Date.now()}`,
        },
        { session },
      );
      platformAbsorbedAmount = delta;
    } else if (direction === "increase" && priceDifferenceHandling === "customer_pays") {
      const customerDoc = await User.findById(locked.customer).select("walletBalance").session(session);
      const customerWalletBalance = Number(customerDoc?.walletBalance || 0);
      const walletUse = roundCurrency(Math.min(delta, customerWalletBalance));
      const remainder = roundCurrency(delta - walletUse);
      pendingCodDue = { walletUse, remainder };

      if (walletUse > 0) {
        await User.findByIdAndUpdate(
          locked.customer,
          { $inc: { walletBalance: -walletUse } },
          { session },
        );
        walletDebitedFromCustomer = walletUse;
        if (locked.paymentMode === "ONLINE" && locked.financeFlags?.onlinePaymentCaptured) {
          // Mirrors approveItemAddition: the wallet-funded portion is money
          // the customer already had captured online, so credit the admin
          // platform wallet for it the same way a normal online payment would be.
          await creditWallet({
            ownerType: OWNER_TYPE.ADMIN,
            ownerId: null,
            amount: walletUse,
            bucket: "available",
            session,
          });
          await createLedgerEntry(
            {
              orderId: locked._id,
              actorType: OWNER_TYPE.ADMIN,
              actorId: null,
              type: LEDGER_TRANSACTION_TYPE.ORDER_ONLINE_PAYMENT_CAPTURED,
              amount: walletUse,
              description: "Wallet-funded delta captured for store-reassignment price increase",
              reference: `REASSIGN-${locked.orderId}-${Date.now()}`,
            },
            { session },
          );
        }
      }

      codPendingAdded = remainder;
    }

    // freezeFinancialSnapshot REPLACES order.paymentBreakdown wholesale with
    // the new store's freshly computed breakdown — it must run before any
    // codPendingAmount/walletAmount adjustment below, or those would be
    // silently wiped out.
    if (newBreakdown) {
      freezeFinancialSnapshot(locked, newBreakdown);
    }

    if (pendingCodDue && pendingCodDue.remainder > 0) {
      const { walletUse, remainder } = pendingCodDue;
      const isCodOrder = locked.paymentMode !== "ONLINE";
      if (!isCodOrder) {
        locked.paymentBreakdown.codPendingAmount = roundCurrency(
          (locked.paymentBreakdown.codPendingAmount || 0) + remainder,
        );
      } else {
        const cumulativeWalletAmount = roundCurrency(
          Number(locked.paymentBreakdown?.walletAmount || 0) + walletUse,
        );
        locked.paymentBreakdown.walletAmount = cumulativeWalletAmount;
        locked.paymentBreakdown.codPendingAmount = roundCurrency(
          Math.max(0, newGrandTotal - cumulativeWalletAmount),
        );
      }
      if (!locked.financeFlags) locked.financeFlags = {};
      locked.financeFlags.hasExtraCashDue = true;
    }

    // Restore stock on original store products, then reserve on target.
    if (locked.stockReservation?.status !== "RELEASED") {
      await releaseReservedStockForOrder(locked, {
        session,
        reason: "Admin reassigned to another store",
      });
    }

    const paymentMode = locked.paymentMode || locked.payment?.method || "COD";
    await reserveStockForItems({
      items: reservePayload,
      sellerId: toStoreId,
      orderId: locked.orderId,
      session,
      paymentMode,
    });

    await clearDeliveryState(locked, { session });

    const timeoutMs = sellerTimeoutMsForOrder(locked);
    const sellerPendingExpiresAt = new Date(Date.now() + timeoutMs);
    const nextVersion = Number(locked.modificationVersion || 0) + 1;
    const reservation = computeStockReservationWindow(paymentMode);
    const reassignedAt = new Date();

    locked.seller = toStoreId;
    locked.items = remappedItems;
    if (["pending", "awaiting_payment"].includes(locked.priceAdjustment?.status)) {
      locked.priceAdjustment.status = "cancelled";
      locked.priceAdjustment.proposedItems = [];
      locked.priceAdjustment.proposedBreakdown = null;
      locked.priceAdjustment.proposedPartialCancelIndexes = [];
    }
    locked.workflowStatus = WORKFLOW_STATUS.SELLER_PENDING;
    locked.status = legacyStatusFromWorkflow(WORKFLOW_STATUS.SELLER_PENDING);
    locked.orderStatus = locked.status;
    locked.sellerPendingExpiresAt = sellerPendingExpiresAt;
    locked.sellerAcceptedAt = undefined;
    locked.deliveryBoy = undefined;
    locked.deliveryPartner = undefined;
    locked.deliveryAssigneeType = "none";
    locked.guestCourierAssignment = null;
    locked.assignedAt = undefined;
    locked.pickupConfirmedAt = undefined;
    locked.pickupReadyAt = undefined;
    locked.handedOverToLogisticsAt = undefined;
    locked.sellerPackedAt = undefined;
    locked.outForDeliveryAt = undefined;
    locked.deliveryRiderStep = 1;
    locked.pickupProofImages = [];
    locked.deliveryProofImages = [];
    locked.externalLogisticsProvider = undefined;
    locked.externalTrackingLink = undefined;
    locked.customerPickup = {
      readyAt: null,
      otpHash: null,
      qrTokenHash: null,
      code: null,
      qrToken: null,
      expiresAt: null,
      verifiedAt: null,
      verifiedBy: "",
      handoverPhotoUrl: null,
      lastOtpSentAt: null,
    };
    locked.assignmentVersion = Number(locked.assignmentVersion || 0) + 1;
    locked.skippedBy = [];
    locked.deliverySearchMeta = {
      radiusMeters: 5000,
      attempt: 1,
      lastBroadcastAt: undefined,
    };
    locked.stockReservation = reservation;
    locked.modificationVersion = nextVersion;
    locked.storeReassignment = {
      fromStoreId,
      toStoreId,
      fromShopName,
      toShopName,
      reason,
      note: reassignmentNote,
      reassignedAt,
      reassignedBy: String(adminId || ""),
      previousWorkflowStatus: workflowStatus,
      priceDirection: direction,
      priceDeltaAmount: delta,
      priceDifferenceHandling: direction === "increase" ? priceDifferenceHandling : null,
      walletCreditedToCustomer,
      walletDebitedFromCustomer,
      codPendingAdded,
      platformAbsorbedAmount,
    };
    locked.modificationTimeline = [
      ...(Array.isArray(locked.modificationTimeline)
        ? locked.modificationTimeline
        : []),
      {
        version: nextVersion,
        type: "seller_reassigned",
        actorRole: "admin",
        actorId: String(adminId || ""),
        note: reassignmentNote,
        meta: {
          fromStoreId,
          toStoreId,
          fromShopName,
          toShopName,
          reason,
          previousWorkflowStatus: workflowStatus,
          priceDirection: direction,
          priceDeltaAmount: delta,
          priceDifferenceHandling: direction === "increase" ? priceDifferenceHandling : null,
          walletCreditedToCustomer,
          walletDebitedFromCustomer,
          codPendingAdded,
          platformAbsorbedAmount,
        },
        createdAt: reassignedAt,
      },
    ];

    await locked.save({ session });
    await session.commitTransaction();
    updatedOrder = locked;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  // Post-commit side effects (queues / sockets / notifications)
  await removeSellerTimeoutJob(updatedOrder.orderId);
  await removeOrderActivationJob(updatedOrder.orderId);
  const attempt = Number(updatedOrder.deliverySearchMeta?.attempt || 1);
  await removeDeliveryTimeoutJob(updatedOrder.orderId, attempt);
  await scheduleSellerTimeoutJob(updatedOrder.orderId);

  emitToSeller(fromStoreId, {
    event: "order:reassigned_away",
    payload: {
      orderId: updatedOrder.orderId,
      toStoreId,
      reason,
    },
  });
  emitToSeller(toStoreId, {
    event: "order:new",
    payload: {
      orderId: updatedOrder.orderId,
      shortOrderId: updatedOrder.shortOrderId,
      workflowStatus: WORKFLOW_STATUS.SELLER_PENDING,
      sellerPendingExpiresAt: updatedOrder.sellerPendingExpiresAt,
      reassigned: true,
      fromStoreId,
    },
  });
  if (targetStore.ownerId) {
    emitToSeller(String(targetStore.ownerId), {
      event: "order:new",
      payload: {
        orderId: updatedOrder.orderId,
        shortOrderId: updatedOrder.shortOrderId,
        workflowStatus: WORKFLOW_STATUS.SELLER_PENDING,
        sellerPendingExpiresAt: updatedOrder.sellerPendingExpiresAt,
        reassigned: true,
        fromStoreId,
        storeId: toStoreId,
      },
    });
  }

  emitOrderStatusUpdate(
    updatedOrder.orderId,
    {
      workflowStatus: WORKFLOW_STATUS.SELLER_PENDING,
      reassigned: true,
      fromStoreId,
      toStoreId,
    },
    updatedOrder.customer,
  );

  // Push delivery expands store → owner (+ sibling store token ids).
  emitNotificationEvent(NOTIFICATION_EVENTS.NEW_ORDER, {
    orderId: updatedOrder.orderId,
    sellerId: toStoreId,
    customerId: updatedOrder.customer,
    reassigned: true,
  });

  emitNotificationEvent(NOTIFICATION_EVENTS.ORDER_REASSIGNED, {
    orderId: updatedOrder.orderId,
    customerId: updatedOrder.customer,
    userId: updatedOrder.customer,
    fromStoreId,
    toStoreId,
    shopName: targetStore.shopName || targetStore.name,
    priceDirection: updatedOrder.storeReassignment?.priceDirection,
    priceDeltaAmount: updatedOrder.storeReassignment?.priceDeltaAmount,
    priceDifferenceHandling: updatedOrder.storeReassignment?.priceDifferenceHandling,
  });

  const populated = await Order.findOne({ orderId: updatedOrder.orderId })
    .populate("seller", "shopName name phone address locality")
    .populate("customer", "name phone email")
    .populate("items.product", "name mainImage price salePrice")
    .lean();

  return populated;
}
