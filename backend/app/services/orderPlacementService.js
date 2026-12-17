import mongoose from "mongoose";
import { initialTimerForOrder } from "./deliveryTimerService.js";
import Cart from "../models/cart.js";
import CheckoutGroup from "../models/checkoutGroup.js";
import Order from "../models/order.js";
import Product from "../models/product.js";
import Store from "../models/store.js";
import User from "../models/customer.js";
import Transaction from "../models/transaction.js";
import { applySingleCoupon } from "./couponApplicationService.js";
import { consumeCouponUsageAtomic } from "./couponUsageService.js";
import { markGrantRedeemedForCoupon } from "../modules/rewards/services/couponService.js";
import { applyWalletSpendToGrants } from "../modules/rewards/services/cashbackService.js";
import { DEFAULT_WALLET_REDEMPTION } from "../modules/rewards/reward.constants.js";
import {
  WORKFLOW_STATUS,
  DEFAULT_SELLER_TIMEOUT_MS,
  FULFILLMENT_TYPE,
  SELLER_ACCEPT_DEADLINE_MS,
  SELLER_REMINDER_INTERVAL_MS,
} from "../constants/orderWorkflow.js";
import { ORDER_PAYMENT_STATUS } from "../constants/finance.js";
import { freezeFinancialSnapshot } from "./finance/orderFinanceService.js";
import {
  generateUniqueCheckoutGroupId,
  generateUniquePublicOrderId,
  generateUniqueShortOrderId,
} from "./orderIdService.js";
import { afterPlaceOrderV2 } from "./orderWorkflowService.js";
import {
  computeStockReservationWindow,
  reserveStockForItems,
} from "./stockService.js";
import { isLowStockAlertsEnabled } from "./lowStockAlertService.js";
import {
  checkIdempotency,
  acquireIdempotencyLock,
  storeIdempotencyResult,
  storeIdempotencyError,
  releaseIdempotencyLock,
  isRetryableError,
  validateIdempotencyKey,
} from "./idempotencyService.js";
import { buildCheckoutPricingSnapshot, groupHydratedItemsBySeller } from "./checkoutPricingService.js";
import {
  resolveChosenFulfillmentMethod,
} from "./deliveryOptionResolver.js";
import { FULFILLMENT_METHOD, fulfillmentMethodToLogisticsMode } from "../constants/deliveryPolicy.js";
import {
  hydrateOrderItems,
  resolveCommissionInclusiveLineTotals,
} from "./finance/pricingService.js";
import {
  inferFulfillmentType,
  resolveSlotStart,
  validateScheduleSelection,
  buildSchedulePayload,
  computeSellerPendingExpiry,
  isInstantFulfillment,
} from "./orderSchedulingService.js";
import {
  validatePreorderPlacement,
  reserveCampaignAllocation,
  assertCartPreorderRules,
} from "./preOrderCampaignService.js";
import { emitNotificationEvent } from "../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";
import * as logger from "./logger.js";

const IDEMPOTENCY_RECORD_TTL_MS = 24 * 60 * 60 * 1000;

function normalizePaymentMode(raw) {
  const mode = String(raw || "COD").trim().toUpperCase();
  return mode === "ONLINE" ? "ONLINE" : "COD";
}

function normalizeAddress(address = {}) {
  const normalized = { ...(address || {}) };
  if (address?.location) {
    const lat = Number(address.location.lat);
    const lng = Number(address.location.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      delete normalized.location;
    } else {
      normalized.location = { lat, lng };
    }
  }
  return normalized;
}

function mapOrderItemsForPersistence(hydratedItems = []) {
  return hydratedItems.map((item) => ({
    product: item.productId,
    name: item.productName,
    quantity: item.quantity,
    price: item.price,
    variantSlot: String(item.variantSku || item.variantSlot || "").trim() || undefined,
    image: item.image || "",
  }));
}

async function resolveFulfillmentMethodsForCheckout({
  orderItems,
  payload,
  address,
  fulfillmentType,
  session = null,
}) {
  const hydratedItems = await hydrateOrderItems(orderItems, {
    session,
    enforceServerPricing: true,
  });
  const grouped = groupHydratedItemsBySeller(hydratedItems);
  const map = {};
  for (const sellerId of grouped.keys()) {
    const store = await Store.findById(sellerId).select("-logoUrl -banners").session(session || null).lean();
    if (!store) continue;
    const resolved = await resolveChosenFulfillmentMethod({
      store,
      productIds: grouped.get(sellerId).map((item) => item.productId),
      requestedMethod: payload.fulfillmentMethod,
      customerLocation: address?.location,
      fulfillmentType,
      now: resolveSlotStart(store, { ...payload, fulfillmentType }),
    });
    map[String(sellerId)] = {
      fulfillmentMethod: resolved.fulfillmentMethod,
      logisticsMode: resolved.logisticsMode,
    };
  }
  return map;
}

function placementSource(payload = {}) {
  return Array.isArray(payload.items) && payload.items.length > 0
    ? "DIRECT_ITEMS"
    : "CART";
}

function toPlain(doc) {
  if (!doc) return doc;
  if (typeof doc.toObject === "function") return doc.toObject();
  return doc;
}

function buildResultPayload({ checkoutGroup, orders }) {
  const plainGroup = toPlain(checkoutGroup);
  const plainOrders = Array.isArray(orders) ? orders.map((item) => toPlain(item)) : [];
  return {
    checkoutGroup: plainGroup,
    orders: plainOrders,
    order: plainOrders[0] || null,
  };
}

async function findExistingCheckoutByIdempotency(customerId, idempotencyKey) {
  if (!idempotencyKey) return null;

  const checkoutGroup = await CheckoutGroup.findOne({
    customer: customerId,
    "placement.idempotencyKey": idempotencyKey,
  }).lean();
  if (checkoutGroup) {
    const orders = await Order.find({
      checkoutGroupId: checkoutGroup.checkoutGroupId,
    })
      .sort({ checkoutGroupIndex: 1, createdAt: 1 })
      .lean();
    return { checkoutGroup, orders };
  }

  const legacyOrder = await Order.findOne({
    customer: customerId,
    "placement.idempotencyKey": idempotencyKey,
  }).lean();
  if (!legacyOrder) return null;
  return {
    checkoutGroup: null,
    orders: [legacyOrder],
  };
}

function cartLineKey(productId, variantSku) {
  return `${String(productId)}::${String(variantSku || "").trim()}`;
}

/**
 * Cart is the only place campaignId is ever written server-side (see
 * cartController.addToCart) — the client payload never carries it
 * reliably (CheckoutPage sends fulfillmentType/campaignId from ephemeral
 * React state that resets on refresh or a seller switch). So regardless of
 * whether items came from the request body or the stored cart, annotate
 * each resolved item with its campaignId from the customer's actual cart —
 * that's what fulfillmentType gets reconciled against below, instead of
 * trusting the client's word for it.
 */
async function resolveOrderItemsInput({
  payload,
  customerId,
  session,
}) {
  const cart = await Cart.findOne({ customerId }, null, { session });
  const cartCampaignByLine = new Map();
  if (cart && Array.isArray(cart.items)) {
    for (const item of cart.items) {
      if (item.campaignId) {
        cartCampaignByLine.set(cartLineKey(item.productId, item.variantSku), String(item.campaignId));
      }
    }
  }

  let orderItemsInput = Array.isArray(payload.items) ? payload.items.filter(Boolean) : [];
  if (orderItemsInput.length > 0) {
    orderItemsInput = orderItemsInput.map((item) => {
      const variantSku = String(item.variantSku || item.variantSlot || "").trim();
      return {
        ...item,
        variantSku,
        campaignId:
          item.campaignId ||
          cartCampaignByLine.get(cartLineKey(item.product || item.productId, variantSku)) ||
          null,
      };
    });
    return {
      orderItemsInput,
      source: "DIRECT_ITEMS",
      cartDocument: cart,
    };
  }

  if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
    const err = new Error("Cannot place order with empty cart");
    err.statusCode = 400;
    throw err;
  }

  orderItemsInput = cart.items.map((item) => ({
    product: item.productId,
    variantSku: String(item.variantSku || item.variantSlot || "").trim(),
    quantity: item.quantity,
    campaignId: item.campaignId || null,
  }));
  return {
    orderItemsInput,
    source: "CART",
    cartDocument: cart,
  };
}

/**
 * Checks every line item's current stock BEFORE the placement transaction
 * does its all-or-nothing atomic reservation. Without this, one out-of-stock
 * line (e.g. a variant that sold out) throws deep inside reserveStockForItems,
 * aborting the whole multi-item order — including lines that DO have stock —
 * with no way for the customer to see which item was the problem.
 */
async function assertAllItemsInStock(orderItemsInput, session) {
  const productIds = [...new Set(orderItemsInput.map((item) => String(item.product)))];
  const products = await Product.find({ _id: { $in: productIds } })
    .select("name stock variants")
    .session(session)
    .lean();
  const productById = new Map(products.map((p) => [String(p._id), p]));

  const insufficient = [];
  for (const item of orderItemsInput) {
    const product = productById.get(String(item.product));
    if (!product) {
      insufficient.push({ name: "Unknown item", reason: "no longer available" });
      continue;
    }
    const requestedQuantity = Number(item.quantity) || 0;
    const variantSku = String(item.variantSku || item.variantSlot || "").trim();
    if (variantSku) {
      const variant = Array.isArray(product.variants)
        ? product.variants.find((v) => String(v?.sku || v?.name || "").trim() === variantSku)
        : null;
      const availableStock = Number(variant?.stock || 0);
      if (!variant || availableStock < requestedQuantity) {
        insufficient.push({
          name: `${product.name}${variant?.name ? ` (${variant.name})` : ""}`,
          reason: availableStock > 0 ? `only ${availableStock} left` : "out of stock",
        });
      }
    } else if (Number(product.stock || 0) < requestedQuantity) {
      insufficient.push({
        name: product.name,
        reason: Number(product.stock || 0) > 0 ? `only ${product.stock} left` : "out of stock",
      });
    }
  }

  if (insufficient.length > 0) {
    const err = new Error(
      `These items are no longer available in the requested quantity: ${insufficient
        .map((i) => `${i.name} (${i.reason})`)
        .join(", ")}. Please update your cart and try again.`,
    );
    err.statusCode = 409;
    err.insufficientStockItems = insufficient;
    throw err;
  }
}

async function consumeCartItems({
  customerId,
  source,
  orderItemsInput,
  session,
  cartDocument = null,
}) {
  if (source === "CART") {
    const cart = cartDocument || (await Cart.findOne({ customerId }, null, { session }));
    if (!cart) return;
    cart.items = [];
    await cart.save({ session });
    return;
  }

  const cart = cartDocument || (await Cart.findOne({ customerId }, null, { session }));
  if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
    return;
  }

  const requestedQtyByLineKey = new Map();
  for (const item of orderItemsInput || []) {
    const productId = String(item.product || item.productId || "");
    if (!productId) continue;
    const variantSku = String(item.variantSku || item.variantSlot || "").trim();
    const quantity = Math.max(Number(item.quantity || 0), 0);
    if (!quantity) continue;
    const key = `${productId}::${variantSku || ""}`;
    requestedQtyByLineKey.set(key, (requestedQtyByLineKey.get(key) || 0) + quantity);
  }

  const remaining = [];
  for (const cartItem of cart.items) {
    const productId = String(cartItem.productId);
    const variantSku = String(cartItem.variantSku || "").trim();
    const key = `${productId}::${variantSku || ""}`;
    const requested = requestedQtyByLineKey.get(key) || 0;
    if (requested <= 0) {
      remaining.push(cartItem);
      continue;
    }
    const quantityLeft = Number(cartItem.quantity || 0) - requested;
    if (quantityLeft > 0) {
      remaining.push({
        productId: cartItem.productId,
        variantSku,
        quantity: quantityLeft,
      });
    }
    requestedQtyByLineKey.delete(key);
  }

  cart.items = remaining;
  await cart.save({ session });
}

function buildCheckoutGroupStatus(paymentMode) {
  return paymentMode === "ONLINE" ? "PAYMENT_PENDING" : "CREATED";
}

function buildCheckoutGroupPaymentStatus(paymentMode) {
  return paymentMode === "ONLINE"
    ? ORDER_PAYMENT_STATUS.CREATED
    : ORDER_PAYMENT_STATUS.PENDING_CASH_COLLECTION;
}

// Concurrent checkouts touching the same hot document (a popular product's
// stock, a shared coupon) make MongoDB abort the loser with a write conflict
// straight away instead of queueing it. The server has rolled that attempt
// back completely, so re-running it is always safe.
const MAX_TRANSIENT_RETRIES = parseInt(process.env.CHECKOUT_TRANSIENT_RETRIES || "6", 10);

function hasErrorLabel(error, label) {
  return typeof error?.hasErrorLabel === "function" && error.hasErrorLabel(label);
}

function isTransientTransactionError(error) {
  return (
    hasErrorLabel(error, "TransientTransactionError") ||
    error?.code === 112 ||
    error?.codeName === "WriteConflict"
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Exponential backoff with full jitter so a burst of conflicting checkouts
// doesn't retry in lockstep and collide again.
function transientBackoffMs(attempt) {
  const ceiling = Math.min(1000, 50 * 2 ** attempt);
  return Math.floor(Math.random() * ceiling) + 20;
}

// An UnknownTransactionCommitResult means the commit may or may not have
// landed. Re-running the whole placement could duplicate the order, so the
// only safe recovery is to retry the commit itself.
async function commitWithRetry(session, attempts = 3) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await session.commitTransaction();
      return;
    } catch (error) {
      if (hasErrorLabel(error, "UnknownTransactionCommitResult") && attempt < attempts) {
        continue;
      }
      throw error;
    }
  }
}

export async function placeOrderAtomic({
  customerId,
  payload,
  idempotencyKey = null,
  retryCount = 0,
}) {
  const normalizedPayload = {
    ...(payload || {}),
    paymentMode: normalizePaymentMode(payload?.paymentMode),
  };
  // normalizedPayload is mutated during placement (resolved coupon code,
  // discount, campaign ids). The idempotency checksum must be taken from the
  // request as the client sent it, or a genuine duplicate would never match.
  const idempotencyPayload = { ...normalizedPayload };

  if (idempotencyKey) {
    if (!validateIdempotencyKey(idempotencyKey)) {
      const error = new Error("Invalid idempotency key format");
      error.statusCode = 400;
      throw error;
    }

    const idempotencyCheck = await checkIdempotency(idempotencyKey, idempotencyPayload);
    if (idempotencyCheck.exists && !idempotencyCheck.checksumMismatch) {
      if (idempotencyCheck.result.status === "error") {
        const error = new Error(idempotencyCheck.result.error.message);
        error.statusCode = idempotencyCheck.result.error.statusCode || 500;
        throw error;
      }
      return {
        ...idempotencyCheck.result.data,
        duplicate: true,
      };
    }
    if (idempotencyCheck.checksumMismatch) {
      const error = new Error("Idempotency key reused with different payload");
      error.statusCode = 422;
      throw error;
    }
    if (idempotencyCheck.inProgress) {
      const error = new Error("Request is being processed");
      error.statusCode = 409;
      throw error;
    }

    const lockAcquired = await acquireIdempotencyLock(idempotencyKey);
    if (!lockAcquired) {
      const error = new Error("Request is being processed");
      error.statusCode = 409;
      throw error;
    }
  }

  const existingByIdempotency = await findExistingCheckoutByIdempotency(customerId, idempotencyKey);
  if (existingByIdempotency) {
    const existingResult = buildResultPayload({
      checkoutGroup: existingByIdempotency.checkoutGroup,
      orders: existingByIdempotency.orders,
    });
    if (idempotencyKey) {
      await storeIdempotencyResult(idempotencyKey, existingResult, idempotencyPayload);
    }
    return { ...existingResult, duplicate: true };
  }

  const session = await mongoose.startSession();
  // Once true the order is durably written: nothing after that point may
  // report failure to the caller, or a customer whose order exists would be
  // told it failed and place it a second time.
  let committed = false;
  let committedResult = null;
  try {
    session.startTransaction({
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
      maxCommitTimeMS: parseInt(process.env.CHECKOUT_TRANSACTION_TIMEOUT_MS || "20000", 10),
    });

    const paymentMode = normalizePaymentMode(normalizedPayload.paymentMode);
    const normalizedAddress = normalizeAddress(normalizedPayload.address);
    const idempotencyKeyExpiry = idempotencyKey
      ? new Date(Date.now() + IDEMPOTENCY_RECORD_TTL_MS)
      : null;
    const source = placementSource(normalizedPayload);
    let walletAmount = Math.max(0, Number(normalizedPayload.walletAmount || 0));
    const tipAmount = Math.max(0, Number(normalizedPayload.tipAmount || 0));

    const {
      orderItemsInput,
      source: resolvedSource,
      cartDocument,
    } = await resolveOrderItemsInput({
      payload: normalizedPayload,
      customerId,
      session,
    });

    // Fail fast and clearly if any single line item's stock has changed since
    // it was added to the cart, rather than letting the whole multi-item
    // order silently abort deep inside stock reservation later.
    await assertAllItemsInStock(orderItemsInput, session);

    // Reconcile against the customer's actual cart — campaignId is only
    // ever written server-side on the cart (cartController.addToCart), so
    // it's authoritative. This closes the gap where a lost/reset client
    // fulfillmentType (page refresh, seller switch resets CartContext
    // state) would otherwise silently place a genuine pre-order cart as a
    // plain instant order with no campaign link and no allocation held.
    const cartCampaignId = orderItemsInput.find((item) => item.campaignId)?.campaignId || null;
    if (cartCampaignId) {
      normalizedPayload.campaignId = cartCampaignId;
      normalizedPayload.preOrderCampaignId = cartCampaignId;
      normalizedPayload.fulfillmentType = FULFILLMENT_TYPE.PREORDER;
    }

    const fulfillmentType = inferFulfillmentType(normalizedPayload);
    const isInstant = fulfillmentType === FULFILLMENT_TYPE.INSTANT && isInstantFulfillment(normalizedPayload);

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

    // 1. Fetch user and validate wallet + redemption rules
    const user = await User.findById(customerId).session(session);
    if (walletAmount > 0) {
      if (!user) throw httpError("Customer account not found", 404);
      if (user.walletBalance < walletAmount) {
        throw httpError("Your wallet balance is insufficient for this order", 400);
      }
    }

    // Enforce exactly one coupon per order — re-validate server-side
    let resolvedDiscountTotal = 0;
    let resolvedFreeDelivery = false;
    let resolvedCouponId = null;
    let resolvedCouponCode = null;
    const requestedCouponId = normalizedPayload.couponId || null;
    const requestedCouponCode = normalizedPayload.couponCode || null;

    if (requestedCouponId || requestedCouponCode) {
      const hydratedForCoupon = await hydrateOrderItems(orderItemsInput, {
        session,
        enforceServerPricing: true,
      });
      // Coupon eligibility/discount is calculated against the full
      // customer-facing price (seller price + admin commission), not the
      // seller's raw base price, so it matches what the customer actually
      // sees and pays.
      const commissionResolvedForCoupon = await resolveCommissionInclusiveLineTotals(
        hydratedForCoupon,
        { session },
      );
      const cartTotalForCoupon = commissionResolvedForCoupon.reduce(
        (sum, item) => sum + Number(item.commissionInclusiveLineTotal || 0),
        0,
      );

      const applied = await applySingleCoupon({
        code: requestedCouponCode,
        couponId: requestedCouponId,
        cartTotal: cartTotalForCoupon,
        items: commissionResolvedForCoupon,
        customerId,
      });

      resolvedCouponId = applied.couponId;
      resolvedCouponCode = applied.code;
      resolvedDiscountTotal = Math.max(0, Number(applied.discountAmount || 0));
      resolvedFreeDelivery = Boolean(applied.freeDelivery);
    }

    normalizedPayload.couponId = resolvedCouponId;
    normalizedPayload.couponCode = resolvedCouponCode;
    normalizedPayload.discountTotal = resolvedDiscountTotal;
    normalizedPayload.freeDelivery = resolvedFreeDelivery;

    const pricingSnapshot = await buildCheckoutPricingSnapshot({
      orderItems: orderItemsInput,
      address: normalizedAddress,
      tipAmount,
      discountTotal: resolvedDiscountTotal,
      freeDelivery: resolvedFreeDelivery,
      session,
      paymentMethod: paymentMode,
      fulfillmentMethod: normalizedPayload.fulfillmentMethod || null,
      fulfillmentMethodBySeller: await resolveFulfillmentMethodsForCheckout({
        orderItems: orderItemsInput,
        payload: normalizedPayload,
        address: normalizedAddress,
        fulfillmentType,
        session,
      }),
    });

    if (Number(pricingSnapshot.sellerCount || 0) > 1) {
      const error = new Error(
        "Please order from only one store at a time. Remove items from other stores to continue.",
      );
      error.statusCode = 400;
      throw error;
    }

    if (walletAmount > 0) {
      const rules = DEFAULT_WALLET_REDEMPTION;
      const payable = Number(pricingSnapshot.aggregateBreakdown?.grandTotal || 0);
      if (rules.minOrderAmount > 0 && payable < rules.minOrderAmount) {
        throw httpError(
          `Minimum order of ₹${rules.minOrderAmount} required to use reward wallet`,
          400,
        );
      }
      if (rules.allowWithCoupon === false && resolvedCouponId) {
        throw httpError("Reward wallet cannot be combined with coupons", 400);
      }
      if (rules.maxWalletPercent != null) {
        const maxByPercent = Math.round((payable * Number(rules.maxWalletPercent)) / 100);
        if (walletAmount > maxByPercent) {
          throw httpError(
            `You can use up to ${rules.maxWalletPercent}% of order amount from reward wallet`,
            400,
          );
        }
      }
      if (rules.maxWalletAmount != null && walletAmount > Number(rules.maxWalletAmount)) {
        throw httpError(`Maximum reward wallet use is ₹${rules.maxWalletAmount} per order`, 400);
      }
      // shortcut: at least ₹1 stays payable, allow full-wallet orders once gateway and COD handle ₹0
      walletAmount = Math.min(walletAmount, Math.max(0, payable - 1));
    }

    const checkoutGroupId = await generateUniqueCheckoutGroupId({ session });
    const checkoutReservation = computeStockReservationWindow(paymentMode);
    const checkoutGroup = new CheckoutGroup({
      checkoutGroupId,
      customer: customerId,
      paymentMode,
      paymentStatus: buildCheckoutGroupPaymentStatus(paymentMode),
      status: buildCheckoutGroupStatus(paymentMode),
      stockReservation: checkoutReservation,
      pricingSummary: pricingSnapshot.aggregateBreakdown,
      walletAmount,
      sellerCount: pricingSnapshot.sellerCount,
      itemCount: pricingSnapshot.itemCount,
      addressSnapshot: normalizedAddress,
      placement: {
        idempotencyKey: idempotencyKey || undefined,
        idempotencyKeyExpiry,
        createdFrom: resolvedSource || source,
      },
      expiresAt: checkoutReservation.expiresAt || null,
      metadata: {
        timeSlot: normalizedPayload.timeSlot || "now",
        deliveryDate: normalizedPayload.deliveryDate || null,
        windowLabel: normalizedPayload.windowLabel || null,
        fulfillmentType,
        tipAmount,
      },
    });
    await checkoutGroup.save({ session });

    const orders = [];
    const pendingLowStockAlerts = [];
    const sellerTimeoutMs = DEFAULT_SELLER_TIMEOUT_MS();
    const shouldStartSellerWorkflow =
      paymentMode === "COD" &&
      (isInstant ||
        fulfillmentType === FULFILLMENT_TYPE.SCHEDULED ||
        fulfillmentType === FULFILLMENT_TYPE.PREORDER);

    // Each item already carries its own real campaignId from
    // resolveOrderItemsInput (cart-derived) — pass them through as-is so a
    // genuine mix (e.g. a manipulated DIRECT_ITEMS payload naming products
    // that don't match the customer's actual cart) is actually caught,
    // instead of every item being forced onto the same campaignId first.
    await assertCartPreorderRules(orderItemsInput);
    const campaignLineKeys = new Set(
      orderItemsInput
        .filter((i) => i.campaignId)
        .map((i) => cartLineKey(i.product || i.productId, i.variantSku)),
    );

    for (let index = 0; index < pricingSnapshot.sellerBreakdownEntries.length; index += 1) {
      const entry = pricingSnapshot.sellerBreakdownEntries[index];
      const orderId = await generateUniquePublicOrderId({ session });
      const shortOrderId = await generateUniqueShortOrderId({ session });
      const orderReservation = computeStockReservationWindow(paymentMode);

      let scheduleFields = {};
      let preOrderCampaignRef = null;
      let initialWorkflow = shouldStartSellerWorkflow
        ? WORKFLOW_STATUS.SELLER_PENDING
        : WORKFLOW_STATUS.CREATED;

      if (fulfillmentType === FULFILLMENT_TYPE.SCHEDULED) {
        const scheduleMeta = await validateScheduleSelection({
          sellerId: entry.sellerId,
          deliveryDate: normalizedPayload.deliveryDate,
          windowLabel: normalizedPayload.windowLabel,
          fulfillmentType: FULFILLMENT_TYPE.SCHEDULED,
        });
        scheduleFields = buildSchedulePayload(scheduleMeta);
        initialWorkflow =
          paymentMode === "COD" ? WORKFLOW_STATUS.SELLER_PENDING : WORKFLOW_STATUS.CREATED;
      } else if (fulfillmentType === FULFILLMENT_TYPE.PREORDER) {
        const campaignId = normalizedPayload.campaignId || normalizedPayload.preOrderCampaignId;
        // Regular items ride along in the pre-order window; only the
        // campaign lines are validated against / reserve campaign allocation.
        const campaignItems = entry.items.filter((i) =>
          campaignLineKeys.has(cartLineKey(i.productId, i.variantSku)),
        );
        if (campaignItems.length === 0) {
          throw httpError(
            "A pre-order can only be combined with regular items from the same store. Please check out other stores' items separately.",
          );
        }
        const { campaign, scheduleMeta } = await validatePreorderPlacement({
          campaignId,
          sellerId: entry.sellerId,
          items: campaignItems,
          deliveryDate: normalizedPayload.deliveryDate,
          windowLabel: normalizedPayload.windowLabel,
        });
        preOrderCampaignRef = campaign._id;
        scheduleFields = scheduleMeta;
        for (const item of campaignItems) {
          await reserveCampaignAllocation(campaign.campaignId, item.productId, item.quantity, session);
        }
        // Orders only exist once the sale is open, so there is nothing to hold for.
        initialWorkflow =
          paymentMode === "COD" ? WORKFLOW_STATUS.SELLER_PENDING : WORKFLOW_STATUS.CREATED;
        emitNotificationEvent(NOTIFICATION_EVENTS.PREORDER_CONFIRMED, {
          orderId,
          campaignId: campaign.campaignId,
          customerId,
          sellerId: entry.sellerId,
        });
      }

      const sellerPendingUntil =
        initialWorkflow === WORKFLOW_STATUS.SELLER_PENDING
          ? fulfillmentType === FULFILLMENT_TYPE.INSTANT
            ? new Date(Date.now() + SELLER_REMINDER_INTERVAL_MS())
            : computeSellerPendingExpiry(
                { fulfillmentType, schedule: scheduleFields },
                new Date(),
              )
          : null;
      // Absolute cutoff, 24 h after placement (configurable). The
      // reminder loop reads this to know when to stop pinging the
      // seller and auto-cancel.
      const sellerAcceptDeadline =
        initialWorkflow === WORKFLOW_STATUS.SELLER_PENDING
          ? new Date(Date.now() + SELLER_ACCEPT_DEADLINE_MS())
          : null;
      // NOTE: we deliberately do NOT combine sellerPendingUntil into
      // `expiresAt` any more. That top-level field previously had a
      // TTL index that physically deleted the order once it passed —
      // exactly what broke past customer orders. Stick to the stock
      // reservation window only.
      const orderExpiresAt = orderReservation.expiresAt || null;

      const sellerLowStockAlerts = await reserveStockForItems({
        items: entry.items,
        sellerId: entry.sellerId,
        orderId,
        session,
        paymentMode,
      });
      if (Array.isArray(sellerLowStockAlerts) && sellerLowStockAlerts.length > 0) {
        pendingLowStockAlerts.push(...sellerLowStockAlerts);
      }

      const orderGrandTotal = Number(entry.breakdown?.grandTotal || 0);
      const groupGrandTotal = Number(pricingSnapshot.aggregateBreakdown?.grandTotal || 1);
      const proportionateWallet = (orderGrandTotal / groupGrandTotal) * walletAmount;

      const fulfillmentEntry =
        pricingSnapshot.fulfillmentMethodBySeller?.[String(entry.sellerId)] ||
        pricingSnapshot.fulfillmentMethodBySeller?.[entry.sellerId] ||
        null;
      const entryFulfillmentMethod =
        entry.fulfillmentMethod ||
        (typeof fulfillmentEntry === "object" && fulfillmentEntry
          ? fulfillmentEntry.fulfillmentMethod
          : fulfillmentEntry) ||
        pricingSnapshot.sellerBreakdownEntries[index]?.fulfillmentMethod ||
        FULFILLMENT_METHOD.PLATFORM_LOGISTICS;
      const logisticsMode =
        (typeof fulfillmentEntry === "object" && fulfillmentEntry?.logisticsMode) ||
        fulfillmentMethodToLogisticsMode(entryFulfillmentMethod);

      const order = new Order({
        orderId,
        shortOrderId,
        customer: customerId,
        seller: entry.sellerId,
        items: mapOrderItemsForPersistence(entry.items),
        address: normalizedAddress,
        paymentMode,
        paymentStatus:
          paymentMode === "ONLINE"
            ? ORDER_PAYMENT_STATUS.CREATED
            : ORDER_PAYMENT_STATUS.PENDING_CASH_COLLECTION,
        payment: {
          method: paymentMode === "ONLINE" ? "online" : "cash",
          status: "pending",
        },
        pricing: {
          ...entry.breakdown, // This might overwrite fields, be careful
          tip: entry.breakdown.tipTotal,
          total: entry.breakdown.grandTotal,
          walletAmount: proportionateWallet,
        },
        status: "pending",
        orderStatus: "pending",
        timeSlot:
          scheduleFields.deliveryDate && scheduleFields.windowLabel
            ? `${scheduleFields.deliveryDate.toISOString().slice(0, 10)}|${scheduleFields.windowLabel}`
            : normalizedPayload.timeSlot || "now",
        fulfillmentType,
        schedule: scheduleFields.deliveryDate ? scheduleFields : undefined,
        deliveryTimer: await initialTimerForOrder(fulfillmentType, scheduleFields),
        preOrderCampaign: preOrderCampaignRef,
        workflowVersion: 2,
        workflowStatus: initialWorkflow,
        sellerPendingExpiresAt: sellerPendingUntil,
        sellerAcceptDeadline,
        expiresAt: orderExpiresAt,
        stockReservation: orderReservation,
        checkoutGroupId,
        checkoutGroupSize: pricingSnapshot.sellerCount,
        checkoutGroupIndex: index,
        fulfillmentMethod: entryFulfillmentMethod,
        logisticsMode,
        placement: {
          idempotencyKey: idempotencyKey || undefined,
          idempotencyKeyExpiry,
          createdFrom: resolvedSource || source,
        },
        settlementStatus: {
          overall: "PENDING",
          sellerPayout: "PENDING",
          riderPayout: "PENDING",
          adminEarningCredited: false,
        },
        couponId: normalizedPayload.couponId || null,
        couponCode: normalizedPayload.couponCode || null,
        freeDeliveryApplied: Boolean(normalizedPayload.freeDelivery),
      });

      freezeFinancialSnapshot(order, entry.breakdown);
      await order.save({ session });
      orders.push(order);
    }

    checkoutGroup.orderIds = orders.map((order) => order._id);
    checkoutGroup.publicOrderIds = orders.map((order) => order.orderId);
    checkoutGroup.sellerBreakdown = orders.map((order, index) => ({
      seller: order.seller,
      order: order._id,
      publicOrderId: order.orderId,
      itemCount: order.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
      subtotal: Number(order.paymentBreakdown?.productSubtotal || 0),
      sellerPayout: Number(order.paymentBreakdown?.sellerPayoutTotal || 0),
      riderTipAmount: Number(order.paymentBreakdown?.riderTipAmount || 0),
      adminCommission: Number(order.paymentBreakdown?.adminProductCommissionTotal || 0),
      grandTotal: Number(order.paymentBreakdown?.grandTotal || 0),
    }));
    await checkoutGroup.save({ session });

    // Deduct wallet balance if used
    if (walletAmount > 0) {
      const balanceBefore = Number(user.walletBalance || 0);
      user.walletBalance -= walletAmount;
      await user.save({ session });
      const balanceAfter = Number(user.walletBalance || 0);

      await Transaction.create(
        [
          {
            user: customerId,
            userModel: "User",
            type: "Order Payment",
            amount: -walletAmount,
            status: "Settled",
            reference: `WLT-CHOUT-${checkoutGroupId}`,
            paymentMethod: "WALLET",
            meta: { checkoutGroupId },
          },
        ],
        { session }
      );

      const primaryOrder = orders[0];
      void applyWalletSpendToGrants({
        customerId,
        amount: walletAmount,
        order: primaryOrder,
        balanceBefore,
        balanceAfter,
      }).catch(() => {});
    }

    const transactionRows = orders.map((order) => ({
      user: order.seller,
      userModel: "Seller",
      order: order._id,
      type: "Order Payment",
      // The seller's own payout — not the customer's grand total, which also
      // includes delivery fee, platform fee, tax and tip that never belong to
      // the seller. Earnings.jsx and the withdrawal-cap check both read this
      // Transaction's amount, so an inflated figure here is a real
      // over-withdrawal risk, not just a display bug.
      amount: Number(order.paymentBreakdown?.sellerPayoutTotal ?? order.paymentBreakdown?.productSubtotal ?? 0),
      status: "Pending",
      reference: order.orderId,
      paymentMethod: order.paymentMode || null,
      meta: {
        checkoutGroupId,
      },
    }));
    if (transactionRows.length > 0) {
      await Transaction.create(transactionRows, { session, ordered: true });
    }

    await consumeCartItems({
      customerId,
      source: resolvedSource || source,
      orderItemsInput,
      session,
      cartDocument,
    });

    // Claim the coupon use in this same transaction, last, so the shared
    // coupon document is write-locked for as short a window as possible. If
    // the limit was hit by a concurrent checkout this throws and the whole
    // order (stock, cart, transactions) rolls back with it.
    const couponId = normalizedPayload.couponId;
    if (couponId) {
      await consumeCouponUsageAtomic({
        couponId,
        customerId,
        order: orders[0],
        couponCode: normalizedPayload.couponCode || null,
        discountAmount: normalizedPayload.discountTotal,
        session,
      });
    }

    await commitWithRetry(session);
    committed = true;

    const resultPayload = buildResultPayload({
      checkoutGroup,
      orders,
    });
    committedResult = resultPayload;

    if (couponId) {
      markGrantRedeemedForCoupon({ customerId, couponId }).catch((grantError) => {
        logger.warn("[placeOrderAtomic] markGrantRedeemedForCoupon failed", {
          couponId: String(couponId),
          message: grantError.message,
        });
      });
    }

    if (idempotencyKey) {
      try {
        await storeIdempotencyResult(idempotencyKey, resultPayload, idempotencyPayload);
      } catch (storeError) {
        // The order is committed; the DB-backed lookup in
        // findExistingCheckoutByIdempotency still dedupes a retry.
        logger.warn("[placeOrderAtomic] storeIdempotencyResult failed", {
          message: storeError.message,
        });
      }
    }

    if (shouldStartSellerWorkflow) {
      for (const order of orders) {
        if (order.workflowStatus !== WORKFLOW_STATUS.SELLER_PENDING) continue;
        void afterPlaceOrderV2(order).catch((error) => {
          logger.warn("[placeOrderAtomic] afterPlaceOrderV2 failed", {
            orderId: order.orderId,
            message: error.message,
          });
        });
      }
    }

    // For ONLINE orders, the order isn't actually confirmed yet — it's sitting in
    // PAYMENT_PENDING until the gateway captures payment. Firing "order placed
    // successfully" here would tell the customer it succeeded before it has.
    // The equivalent success notification (PAYMENT_SUCCESS) plus NEW_ORDER to the
    // seller already fire once payment actually captures (paymentService.js,
    // handleOrderSideEffectsFromPaymentStatus). COD has no such gate, so it still
    // notifies immediately here.
    if (paymentMode !== "ONLINE") {
      for (const order of orders) {
        emitNotificationEvent(NOTIFICATION_EVENTS.ORDER_PLACED, {
          orderId: order.orderId,
          shortOrderId: order.shortOrderId,
          checkoutGroupId,
          customerId,
          userId: customerId,
        });
        if (order.seller) {
          emitNotificationEvent(NOTIFICATION_EVENTS.NEW_ORDER, {
            orderId: order.orderId,
            shortOrderId: order.shortOrderId,
            checkoutGroupId,
            sellerId: order.seller,
            customerId,
          });
        }
      }
    }

    if (pendingLowStockAlerts.length > 0 && await isLowStockAlertsEnabled()) {
      pendingLowStockAlerts.forEach((alertPayload) => {
        emitNotificationEvent(NOTIFICATION_EVENTS.LOW_STOCK_ALERT, alertPayload);
      });
    }

    return { ...resultPayload, duplicate: false };
  } catch (error) {
    if (committed) {
      // Only post-commit side effects (notifications, cache, idempotency
      // bookkeeping) can land here. The order exists — tell the caller so.
      logger.error("[placeOrderAtomic] post-commit step failed; order was placed", {
        message: error.message,
      });
      return { ...committedResult, duplicate: false };
    }

    try {
      if (session.inTransaction()) {
        await session.abortTransaction();
      }
    } catch (abortError) {
      logger.warn("[placeOrderAtomic] abortTransaction failed", { message: abortError.message });
    }

    // A retry re-enters this function and re-acquires the idempotency lock,
    // so it must be released first or the retry would see "in progress".
    const releaseLockForRetry = async () => {
      if (!idempotencyKey) return;
      try {
        await releaseIdempotencyLock(idempotencyKey);
      } catch (releaseError) {
        logger.warn("[placeOrderAtomic] releaseIdempotencyLock failed", {
          message: releaseError.message,
        });
      }
    };

    if (isTransientTransactionError(error) && retryCount < MAX_TRANSIENT_RETRIES) {
      await releaseLockForRetry();
      await sleep(transientBackoffMs(retryCount));
      return placeOrderAtomic({
        customerId,
        payload,
        idempotencyKey,
        retryCount: retryCount + 1,
      });
    }

    if (error?.code === 11000) {
      // Same key raced in from another request: the winner's order is the
      // answer, and nothing about this attempt should be cached as an error.
      if (idempotencyKey) {
        const existing = await findExistingCheckoutByIdempotency(customerId, idempotencyKey);
        if (existing) {
          const existingResult = buildResultPayload({
            checkoutGroup: existing.checkoutGroup,
            orders: existing.orders,
          });
          try {
            await storeIdempotencyResult(idempotencyKey, existingResult, idempotencyPayload);
          } catch (storeError) {
            logger.warn("[placeOrderAtomic] storeIdempotencyResult failed", {
              message: storeError.message,
            });
          }
          return { ...existingResult, duplicate: true };
        }
      }

      if (retryCount < 2 && /orderId|checkoutGroupId/i.test(String(error.message || ""))) {
        await releaseLockForRetry();
        return placeOrderAtomic({
          customerId,
          payload,
          idempotencyKey,
          retryCount: retryCount + 1,
        });
      }
    }

    if (idempotencyKey) {
      try {
        // Exhausted transient retries are worth retrying later, so they go
        // back as retryable instead of being cached against the key.
        if (isRetryableError(error) || isTransientTransactionError(error)) {
          await releaseIdempotencyLock(idempotencyKey);
        } else {
          await storeIdempotencyError(idempotencyKey, error, idempotencyPayload);
        }
      } catch (idempotencyError) {
        logger.warn("[placeOrderAtomic] idempotency cleanup failed", {
          message: idempotencyError.message,
        });
      }
    }

    if (isTransientTransactionError(error)) {
      const busy = new Error("We're processing a lot of orders right now. Please try again in a moment.");
      busy.statusCode = 503;
      throw busy;
    }

    throw error;
  } finally {
    session.endSession();
  }
}

export default {
  placeOrderAtomic,
};
