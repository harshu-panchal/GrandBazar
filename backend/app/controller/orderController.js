import Order from "../models/order.js";
import { instantAcceptTimerSet } from "../services/deliveryTimerService.js";
import Cart from "../models/cart.js";
import Product from "../models/product.js";
import Transaction from "../models/transaction.js";
import Store from "../models/store.js";
import Delivery from "../models/delivery.js";
import Setting from "../models/setting.js";
import User from "../models/customer.js";
import Admin from "../models/admin.js";
import CheckoutGroup from "../models/checkoutGroup.js";
import Payout from "../models/payout.js";
import OrderOtp from "../models/orderOtp.js";
import handleResponse, { isAdminScopedUser } from "../utils/helper.js";
import {
  maskOrderForViewer,
  maskOrdersForViewer,
  openRevealWindow,
  closeRevealWindow,
} from "../services/orderMaskingService.js";
import { redactDeliveredCustomerDetails } from "../services/deliveryOrderPrivacyService.js";
import { hasLoggedCompletionCall } from "../services/operatorCallService.js";
import getPagination from "../utils/pagination.js";
import {
  WORKFLOW_STATUS,
  DEFAULT_SELLER_TIMEOUT_MS,
  SELLER_ACCEPT_DEADLINE_MS,
  workflowFromLegacyStatus,
} from "../constants/orderWorkflow.js";
import { ORDER_PAYMENT_STATUS } from "../constants/finance.js";
import {
  afterPlaceOrderV2,
  sellerUpdateStatusAtomic,
  deliveryAcceptAtomic,
  customerCancelV2,
  requestCustomerCancellationApproval,
  approveCustomerCancellationRequest,
  rejectCustomerCancellationRequest,
  resolveWorkflowStatus,
  sellerMarkPackedSignalAtomic,
  sellerResendDeliverySearchAtomic,
} from "../services/orderWorkflowService.js";
import { applyDeliveredSettlement } from "../services/orderSettlement.js";
import { attachDisplayStatus, attachDisplayStatusToList } from "../services/orderStatusResolver.js";
import {
  freezeFinancialSnapshot,
  reverseOrderFinanceOnCancellation,
} from "../services/finance/orderFinanceService.js";
import { getInvoiceForOrder } from "../services/finance/invoiceService.js";
import { buildReorderManifest } from "../services/reorderService.js";
import {
  generateOrderPaymentBreakdown,
  hydrateOrderItems,
} from "../services/finance/pricingService.js";
import { distanceMeters } from "../utils/geoUtils.js";
import {
  fetchAvailableOrdersForDelivery,
  fetchSellerOrdersPage,
  attachDeliveryPartners,
} from "../services/orderQueryService.js";
import {
  orderMatchQueryFromRouteParam,
  orderMatchQueryFlexible,
} from "../utils/orderLookup.js";
import { createFinanceOrderSchema } from "../validation/financeValidation.js";
import { getActiveReturnDropOtp } from "../services/deliveryOtpService.js";
import { placeOrderAtomic } from "../services/orderPlacementService.js";
import { releaseCouponUsageForOrder } from "../services/couponUsageService.js";
import { emitNotificationEvent } from "../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";
import { calculateReturnedProductAmount } from "../utils/returnRefund.js";
import { logOrderEvent } from "../services/orderTimelineService.js";
import {
  emitDeliveryBroadcastForSeller,
  emitReturnBroadcastForCustomer,
  emitReturnBroadcastForSeller,
  retractDeliveryBroadcastForOrder,
  emitToSeller,
  emitToDelivery,
  emitOrderStatusUpdate,
  emitReturnStatusUpdate,
} from "../services/orderSocketEmitter.js";
import * as walletService from "../services/finance/walletService.js";
import { OWNER_TYPE, LEDGER_TRANSACTION_TYPE, LEDGER_DIRECTION } from "../constants/finance.js";
import { processPayout } from "../services/finance/payoutService.js";
import { createLedgerEntry } from "../services/finance/ledgerService.js";
import { buildKey, getOrSet, getTTL, invalidate } from "../services/cacheService.js";
import { resolveSiblingStoreIds } from "../services/storeService.js";
import { compensateOrderCancellation } from "../services/orderCompensation.js";

function validateWithJoi(schema, payload) {
  const { error, value } = schema.validate(payload, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (error) {
    const err = new Error(error.details.map((item) => item.message).join("; "));
    err.statusCode = 400;
    throw err;
  }
  return value;
}

function normalizePaymentMode(value) {
  const raw = String(value || "").trim().toUpperCase();
  if (!raw) return null;
  if (raw === "ONLINE") return "ONLINE";
  if (raw === "COD" || raw === "CASH") return "COD";
  return null;
}

function inferPaymentMode(payment = {}) {
  const candidates = [
    payment.paymentMode,
    payment.mode,
    payment.method,
    payment.type,
    payment.paymentMethod,
  ]
    .filter(Boolean)
    .map((value) => String(value).trim().toLowerCase());

  if (
    candidates.some(
      (value) =>
        value.includes("online") || value.includes("upi") || value.includes("card"),
    )
  ) {
    return "ONLINE";
  }
  if (candidates.some((value) => value.includes("cod") || value.includes("cash"))) {
    return "COD";
  }
  return null;
}

import { computeReturnWindowForOrder } from "../utils/returnWindow.js";

async function deriveDistanceKm({ sellerId, addressLocation }) {
  if (
    typeof addressLocation?.lat !== "number" ||
    typeof addressLocation?.lng !== "number" ||
    !Number.isFinite(addressLocation.lat) ||
    !Number.isFinite(addressLocation.lng) ||
    !sellerId
  ) {
    return 0;
  }

  const seller = await Store.findById(sellerId).select("location").lean();
  const coords = seller?.location?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return 0;
  const [lng, lat] = coords;
  const meters = distanceMeters(
    Number(addressLocation.lat),
    Number(addressLocation.lng),
    Number(lat),
    Number(lng),
  );
  return Number((meters / 1000).toFixed(3));
}

function buildFallbackBreakdownFromPricing(pricing = {}) {
  const subtotal = Number(pricing.subtotal || 0);
  const deliveryFee = Number(pricing.deliveryFee || 0);
  const handlingFee = Number(pricing.platformFee || 0);
  const taxTotal = Number(pricing.gst || 0);
  const discountTotal = Number(pricing.discount || 0);
  const grandTotal = Number(pricing.total || 0);

  return {
    productSubtotal: Number.isFinite(subtotal) ? subtotal : 0,
    deliveryFeeCharged: Number.isFinite(deliveryFee) ? deliveryFee : 0,
    handlingFeeCharged: Number.isFinite(handlingFee) ? handlingFee : 0,
    packingFeeCharged: 0,
    discountTotal: Number.isFinite(discountTotal) ? discountTotal : 0,
    taxTotal: Number.isFinite(taxTotal) ? taxTotal : 0,
    grandTotal: Number.isFinite(grandTotal) ? grandTotal : 0,
    snapshots: {
      deliverySettings: {},
      categoryCommissionSettings: [],
      handlingFeeStrategy: null,
      handlingCategoryUsed: {},
      packingFeeStrategy: null,
      packingCategoryUsed: {},
    },
    lineItems: [],
  };
}

import { checkOperatingHours } from "../utils/operatingHours.js";

/* ===============================
   PLACE ORDER
================================ */
export const placeOrder = async (req, res) => {
  try {
    const customerId = req.user?.id;
    if (!customerId) {
      return handleResponse(res, 401, "Unauthorized");
    }

    const platformSettings = await Setting.findOne({}).lean();
    if (platformSettings?.operatingHours) {
      const operatingCheck = checkOperatingHours(platformSettings.operatingHours);
      if (!operatingCheck.isAllowed) {
        return handleResponse(res, 403, operatingCheck.message || "Orders are currently closed.");
      }
    }

    const { address, payment, timeSlot, items, paymentMode: paymentModeRaw } =
      req.body || {};

    const payload = validateWithJoi(createFinanceOrderSchema, {
      ...req.body,
      items,
      address,
      paymentMode:
        normalizePaymentMode(paymentModeRaw) ||
        normalizePaymentMode(payment?.paymentMode) ||
        inferPaymentMode(payment) ||
        "COD",
      timeSlot: timeSlot || "now",
      tipAmount: Number(req.body?.tipAmount || 0),
    });

    const idempotencyKey = String(req.headers?.["idempotency-key"] || "").trim() || null;
    const placement = await placeOrderAtomic({
      customerId,
      payload,
      idempotencyKey,
    });

    try {
      await invalidate(buildKey("orders", "customer", `${customerId}:*`));
    } catch (cacheErr) {
      console.warn("[placeOrder] cache invalidation failed:", cacheErr.message);
    }

    return handleResponse(
      res,
      placement.duplicate ? 200 : 201,
      placement.duplicate
        ? "Duplicate request resolved using existing order"
        : "Order placed successfully",
      {
        order: placement.order,
        orders: placement.orders,
        checkoutGroup: placement.checkoutGroup,
        paymentRef:
          (Array.isArray(placement.orders) && placement.orders.length > 1
            ? placement.checkoutGroup?.checkoutGroupId
            : placement.order?.orderId) ||
          placement.checkoutGroup?.checkoutGroupId ||
          null,
      },
    );
  } catch (error) {
    console.error("Place Order Error:", error);
    // Only ever forward error.message when it was deliberately thrown as a
    // user-facing validation error (these always set statusCode explicitly,
    // see httpError()-style helpers). An error with no statusCode is an
    // unexpected internal failure (DB/cast/type error) whose raw message
    // must never reach a customer-facing toast.
    const isKnownUserFacingError = Number.isInteger(error.statusCode) && error.statusCode < 500;
    return handleResponse(
      res,
      error.statusCode || 500,
      isKnownUserFacingError ? error.message : "Something went wrong while placing your order. Please try again.",
      error.insufficientStockItems ? { insufficientStockItems: error.insufficientStockItems } : {},
    );
  }
};
/* ===============================
   GET CUSTOMER ORDERS
================================ */
export const getMyOrders = async (req, res) => {
  try {
    const customerId = req.user.id;
    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 20,
      maxLimit: 100,
    });

    const cacheKey = buildKey("orders", "customer", `${customerId}:v2:p${page}:l${limit}`);

    const result = await getOrSet(
      cacheKey,
      async () => {
        const [orders, total] = await Promise.all([
          Order.find({ customer: customerId })
            .select(
              "orderId shortOrderId checkoutGroupId customer seller items address payment pricing status workflowStatus workflowVersion cancellationRequest returnStatus disputeRef timeSlot createdAt updatedAt returnQcAt refundedAt refundAmount returnRefundAmount walletAmountUsed refundStatus fulfillmentMethod deliveryTimer.limitHours deliveryTimer.startAt deliveryTimer.deadlineAt",
            )
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .populate("items.product", "name mainImage price salePrice")
            .lean(),
          Order.countDocuments({ customer: customerId }),
        ]);

        return {
          items: attachDisplayStatusToList(orders),
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit) || 1,
        };
      },
      getTTL("orders"),
    );

    return handleResponse(res, 200, "Orders fetched successfully", result);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET SELLER RETURNS (Admin/Seller)
================================ */
export const getSellerReturns = async (req, res) => {
  try {
    const { id: userId, role } = req.user;
    const { status, startDate, endDate } = req.query;

    const query = {};

    if (!isAdminScopedUser(req.user)) {
      const storeIds = await resolveSiblingStoreIds(userId);
      query.seller = { $in: storeIds };
    }

    query.returnStatus = { $ne: "none" };

    if (status && status !== "all") {
      // Comma-separated list lets badge counters ask for several statuses in one cheap call.
      const statuses = String(status).split(",").map((v) => v.trim()).filter(Boolean);
      query.returnStatus = statuses.length > 1 ? { $in: statuses } : statuses[0] || status;
    }

    if (startDate || endDate) {
      query.returnRequestedAt = {};
      if (startDate) {
        query.returnRequestedAt.$gte = new Date(startDate);
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        query.returnRequestedAt.$lte = end;
      }
    }

    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 25,
      maxLimit: 100,
    });

    const [orders, total] = await Promise.all([
      Order.find(query)
        .sort({ returnRequestedAt: -1, createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .populate("customer", "name phone")
        .populate("returnDeliveryBoy", "name phone")
        .populate("returnGuestCourierAssignment", "courier taskType status assignedAt emailStatus lastAccessedAt tokenVersion")
        .lean(),
      Order.countDocuments(query),
    ]);

    // The Returns console needs the same normalized registered/temporary
    // assignee shape as Order Detail so admins can manage return couriers in
    // the modal instead of hunting through the original delivery card.
    await attachDeliveryPartners(orders);

    const pendingDropOrders = orders.filter((o) => o.returnStatus === "return_drop_pending");
    if (pendingDropOrders.length > 0) {
      await Promise.all(
        pendingDropOrders.map(async (o) => {
          try {
            const otpInfo = await getActiveReturnDropOtp(o.orderId);
            if (otpInfo?.otp) {
              o.returnDropOtp = otpInfo.otp;
              o.returnDropOtpExpiresAt = otpInfo.expiresAt;
            }
          } catch (err) {
            // non-fatal
          }
        })
      );
    }

    return handleResponse(res, 200, "Seller returns fetched", {
      items: orders,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/** Populated ref `{ _id, ... }` or raw ObjectId string — safe id string for ACL checks */
function refToIdString(ref) {
  if (ref == null) return "";
  if (typeof ref === "object" && ref._id != null) return String(ref._id);
  return String(ref);
}

/* ===============================
   GET ORDER DETAILS
================================ */
export const getOrderInvoice = async (req, res) => {
  try {
    const { orderId, type } = req.params;
    const { role } = req.user;
    const userId = String(req.user?.id ?? req.user?._id ?? "").trim();

    if (type !== "customer" && type !== "seller") {
      return handleResponse(res, 400, "Invalid invoice type");
    }

    const orderKey = orderMatchQueryFlexible(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }
    const order = await Order.findOne(orderKey)
      .select("_id orderId customer seller status orderStatus workflowStatus deliveredAt")
      .lean();
    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    const isOwningCustomer = role === "customer" && String(order.customer) === userId;
    const isOwningSeller = role === "seller" && String(order.seller) === userId;
    const isAdmin = role === "admin";
    if (!isAdmin) {
      if (type === "customer" && !isOwningCustomer) {
        return handleResponse(res, 403, "Not authorized to view this invoice");
      }
      if (type === "seller" && !isOwningSeller) {
        return handleResponse(res, 403, "Not authorized to view this invoice");
      }
    }

    let invoice = await getInvoiceForOrder(order.orderId, type);

    const forceRegenerate = req.query.regenerate === "true" || !invoice || invoice.pdfVersion !== 2;

    // If invoice is missing or needs upgrade to pdfVersion 2, generate/update on-demand now
    if (forceRegenerate) {
      const isDelivered =
        String(order.status).toLowerCase() === "delivered" ||
        String(order.orderStatus).toLowerCase() === "delivered" ||
        String(order.workflowStatus).toUpperCase() === "DELIVERED" ||
        Boolean(order.deliveredAt);

      if (isDelivered) {
        try {
          const { generateOrderInvoices } = await import("../services/finance/invoiceService.js");
          await generateOrderInvoices(order._id, true);
          invoice = await getInvoiceForOrder(order.orderId, type);
        } catch (genErr) {
          console.error(`[getOrderInvoice] On-demand invoice generation error for ${order.orderId}:`, genErr);
        }
      }
    }

    if (!invoice) {
      return handleResponse(res, 404, "Invoice not yet generated for this order — invoices are created once the order is delivered.");
    }

    return handleResponse(res, 200, "Invoice fetched", {
      invoiceNumber: invoice.invoiceNumber,
      pdfUrl: invoice.pdfUrl,
      grandTotal: invoice.grandTotal,
      generatedAt: invoice.generatedAt,
    });
  } catch (error) {
    console.error("getOrderInvoice error:", error);
    return handleResponse(res, 500, "Failed to fetch invoice");
  }
};

// Legacy Order.status values in their real-world order (BRD §4.9's
// abstract "Order confirmed → Rider assigned → Picked up → Out for
// delivery → Delivered" sequence, mapped onto this codebase's actual enum
// per shared/utils/orderStatus.js's LEGACY_ENUM/legacyFromWorkflow).
// cancelled/disputed/refunded/etc. are terminal/side-states, not part of
// the forward sequence, so skip-detection only applies when both the old
// and new status are in this list.
const ADMIN_STATUS_SEQUENCE = [
  "pending",
  "confirmed",
  "packed",
  "handed_over_to_logistics",
  "out_for_delivery",
  "delivered",
];

// Root admin override: move every field the apps derive status from, not just `status`.
// Delivered and cancelled have their own settlement/compensation paths below.
function applyAdminStatusOverride(order, status) {
  if (order.workflowVersion >= 2 || order.workflowStatus) {
    order.workflowStatus =
      status === "confirmed" && order.fulfillmentMethod !== "platform_logistics"
        ? WORKFLOW_STATUS.SELLER_ACCEPTED
        : workflowFromLegacyStatus(status);
  }
  order.deliveredAt = undefined;
  order.cancelledBy = undefined;
  order.cancelReason = undefined;
  order.deliveryRiderStep =
    status === "out_for_delivery" ? 3 : status === "handed_over_to_logistics" ? 2 : order.deliveryBoy ? 1 : undefined; // schema allows 1-4
  if (["pending", "confirmed", "packed"].includes(status)) {
    order.outForDeliveryAt = undefined;
    order.pickupConfirmedAt = undefined;
  }
  if (["pending", "confirmed"].includes(status)) order.sellerPackedAt = undefined;
  if (status === "pending") {
    // Give the seller a fresh window, or the auto-cancel job would cancel it at once.
    order.sellerPendingExpiresAt = undefined;
    order.expiresAt = undefined;
    order.sellerAcceptDeadline = new Date(Date.now() + SELLER_ACCEPT_DEADLINE_MS());
  }
}

// Sellers should only ever see an admin-commission figure for a line when that
// commission was actually configured at their own shop level — never the raw
// admin/category/city-level commission breakdown that determines the customer's
// price. Strips those fields from a lean order object before it reaches a seller.
const ADMIN_COMMISSION_LINE_FIELDS = [
  "adminProductCommission",
  "appliedCommissionCategoryId",
  "appliedCommissionCategoryLevel",
  "appliedCommissionCategoryName",
  "appliedCommissionType",
  "appliedCommissionValue",
  "appliedCommissionFixedRule",
  "commissionFallbackTrail",
  "bulkCommissionRateApplied",
];

const sanitizeCommissionFieldsForSeller = (order) => {
  if (order.paymentBreakdown) {
    delete order.paymentBreakdown.adminProductCommissionTotal;
    delete order.paymentBreakdown.platformLogisticsMargin;
    delete order.paymentBreakdown.platformTotalEarning;

    if (Array.isArray(order.paymentBreakdown.lineItems)) {
      order.paymentBreakdown.lineItems = order.paymentBreakdown.lineItems.map((line) => {
        const sanitizedLine = { ...line };
        const appliedAtShopLevel = sanitizedLine.appliedCommissionSourceLevel === "shop";
        if (!appliedAtShopLevel) {
          for (const field of ADMIN_COMMISSION_LINE_FIELDS) {
            delete sanitizedLine[field];
          }
        }
        delete sanitizedLine.appliedCommissionSourceLevel;
        delete sanitizedLine.appliedCommissionSourceId;
        delete sanitizedLine.appliedCommissionSource;
        return sanitizedLine;
      });
    }

    if (order.paymentBreakdown.snapshots) {
      delete order.paymentBreakdown.snapshots.categoryCommissionSettings;
    }
  }

  if (order.pricingSnapshot) {
    delete order.pricingSnapshot.categoryCommissionSettings;
    delete order.pricingSnapshot.cityCommission;
    delete order.pricingSnapshot.appliedCommissionSources;
    delete order.pricingSnapshot.rolloutVerification;
  }

  return order;
};

export const getOrderDetails = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { role } = req.user;
    const userId = req.user?.id ?? req.user?._id;
    const uid = userId != null ? String(userId).trim() : "";

    const orderKey = orderMatchQueryFlexible(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    let order = await Order.findOne(orderKey)
      .populate("customer", "name email phone")
      .populate({
        path: "items.product",
        select: "name mainImage price salePrice categoryId",
        populate: { path: "categoryId", select: "packagingType name" },
      })
      .populate("deliveryBoy", "name phone email profileImage vehicleType vehicleNumber currentArea isOnline isVerified location lastLocationAt")
      .populate("deliveryPartner", "name phone email profileImage vehicleType vehicleNumber currentArea isOnline isVerified location lastLocationAt")
      .populate("returnDeliveryBoy", "name phone email profileImage vehicleType vehicleNumber")
      .populate("guestCourierAssignment", "courier taskType status assignedAt emailStatus lastAccessedAt tokenVersion")
      .populate("returnGuestCourierAssignment", "courier taskType status assignedAt emailStatus lastAccessedAt tokenVersion")
      .populate({
        path: "seller",
        select: "shopName name address city state pincode gstNumber location phone ownerId",
        populate: { path: "ownerId", select: "name phone email" },
      })
      .lean();

    if (order) {
      if (order.seller && typeof order.seller === "object") {
        order.sellerStoreName = order.seller.shopName || order.seller.name;
        order.sellerName = order.seller.ownerId?.name || order.seller.name;
        order.sellerAddress = order.seller.address || [order.seller.city, order.seller.state, order.seller.pincode].filter(Boolean).join(", ");
        order.sellerGst = order.seller.gstNumber;
      }
      [order] = await attachDeliveryPartners([order]);
    }

    if (!order) {
      if (orderId && orderId.startsWith("CHK-")) {
        const group = await CheckoutGroup.findOne({ checkoutGroupId: orderId }).lean();
        if (group) {
          // Construct virtual summary from snapshots
          const virtualSummary = {
            orderId: group.checkoutGroupId,
            status: group.status?.toLowerCase() || "pending",
            orderStatus: group.status?.toLowerCase() || "pending",
            paymentStatus: group.paymentStatus === "CAPTURED" ? "PAID" : (group.paymentStatus || "CREATED"),
            workflowStatus: group.status || "CREATED",
            pricing: {
              subtotal: group.pricingSummary?.subtotal || 0,
              deliveryFee: group.pricingSummary?.deliveryFee || 0,
              platformFee: group.pricingSummary?.platformFee || 0,
              total: group.pricingSummary?.totalAmount || 0,
            },
            address: group.addressSnapshot || {},
            items: [], // Snapshots can be complex; return empty for now to avoid display errors
            createdAt: group.createdAt,
            isGroupSummary: true,
            isFragmented: true, // Indicates this is a summary of potentially multiple orders
          };
          return handleResponse(res, 200, "Group summary retrieved", virtualSummary);
        }
      }
      return handleResponse(res, 404, "Order not found");
    }

    // BUGFIX: Defensive check for customer reference integrity
    // If customer field is null or undefined, log error and attempt recovery
    if (!order.customer) {
      console.error(`[ORDER_BUG] Order ${orderId} has null/undefined customer field`, {
        orderId: order.orderId,
        _id: order._id,
        workflowStatus: order.workflowStatus,
        timestamp: new Date().toISOString(),
      });

      // Attempt to fetch order without populate to check raw customer field
      const rawOrder = await Order.findOne(orderKey).lean();
      if (rawOrder && rawOrder.customer) {
        // Customer reference exists but failed to populate
        console.error(`[ORDER_BUG] Customer reference exists but failed to populate`, {
          orderId: order.orderId,
          customerRef: rawOrder.customer,
        });
        // Use the raw customer reference for authorization
        order.customer = rawOrder.customer;
      } else {
        // Customer field is truly null/undefined in database
        console.error(`[ORDER_BUG] Customer field is null in database`, {
          orderId: order.orderId,
        });
        return handleResponse(
          res,
          500,
          "Order data integrity error: customer reference is missing",
        );
      }
    }

    if (!order.workflowStatus) {
      order.workflowStatus = resolveWorkflowStatus(order);
    }

    // --- Data Isolation Check ---
    const roleNorm = String(role || "").toLowerCase();
    const sellerIdStr =
      typeof order.seller === "object" && order.seller?._id
        ? order.seller._id.toString()
        : order.seller?.toString();

    // BUGFIX: Normalize customer reference to handle both populated and unpopulated cases
    const customerIdStr = refToIdString(order.customer);

    const isOwnerCustomer =
      (roleNorm === "customer" || roleNorm === "user") &&
      order.customer &&
      customerIdStr === uid;

    let isOwnerSeller = false;
    if (role === "seller") {
      const candidateIds = [
        req.user?.activeStoreId,
        uid,
        req.user?.accountId,
        req.user?.id,
      ]
        .map((s) => String(s || "").trim())
        .filter(Boolean);

      if (candidateIds.includes(sellerIdStr)) {
        isOwnerSeller = true;
      } else {
        const ownerId = req.user?.accountId || uid;
        if (ownerId) {
          try {
            const storeExists = await Store.exists({ _id: sellerIdStr, ownerId });
            if (storeExists) {
              isOwnerSeller = true;
            }
          } catch (err) {
            console.warn("[getOrderDetails] Store exists check error:", err.message);
          }
        }
      }
    }

    const primaryRiderId = refToIdString(order.deliveryBoy);
    const returnRiderId = refToIdString(order.returnDeliveryBoy);
    const isAssignedDeliveryBoy =
      role === "delivery" &&
      (primaryRiderId === uid || returnRiderId === uid);
    
    // ALLOW view if it is a broadcasted delivery or return that is not yet assigned
    const isBroadcastedOrder = 
      role === "delivery" && 
      ((!order.deliveryBoy && order.workflowStatus === WORKFLOW_STATUS.DELIVERY_SEARCH) || 
       (!order.returnDeliveryBoy && ["return_approved", "return_pickup_assigned"].includes(order.returnStatus)));

    const isAdmin = isAdminScopedUser(req.user);

    if (
      !isOwnerCustomer &&
      !isOwnerSeller &&
      !isAssignedDeliveryBoy &&
      !isBroadcastedOrder &&
      !isAdmin
    ) {
      // BUGFIX: Improved error message to distinguish authorization failure from missing order
      console.warn(`[ORDER_ACCESS] Authorization denied for order ${orderId}`, {
        orderId: order.orderId,
        requestedBy: uid,
        role: roleNorm,
        customerIdStr,
        hasCustomer: !!order.customer,
      });
      return handleResponse(
        res,
        403,
        "Access denied. You are not authorized to view this order.",
      );
    }
    // -----------------------------

    if (isOwnerSeller) {
      order = sanitizeCommissionFieldsForSeller(order);
    }

    // Socket events make the OTP appear instantly, but sockets are ephemeral.
    // Return the still-active code to its owning customer so a browser refresh
    // restores the same OTP and its original expiration countdown.
    if (isOwnerCustomer && !["delivered", "cancelled"].includes(String(order.status || "").toLowerCase())) {
      const activeDeliveryOtp = await OrderOtp.findOne({
        orderId: order.orderId,
        type: "delivery",
        consumedAt: null,
        expiresAt: { $gt: new Date() },
      })
        .sort({ lastGeneratedAt: -1, createdAt: -1 })
        .select("code expiresAt lastGeneratedAt")
        .lean();
      order.activeDeliveryOtp = activeDeliveryOtp?.code
        ? {
            otp: activeDeliveryOtp.code,
            expiresAt: activeDeliveryOtp.expiresAt,
            requestedAt: activeDeliveryOtp.lastGeneratedAt,
            deliveryPersonNearby: true,
          }
        : null;
    }

    const viewerSafeOrder = redactDeliveredCustomerDetails(order, req.user);
    const maskedOrder = await maskOrderForViewer(attachDisplayStatus(viewerSafeOrder), req.user);
    return handleResponse(res, 200, "Order details fetched", maskedOrder);
  } catch (error) {
    console.error(`[ORDER_ERROR] Error fetching order details:`, error);
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   REORDER ("Buy Again")
================================ */
export const reorderOrder = async (req, res) => {
  try {
    const manifest = await buildReorderManifest(req.user.id, req.params.orderId);
    return handleResponse(res, 200, "Reorder manifest built", manifest);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

/* ===============================
   CANCEL ORDER
================================ */
export const cancelOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { reason } = req.body;
    const customerId = req.user.id;

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne({ ...orderKey, customer: customerId });

    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    if (order.workflowVersion >= 2) {
      const workflowStatus = resolveWorkflowStatus(order);
      try {
        if (
          workflowStatus === WORKFLOW_STATUS.SELLER_PENDING ||
          workflowStatus === WORKFLOW_STATUS.PREORDER_HOLD
        ) {
          const updated = await customerCancelV2(
            customerId,
            order.orderId,
            reason,
          );
          return handleResponse(res, 200, "Order cancelled successfully", updated);
        }

        const updated = await requestCustomerCancellationApproval(
          customerId,
          order.orderId,
          reason,
        );
        return handleResponse(
          res,
          202,
          "Cancellation request sent to admin for approval",
          updated,
        );
      } catch (e) {
        return handleResponse(res, e.statusCode || 500, e.message);
      }
    }

    if (order.status !== "pending") {
      try {
        const updated = await requestCustomerCancellationApproval(
          customerId,
          order.orderId,
          reason,
        );
        return handleResponse(
          res,
          202,
          "Cancellation request sent to admin for approval",
          updated,
        );
      } catch (e) {
        return handleResponse(res, e.statusCode || 500, e.message);
      }
    }

    order.status = "cancelled";
    order.orderStatus = "cancelled";
    order.cancelledBy = "customer";
    order.cancelReason = reason || "Cancelled by user";
    await order.save();
    await releaseCouponUsageForOrder(order);

    emitNotificationEvent(NOTIFICATION_EVENTS.ORDER_CANCELLED, {
      orderId: order.orderId,
      customerId: order.customer,
      userId: order.customer,
      sellerId: order.seller,
      customerMessage: "Your order has been cancelled successfully.",
      sellerMessage: `Order #${order.orderId} was cancelled by the customer.`,
    });

    try {
      await invalidate(buildKey("orders", "customer", `${customerId}:*`));
    } catch (cacheErr) {
      console.warn("[cancelOrder] cache invalidation failed:", cacheErr.message);
    }

    if (order.paymentBreakdown?.grandTotal != null) {
      try {
        await reverseOrderFinanceOnCancellation(order._id, {
          actorId: customerId,
          reason: reason || "Cancelled by customer before acceptance",
        });
      } catch (financeError) {
        console.warn("[cancelOrder] finance reversal failed:", financeError.message);
      }
    }

    return handleResponse(res, 200, "Order cancelled successfully", order);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const approveCancelOrderRequest = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { note } = req.body || {};
    const adminId = req.user.id;

    const updated = await approveCustomerCancellationRequest(adminId, orderId, note);

    try {
      await invalidate(buildKey("orders", "customer", `${updated.customer.toString()}:*`));
    } catch (cacheErr) {
      console.warn("[approveCancelOrderRequest] cache invalidation failed:", cacheErr.message);
    }

    return handleResponse(
      res,
      200,
      "Cancellation request approved",
      await maskOrderForViewer(typeof updated.toObject === "function" ? updated.toObject() : updated, req.user),
    );
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const rejectCancelOrderRequest = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { note } = req.body || {};
    const adminId = req.user.id;

    const updated = await rejectCustomerCancellationRequest(adminId, orderId, note);

    try {
      await invalidate(buildKey("orders", "customer", `${updated.customer.toString()}:*`));
    } catch (cacheErr) {
      console.warn("[rejectCancelOrderRequest] cache invalidation failed:", cacheErr.message);
    }

    return handleResponse(
      res,
      200,
      "Cancellation request rejected",
      await maskOrderForViewer(typeof updated.toObject === "function" ? updated.toObject() : updated, req.user),
    );
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

/* ===============================
   REQUEST RETURN (Customer)
================================ */
export const requestReturn = async (req, res) => {
  try {
    const { orderId } = req.params;
    const customerId = req.user.id;
    const { items, reason, images, reasonDetail, conditionAssurance } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return handleResponse(
        res,
        400,
        "Please select at least one item to return.",
      );
    }
    if (!reason || typeof reason !== "string" || reason.trim().length === 0) {
      return handleResponse(res, 400, "Return reason is required.");
    }

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne({ ...orderKey, customer: customerId });

    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    const isDelivered =
      order.status === "delivered" ||
      order.status === "disputed" ||
      Boolean(order.deliveredAt) ||
      order.workflowStatus === "DELIVERED";

    if (!isDelivered) {
      return handleResponse(
        res,
        400,
        "Return can only be requested for delivered orders.",
      );
    }

    if (order.returnStatus && order.returnStatus !== "none") {
      return handleResponse(
        res,
        400,
        "Return request already exists for this order.",
      );
    }

    const now = new Date();
    const platformSettings = await Setting.findOne({}).lean();

    // Category-based refund control: a category can disable returns outright
    // or set its own (typically shorter) return window, overriding the
    // platform-wide default for items in that category.
    const requestedProductIds = items
      .map((entry) => order.items?.[entry?.itemIndex]?.product)
      .filter(Boolean);
    let categoryRefundOverrideHours = null;
    if (requestedProductIds.length > 0) {
      const requestedProducts = await Product.find({ _id: { $in: requestedProductIds } })
        .select("_id name categoryId")
        .lean();
      const categoryIds = Array.from(
        new Set(requestedProducts.map((p) => String(p.categoryId || "")).filter(Boolean)),
      );
      if (categoryIds.length > 0) {
        const Category = (await import("../models/category.js")).default;
        const categories = await Category.find({ _id: { $in: categoryIds } })
          .select("_id name returnEligible refundWindowHours")
          .lean();
        const categoryById = new Map(categories.map((c) => [String(c._id), c]));

        const ineligibleProduct = requestedProducts.find((p) => {
          const cat = categoryById.get(String(p.categoryId || ""));
          return cat && cat.returnEligible === false;
        });
        if (ineligibleProduct) {
          return handleResponse(
            res,
            400,
            `"${ineligibleProduct.name}" is not eligible for return per category policy.`,
          );
        }

        const configuredWindows = categories
          .map((c) => c.refundWindowHours)
          // Number(null) is 0, not NaN — filter out unset values first so a
          // category with no window configured doesn't win as a spurious
          // "0-hour" override via Math.min below.
          .filter((hours) => hours !== null && hours !== undefined)
          .map((hours) => Number(hours))
          .filter((hours) => Number.isFinite(hours) && hours >= 0);
        if (configuredWindows.length > 0) {
          categoryRefundOverrideHours = Math.min(...configuredWindows);
        }
      }
    }

    const { eligibleAt, windowExpiresAt, eligibleDelay, windowMinutes } =
      computeReturnWindowForOrder(
        order,
        categoryRefundOverrideHours ?? platformSettings?.refundWindowHours,
      );

    if (now < eligibleAt) {
      return handleResponse(
        res,
        400,
        `Return is available after ${eligibleDelay} minutes from delivery. Please try again later.`,
      );
    }

    if (windowExpiresAt && now > windowExpiresAt) {
      return handleResponse(
        res,
        400,
        `Return window has expired. You can only request a return within ${windowMinutes} minutes of delivery.`,
      );
    }

    const selectedItems = [];
    for (const entry of items) {
      const { itemIndex, quantity } = entry || {};
      if (
        typeof itemIndex !== "number" ||
        itemIndex < 0 ||
        itemIndex >= order.items.length
      ) {
        return handleResponse(res, 400, "Invalid item selection for return.");
      }
      const original = order.items[itemIndex];
      const qty = Number(quantity) || original.quantity;
      if (qty <= 0 || qty > original.quantity) {
        return handleResponse(
          res,
          400,
          "Invalid quantity for one of the return items.",
        );
      }

      selectedItems.push({
        product: original.product,
        name: original.name,
        quantity: qty,
        price: original.price,
        image: original.image || original.thumbnail || "",
        variantSlot: original.variantSlot,
        variantName: original.variantName,
        itemIndex,
        status: "requested",
      });
    }

    order.returnStatus = "return_requested";
    order.returnReason = reason.trim();
    order.returnReasonDetail = reasonDetail?.trim() || "";
    order.returnConditionAssurance = Boolean(conditionAssurance);
    order.returnImages = Array.isArray(images) ? images.slice(0, 5) : [];
    order.returnItems = selectedItems;
    order.returnRequestedAt = now;
    order.returnEligibleAt = eligibleAt;
    order.returnWindowExpiresAt = windowExpiresAt;
    order.returnDeadline = windowExpiresAt;

    await order.save();

    const adminIds = (await Admin.find().select("_id").lean()).map((a) => a?._id).filter(Boolean);

    emitReturnStatusUpdate(order);
    // Fetch customer name/phone to enrich the seller popup
    let customerName = order.address?.name || "";
    let customerPhone = order.address?.phone || "";
    try {
      const customerDoc = await User.findById(order.customer).select("name phone").lean();
      if (customerDoc) {
        customerName = customerName || customerDoc.name || "";
        customerPhone = customerPhone || customerDoc.phone || "";
      }
    } catch { /* non-critical */ }

    const sellerAlertPayload = {
      orderId: order.orderId,
      returnStatus: order.returnStatus,
      returnReason: order.returnReason,
      returnReasonDetail: order.returnReasonDetail,
      returnRequestedAt: order.returnRequestedAt,
      customerName,
      customerPhone,
      returnItems: (order.returnItems || []).map((item) => ({
        name: item.name || "",
        quantity: item.quantity,
        price: item.price,
        image: item.image || "",
        variantSlot: item.variantSlot || "",
      })),
    };

    await Promise.all([
      emitNotificationEvent(NOTIFICATION_EVENTS.RETURN_REQUESTED, {
        orderId: order.orderId,
        // A delivered order can have more than one return request over its
        // lifetime (for example after a rejection).  Include this occurrence
        // in the notification dedupe key so a new request is never mistaken
        // for the previous one.
        messageCreatedAt: order.returnRequestedAt?.toISOString?.() || String(order.returnRequestedAt),
        customerId: order.customer,
        sellerId: order.seller,
        adminIds,
        data: {
          reason: order.returnReason,
          reasonDetail: order.returnReasonDetail,
        },
      }),
      emitToSeller(order.seller?.toString(), {
        event: "return:requested",
        payload: sellerAlertPayload,
      }),
    ]);

    return handleResponse(
      res,
      200,
      "Return request submitted successfully",
      order,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET RETURN DETAILS (Order-scoped)
================================ */
export const getReturnDetails = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: userId, role } = req.user;

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne(orderKey)
      .populate("customer", "name phone")
      .populate("seller", "shopName name")
      .populate("returnDeliveryBoy", "name phone");

    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    const isOwnerCustomer =
      (role === "customer" || role === "user") &&
      order.customer?._id?.toString() === userId;
    const isOwnerSeller =
      role === "seller" && order.seller?._id?.toString() === userId;
    const isAssignedReturnDelivery =
      role === "delivery" &&
      order.returnDeliveryBoy?._id?.toString() === userId;
    const isAdmin = role === "admin";

    if (
      !isOwnerCustomer &&
      !isOwnerSeller &&
      !isAssignedReturnDelivery &&
      !isAdmin
    ) {
      return handleResponse(
        res,
        403,
        "Access denied. You are not authorized to view this return.",
      );
    }

    let returnDeliveryCommission = order.returnDeliveryCommission;
    if (
      returnDeliveryCommission === undefined ||
      returnDeliveryCommission === null
    ) {
      try {
        const settings = await Setting.findOne({});
        returnDeliveryCommission = Number(settings?.returnDeliveryCommission) || 30;
      } catch {
        returnDeliveryCommission = 30;
      }
    }

    // Fetch active OTP if in pickup assigned status
    let activeOtp = null;
    if (order.returnStatus === "return_pickup_assigned") {
      const otpDoc = await OrderOtp.findOne({
        orderId: order.orderId,
        type: "return_pickup",
        consumedAt: null,
        expiresAt: { $gt: new Date() },
      }).sort({ createdAt: -1 });
      activeOtp = otpDoc?.code || null;
    }

    const payload = {
      orderId: order.orderId,
      status: order.status,
      returnStatus: order.returnStatus,
      returnReason: order.returnReason,
      returnReasonDetail: order.returnReasonDetail,
      returnConditionAssurance: order.returnConditionAssurance,
      returnRejectedReason: order.returnRejectedReason,
      returnRequestedAt: order.returnRequestedAt,
      returnDeadline: order.returnDeadline,
      returnEligibleAt: order.returnEligibleAt,
      returnWindowExpiresAt: order.returnWindowExpiresAt,
      returnImages: order.returnImages || [],
      returnItems: order.returnItems || [],
      returnRefundAmount: order.returnRefundAmount,
      returnDeliveryCommission,
      returnDeliveryBoy: order.returnDeliveryBoy || null,
      returnQcStatus: order.returnQcStatus,
      returnQcAt: order.returnQcAt,
      returnQcNote: order.returnQcNote,
      returnPickupOtp: activeOtp,
    };

    return handleResponse(res, 200, "Return details fetched", payload);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   UPDATE ORDER STATUS (Admin/Seller/Delivery)
================================ */
export const updateOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status, deliveryBoyId, cancelReason } = req.body;
    const { id: userId, role } = req.user;
    const isAdmin = isAdminScopedUser(req.user);
    // Root admins may set any status; operator staff keep the workflow checks below.
    const isRootAdmin = role === "admin" || role === "superadmin";

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne(orderKey);

    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    const canonicalOrderId = order.orderId;
    const isPlatformLogisticsOrder =
      String(order.fulfillmentMethod || "").toLowerCase() === "platform_logistics" ||
      (!order.fulfillmentMethod && String(order.logisticsMode || "zinto").toLowerCase() === "zinto");
    const isCustomerPickupOrder =
      String(order.fulfillmentMethod || "").toLowerCase() === "customer_pickup" ||
      String(order.logisticsMode || "").toLowerCase() === "pickup";

    if (
      isCustomerPickupOrder &&
      role !== "seller" &&
      !isAdmin &&
      String(status || "").toLowerCase() === "delivered"
    ) {
      return handleResponse(
        res,
        403,
        "Only the seller can complete customer pickup using OTP and a handover photo",
      );
    }

    if (
      order.workflowVersion >= 2 &&
      isPlatformLogisticsOrder &&
      role !== "seller" &&
      !isRootAdmin &&
      String(status || "").toLowerCase() === "handed_over_to_logistics"
    ) {
      return handleResponse(res, 403, "Only the seller can confirm product handover with a photo");
    }

    if (
      order.workflowVersion >= 2 &&
      isPlatformLogisticsOrder &&
      role !== "seller" &&
      !isRootAdmin &&
      String(status || "").toLowerCase() === "out_for_delivery"
    ) {
      return handleResponse(
        res,
        409,
        "The assigned rider must use Start delivery after the seller confirms handover",
      );
    }

    if (order.workflowVersion >= 2 && role === "seller" && status) {
      try {
        const updated = await sellerUpdateStatusAtomic(
          userId,
          canonicalOrderId,
          String(status).toLowerCase(),
          { cancelReason, pickupProofImages: req.body.pickupProofImages, deliveryProofImages: req.body.deliveryProofImages, otp: req.body.otp },
        );
        if (updated) {
          if (updated.__pendingApproval) {
            return handleResponse(res, 202, "Cancellation request sent to admin for approval", updated.order);
          }
          return handleResponse(res, 200, "Order status updated", updated);
        }
        // null => legacy order path below (workflowVersion check already done, so shouldn't happen)
      } catch (e) {
        return handleResponse(res, e.statusCode || 500, e.message || "Failed to update status");
      }
    }

    // --- Data Isolation Check ---
    const isOwnerSeller =
      role === "seller" && order.seller?.toString() === userId;
    const isAssignedDeliveryBoy =
      role === "delivery" && order.deliveryBoy?.toString() === userId;
    if (!isOwnerSeller && !isAssignedDeliveryBoy && !isAdmin) {
      return handleResponse(
        res,
        403,
        "Access denied. You are not authorized to update this order.",
      );
    }
    // -----------------------------

    const oldStatus = order.status;

    // OPR-48/51/64 (BRD §5.3 Don't list): an operator/admin can't skip a
    // status step without a reason, or mark an order Delivered without a
    // logged, connected completion call first. Scoped to isAdmin callers
    // only — the seller (workflowVersion>=2) and delivery-boy paths above
    // already return earlier with their own (photo/OTP) gating, so this
    // never touches those flows.
    if (isAdmin && !isRootAdmin && status && String(status).toLowerCase() !== String(oldStatus).toLowerCase()) {
      const newStatusLower = String(status).toLowerCase();
      const oldIndex = ADMIN_STATUS_SEQUENCE.indexOf(String(oldStatus).toLowerCase());
      const newIndex = ADMIN_STATUS_SEQUENCE.indexOf(newStatusLower);
      if (oldIndex !== -1 && newIndex !== -1 && newIndex > oldIndex + 1 && !String(req.body.reason || "").trim()) {
        return handleResponse(
          res,
          400,
          "A reason is required to skip a status step.",
        );
      }
      if (newStatusLower === "delivered") {
        const completed = await hasLoggedCompletionCall(order._id);
        if (!completed) {
          return handleResponse(
            res,
            400,
            "A completion call to the customer must be logged before marking this order Delivered.",
          );
        }
      }
    }

    const targetStatus = String(status || "").toLowerCase();
    if (
      targetStatus &&
      targetStatus !== "cancelled" &&
      (oldStatus === "cancelled" || order.workflowStatus === WORKFLOW_STATUS.CANCELLED) &&
      order.financeFlags?.cancellationReversed &&
      (order.paymentStatus === "REFUNDED" ||
        Number(order.pricing?.walletAmount || order.paymentBreakdown?.walletAmount) > 0)
    ) {
      return handleResponse(
        res,
        409,
        "The customer has already been refunded for this order. Place a new order instead of reopening it.",
      );
    }

    if (status) {
      order.status = status;
      order.orderStatus = status;
    }
    // Operators confirming a seller-pending order must move the workflow too
    // (not just legacy status), or "Book rider" stays locked on SELLER_PENDING.
    const operatorConfirmsPending =
      isAdmin && !isRootAdmin && targetStatus === "confirmed" &&
      order.workflowStatus === WORKFLOW_STATUS.SELLER_PENDING;
    const confirmsFromPending =
      targetStatus === "confirmed" && order.workflowStatus === WORKFLOW_STATUS.SELLER_PENDING;
    if (
      operatorConfirmsPending ||
      (isRootAdmin && targetStatus !== "delivered" && ADMIN_STATUS_SEQUENCE.includes(targetStatus))
    ) {
      applyAdminStatusOverride(order, targetStatus);
    }
    if (isAdmin && confirmsFromPending) {
      // Manual confirm == seller acceptance: stamp it and start the delivery countdown.
      const now = new Date();
      order.sellerAcceptedAt = now;
      order.set(await instantAcceptTimerSet(order, now));
    }
    if (deliveryBoyId) order.deliveryBoy = deliveryBoyId;
    if (req.body.externalLogisticsProvider) order.externalLogisticsProvider = req.body.externalLogisticsProvider;
    if (req.body.externalTrackingLink) order.externalTrackingLink = req.body.externalTrackingLink;
    if (req.body.pickupProofImages) order.pickupProofImages = req.body.pickupProofImages;
    if (req.body.deliveryProofImages) order.deliveryProofImages = req.body.deliveryProofImages;

    // Legacy orders: keep rider UI step in sync with status (delivery app refresh-safe)
    if (
      isAssignedDeliveryBoy &&
      role === "delivery" &&
      order.workflowVersion < 2 &&
      status
    ) {
      if (status === "packed") order.deliveryRiderStep = 2;
      else if (status === "out_for_delivery") order.deliveryRiderStep = 3;
    }

    // Handle Cancellation (Stock Reversal & Transaction Update)
    if (status === "cancelled" && oldStatus !== "cancelled") {
      const cancellationReason = String(
        cancelReason || (isAdmin ? "Cancelled by admin" : `Cancelled by ${role}`),
      ).trim().slice(0, 500);

      order.cancelledBy = isAdmin ? "admin" : (role === "seller" ? "seller" : "system");
      order.cancelReason = cancellationReason;
      if (order.workflowVersion >= 2 || order.workflowStatus) {
        order.workflowStatus = WORKFLOW_STATUS.CANCELLED;
      }
      if (isAdmin && order.cancellationRequest?.status === "pending") {
        order.cancellationRequest = {
          ...(order.cancellationRequest?.toObject?.() || order.cancellationRequest || {}),
          status: "approved",
          reviewedAt: new Date(),
          reviewedBy: userId,
          adminNote: cancellationReason,
        };
      }

      // Persist the canonical cancelled state first, then use the shared
      // compensation path used by every other cancellation flow. This keeps
      // stock, coupons, refunds, wallets and transaction mirrors consistent.
      await order.save();
      await compensateOrderCancellation(order, canonicalOrderId);
      logOrderEvent(canonicalOrderId, { type: "order_cancelled", actorRole: isAdmin ? "admin" : role, actorId: userId, note: cancellationReason });

      emitNotificationEvent(NOTIFICATION_EVENTS.ORDER_CANCELLED, {
        orderId: canonicalOrderId,
        customerId: order.customer,
        userId: order.customer,
        sellerId: order.seller,
        customerMessage: `Your order was cancelled by an administrator. Reason: ${cancellationReason}`,
        sellerMessage: `Order #${canonicalOrderId} was cancelled by an administrator.`,
      });

      emitOrderStatusUpdate(
        canonicalOrderId,
        {
          workflowStatus: WORKFLOW_STATUS.CANCELLED,
          status: "cancelled",
          orderStatus: "cancelled",
          cancelReason: cancellationReason,
        },
        order.customer,
        order.seller,
        [order.deliveryBoy].filter(Boolean),
      );

      try {
        await invalidate(buildKey("orders", "customer", `${order.customer.toString()}:*`));
      } catch (cacheErr) {
        console.warn("[updateOrderStatus] cancelled cache invalidation failed:", cacheErr.message);
      }

      const cancelledOrder = await Order.findById(order._id);
      return handleResponse(
        res,
        200,
        isAdmin ? "Order cancelled by admin" : "Order cancelled",
        cancelledOrder || order,
      );
    }

    // Handle Confirmation/Delivery (Settle Transaction for Demo)
    if (
      status === "delivered" &&
      (oldStatus !== "delivered" ||
        ((order.workflowVersion >= 2 || order.workflowStatus) &&
          order.workflowStatus !== WORKFLOW_STATUS.DELIVERED))
    ) {
      order.deliveredAt = new Date();
      if (order.workflowVersion >= 2 || order.workflowStatus) {
        order.workflowStatus = WORKFLOW_STATUS.DELIVERED;
      }
      order.deliveryRiderStep = Math.max(Number(order.deliveryRiderStep || 0), 4);

      // Important: persist deliveryBoy/status first so settlement can correctly:
      // - queue rider payout
      // - mark COD cash collected (system float)
      await order.save();
      let settlementDeferred = false;
      try {
        await applyDeliveredSettlement(order, canonicalOrderId);
      } catch (settlementError) {
        // Admin may force the operational state to DELIVERED before an ONLINE
        // payment capture arrives. Keep that override, and let the capture
        // flow apply settlement immediately after the money is confirmed.
        if (
          isAdmin &&
          settlementError?.message === "Cannot settle delivered online order before payment capture"
        ) {
          settlementDeferred = true;
        } else {
          throw settlementError;
        }
      }

      logOrderEvent(canonicalOrderId, { type: "delivered", actorRole: isAdmin ? "admin" : role, actorId: userId });
      emitNotificationEvent(NOTIFICATION_EVENTS.ORDER_DELIVERED, {
        orderId: canonicalOrderId,
        customerId: order.customer,
        userId: order.customer,
        sellerId: order.seller,
        deliveryId: order.deliveryBoy,
      });

      const refreshed = await Order.findById(order._id);
      const deliveredOrder = refreshed || order;
      emitOrderStatusUpdate(
        canonicalOrderId,
        {
          workflowStatus: deliveredOrder.workflowStatus || WORKFLOW_STATUS.DELIVERED,
          status: "delivered",
          orderStatus: "delivered",
          deliveredAt: deliveredOrder.deliveredAt,
        },
        deliveredOrder.customer || order.customer,
        deliveredOrder.seller || order.seller,
        [deliveredOrder.deliveryBoy || order.deliveryBoy].filter(Boolean),
      );
      try {
        await invalidate(buildKey("orders", "customer", `${order.customer.toString()}:*`));
      } catch (cacheErr) {
        console.warn("[updateOrderStatus] delivered cache invalidation failed:", cacheErr.message);
      }
      return handleResponse(
        res,
        200,
        settlementDeferred
          ? "Order marked as delivered; settlement will start after online payment is captured"
          : "Order marked as delivered and settlement updated",
        await maskOrderForViewer(
          typeof deliveredOrder.toObject === "function" ? deliveredOrder.toObject() : deliveredOrder,
          req.user,
        ),
      );
    }

    await order.save();

    try {
      await invalidate(buildKey("orders", "customer", `${order.customer.toString()}:*`));
    } catch (cacheErr) {
      console.warn("[updateOrderStatus] cache invalidation failed:", cacheErr.message);
    }

    if (isRootAdmin && status) {
      emitOrderStatusUpdate(
        canonicalOrderId,
        { workflowStatus: order.workflowStatus, status, orderStatus: status },
        order.customer,
        order.seller,
        [order.deliveryBoy].filter(Boolean),
      );
    }

    // Any other status this legacy path sets (confirmed/packed/out_for_delivery/
    // admin override) — cancelled and delivered already logged their own
    // entries above and returned early, so this never double-logs them.
    if (status && String(status).toLowerCase() !== oldStatus) {
      logOrderEvent(canonicalOrderId, {
        type: "status_advanced",
        actorRole: isAdmin ? "admin" : role,
        actorId: userId,
        note: String(req.body.reason || ""),
        meta: { status },
      });
    }

    if (status === "confirmed" && role === "seller") {
      // This order is now 'Automatic' for delivery partners
      emitNotificationEvent(NOTIFICATION_EVENTS.ORDER_CONFIRMED, {
        orderId: canonicalOrderId,
        customerId: order.customer,
        userId: order.customer,
        sellerId: order.seller,
      });
    }

    if (status === "packed") {
      emitNotificationEvent(NOTIFICATION_EVENTS.ORDER_PACKED, {
        orderId: canonicalOrderId,
        customerId: order.customer,
        userId: order.customer,
        sellerId: order.seller,
        deliveryId: order.deliveryBoy,
      });
      if (order.deliveryBoy) {
        emitNotificationEvent(NOTIFICATION_EVENTS.ORDER_READY, {
          orderId: canonicalOrderId,
          deliveryId: order.deliveryBoy,
          sellerId: order.seller,
        });
      }
    }

    if (status === "out_for_delivery") {
      emitNotificationEvent(NOTIFICATION_EVENTS.OUT_FOR_DELIVERY, {
        orderId: canonicalOrderId,
        customerId: order.customer,
        userId: order.customer,
        sellerId: order.seller,
        deliveryId: order.deliveryBoy,
      });
    }

    return handleResponse(
      res,
      200,
      "Order status updated",
      await maskOrderForViewer(typeof order.toObject === "function" ? order.toObject() : order, req.user),
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   SELLER MARKS PLATFORM-LOGISTICS ORDER PACKED (signal only, doesn't
   change workflowStatus — that transition still belongs to the rider)
================================ */
export const markOrderPackedBySeller = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: sellerId } = req.user;
    const updated = await sellerMarkPackedSignalAtomic(sellerId, orderId);
    return handleResponse(res, 200, "Order marked as packed", updated);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

/* ===============================
   SELLER MANUALLY RESENDS THE DELIVERY REQUEST TO NEARBY RIDERS
   (order is packed/confirmed but still has no rider assigned)
================================ */
export const resendDeliveryRequestBySeller = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: sellerId } = req.user;
    const updated = await sellerResendDeliverySearchAtomic(sellerId, orderId);
    return handleResponse(res, 200, "Delivery request resent to nearby riders", updated);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

/* ===============================
   BULK ACCEPT/REJECT (Seller only)
   Scoped to the pending -> confirmed/cancelled step deliberately — it's the
   one transition every order needs regardless of fulfillment method, so it's
   the highest-value "select many, act once" case. Reuses sellerUpdateStatusAtomic
   per order (same function the single-order endpoint above calls) so all the
   existing accept/reject business logic — timeouts, fulfillment resolution,
   admin-approval fallback for already-accepted orders, notifications, socket
   emits — is exercised identically instead of being re-implemented here.
================================ */
export const bulkUpdateOrderStatus = async (req, res) => {
  try {
    const { id: sellerId, role } = req.user;
    if (role !== "seller") {
      return handleResponse(res, 403, "Bulk status updates are available to sellers only");
    }

    const { orderIds, status, cancelReason } = req.body || {};
    if (!Array.isArray(orderIds) || orderIds.length === 0) {
      return handleResponse(res, 400, "Provide at least one order ID");
    }
    if (orderIds.length > 100) {
      return handleResponse(res, 400, "You can update at most 100 orders at once");
    }

    const targetStatus = String(status || "").toLowerCase();
    if (!["confirmed", "cancelled"].includes(targetStatus)) {
      return handleResponse(res, 400, "Bulk update only supports accepting or cancelling pending orders");
    }

    const results = [];
    for (const orderId of orderIds) {
      try {
        const updated = await sellerUpdateStatusAtomic(sellerId, orderId, targetStatus, { cancelReason });
        results.push({
          orderId,
          success: true,
          pendingApproval: Boolean(updated?.__pendingApproval),
        });
      } catch (e) {
        results.push({ orderId, success: false, message: e.message || "Failed to update" });
      }
    }

    const succeeded = results.filter((r) => r.success).length;
    return handleResponse(
      res,
      200,
      `${succeeded} of ${orderIds.length} order(s) updated`,
      { results, succeeded, failed: orderIds.length - succeeded },
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   APPROVE RETURN (Seller/Admin)
================================ */
export const approveReturnRequest = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: userId, role } = req.user;

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne(orderKey);

    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    const isOwnerSeller =
      role === "seller" && order.seller?.toString() === userId;
    const isAdmin = role === "admin";

    if (!isOwnerSeller && !isAdmin) {
      return handleResponse(
        res,
        403,
        "Access denied. You are not authorized to approve this return.",
      );
    }

    if (order.returnStatus !== "return_requested") {
      return handleResponse(
        res,
        400,
        "Only pending return requests can be approved.",
      );
    }

    if (!Array.isArray(order.returnItems) || order.returnItems.length === 0) {
      return handleResponse(res, 400, "No return items found for this order.");
    }

    const refundAmount = calculateReturnedProductAmount(
      order.returnItems,
      order.paymentBreakdown?.lineItems,
    );

    const settings = await Setting.findOne({});
    const returnCommission = Number(settings?.returnDeliveryCommission) || 30;

    order.returnItems = order.returnItems.map((item) => ({
      ...(item.toObject?.() ?? item),
      status: "approved",
    }));
    order.returnRefundAmount = refundAmount;
    order.returnDeliveryCommission = returnCommission;

    // Move to approved state (broadcast)
    order.returnStatus = "return_approved";
    order.returnDeliveryBoy = null;
    order.skippedBy = [];

    await order.save();

    emitReturnStatusUpdate(order);
    emitNotificationEvent(NOTIFICATION_EVENTS.RETURN_APPROVED, {
      orderId: order.orderId,
      customerId: order.customer,
      userId: order.customer,
      sellerId: order.seller,
      data: {
        refundAmount,
      },
    });

    // Broadcast to nearby delivery partners for return pickup
    let sellerInfo = null;
    try {
      sellerInfo = await Store.findById(order.seller)
        .select("shopName address phone")
        .lean();
    } catch {
      sellerInfo = null;
    }

    // Fetch customer info for enriched ride panel display
    let customerInfo = null;
    try {
      customerInfo = await User.findById(order.customer)
        .select("name phone")
        .lean();
    } catch {
      customerInfo = null;
    }

    // Format seller address as a plain string (address field can be an object)
    const sellerAddressStr = typeof sellerInfo?.address === "string"
      ? sellerInfo.address
      : [sellerInfo?.address?.address, sellerInfo?.address?.locality, sellerInfo?.address?.city]
          .filter(Boolean).join(", ") || "";

    const returnItemList = Array.isArray(order.returnItems) && order.returnItems.length > 0
      ? order.returnItems
      : (Array.isArray(order.items) ? order.items : []);

    const mappedItems = returnItemList.map((i) => ({
      name: i.name || i.productName || "",
      quantity: i.quantity || 1,
      variantName: i.variantName || "",
      price: i.price || 0,
      image: i.image || i.thumbnail || "",
    }));

    const payload = {
      orderId: order.orderId,
      type: "RETURN_PICKUP",
      isReturnPickup: true,
      items: mappedItems,
      preview: {
        pickup: order.address?.address || order.address?.completeAddress || "Customer Address",
        pickupTitle: order.address?.name || customerInfo?.name || "Customer",
        pickupAddress: order.address?.address || order.address?.completeAddress || "Customer Address",
        pickupPhone: order.address?.phone || customerInfo?.phone || "",
        drop: sellerInfo?.shopName || "Seller Store",
        dropTitle: sellerInfo?.shopName || "Seller Store",
        dropAddress: sellerAddressStr || sellerInfo?.shopName || "Seller Store",
        total: order.pricing?.total || 0,
        earnings: returnCommission,
        isReturnPickup: true,
        items: mappedItems,
        returnReason: order.returnReason || "",
      },
      // No deliverySearchExpiresAt — return pickups stay open until a rider accepts
    };

    const customerLocation = order.address?.location;
    emitReturnBroadcastForCustomer(customerLocation, payload);
    emitNotificationEvent(NOTIFICATION_EVENTS.RETURN_PICKUP_ASSIGNED, {
      orderId: order.orderId,
      sellerId: order.seller,
      customerId: order.customer,
      data: { commission: returnCommission },
    });

    return handleResponse(res, 200, "Return request approved", order);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   REJECT RETURN (Seller/Admin)
================================ */
export const rejectReturnRequest = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: userId, role } = req.user;
    const { reason } = req.body || {};

    if (!reason || typeof reason !== "string" || reason.trim().length === 0) {
      return handleResponse(res, 400, "Rejection reason is required.");
    }

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne(orderKey);

    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    const isOwnerSeller =
      role === "seller" && order.seller?.toString() === userId;
    const isAdmin = role === "admin";

    if (!isOwnerSeller && !isAdmin) {
      return handleResponse(
        res,
        403,
        "Access denied. You are not authorized to reject this return.",
      );
    }

    if (order.returnStatus !== "return_requested") {
      return handleResponse(
        res,
        400,
        "Only pending return requests can be rejected.",
      );
    }

    order.returnStatus = "return_rejected";
    order.returnRejectedReason = reason.trim();

    await order.save();

    emitReturnStatusUpdate(order);
    emitNotificationEvent(NOTIFICATION_EVENTS.RETURN_REJECTED, {
      orderId: order.orderId,
      customerId: order.customer,
      userId: order.customer,
      sellerId: order.seller,
      data: {
        reason: order.returnRejectedReason,
      },
    });

    return handleResponse(res, 200, "Return request rejected", order);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   QC CHECK (Admin)
================================ */
export const updateReturnQcStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { qcStatus, note } = req.body || {};
    const { id: userId, role } = req.user;

    if (role !== "admin") {
      return handleResponse(res, 403, "Access denied. Admins only.");
    }

    if (!["qc_passed", "qc_failed"].includes(qcStatus)) {
      return handleResponse(res, 400, "Invalid qcStatus value.");
    }

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne(orderKey);
    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    if (order.returnStatus !== "returned") {
      return handleResponse(
        res,
        400,
        "QC can only be completed after the item is returned.",
      );
    }

    order.returnStatus = qcStatus;
    order.returnQcStatus = qcStatus === "qc_passed" ? "passed" : "failed";
    order.returnQcAt = new Date();
    order.returnQcBy = userId;
    order.returnQcNote = note ? String(note).trim().slice(0, 500) : undefined;

    await order.save();
    emitReturnStatusUpdate(order);

    if (qcStatus === "qc_passed") {
      const updated = await completeReturnAndRefund(order);
      return handleResponse(res, 200, "QC passed and refund processed", updated);
    }

    // QC failed: allow seller payout release if on hold
    // Fraud guard — prevent double release
    if (order.sellerPayoutReleasedAt) {
      return handleResponse(res, 409, "Seller payout already released for this order.");
    }
    const autoRelease =
      String(process.env.AUTO_RELEASE_SELLER_PAYOUT || "true").toLowerCase() === "true";
    if (autoRelease) {
      const payout = await Payout.findOne({
        payoutType: "SELLER",
        relatedOrderIds: order._id,
        status: { $in: ["PENDING", "PROCESSING"] },
      }).select("_id").lean();
      if (payout?._id) {
        try {
          await processPayout(payout._id);
        } catch (error) {
          console.warn("[ReturnQC] Auto-release payout failed:", error.message);
        }
      }
    } else {
      await Order.updateOne(
        { _id: order._id },
        {
          $set: {
            "settlementStatus.sellerPayout": "PENDING",
            "financeFlags.sellerPayoutHeld": false,
          },
        },
      );
    }

    return handleResponse(res, 200, "QC failed recorded", order);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ASSIGN RETURN DELIVERY (Seller/Admin)
================================ */
export const assignReturnDelivery = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: userId, role } = req.user;
    const { deliveryBoyId } = req.body || {};

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne(orderKey);
    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    const isOwnerSeller = role === "seller" && order.seller?.toString() === userId;
    const isAdmin = role === "admin";

    if (!isOwnerSeller && !isAdmin) {
      return handleResponse(
        res,
        403,
        "Access denied. You are not authorized to assign return pickup.",
      );
    }

    if (order.returnStatus !== "return_requested" && order.returnStatus !== "return_approved" && order.returnStatus !== "return_pickup_assigned") {
      return handleResponse(
        res,
        400,
        "Return pickup can only be assigned for pending, approved, or already-broadcasting returns.",
      );
    }

    const riderId =
      typeof deliveryBoyId === "string" && deliveryBoyId.trim().length > 0
        ? deliveryBoyId.trim()
        : null;

    // If Admin/Seller manually specified a rider
    if (riderId) {
      const partner = await Delivery.findById(riderId);
      if (!partner) {
        return handleResponse(res, 404, "Delivery partner not found.");
      }
      order.returnDeliveryBoy = riderId;
    } else {
      // If undefined/empty object, we want nearby riders to pick it up via broadcast (available orders pool)
      // `orderQueryService` will serve orders where `returnStatus="return_pickup_assigned"` and `returnDeliveryBoy=null`
      order.returnDeliveryBoy = null;
      // Reset skippedBy so previously rejecting riders get the broadcast again on renotify
      order.skippedBy = [];
    }

    order.returnStatus = "return_pickup_assigned";

    await order.save();
    emitReturnStatusUpdate(order);

    // Fetch seller + customer info for enriched broadcast payloads
    let assignSellerInfo = null;
    let assignCustomerInfo = null;
    try {
      assignSellerInfo = await Store.findById(order.seller).select("shopName address phone").lean();
    } catch { /* ignore */ }
    try {
      assignCustomerInfo = await User.findById(order.customer).select("name phone").lean();
    } catch { /* ignore */ }

    const assignSellerAddrStr = typeof assignSellerInfo?.address === "string"
      ? assignSellerInfo.address
      : [assignSellerInfo?.address?.address, assignSellerInfo?.address?.locality, assignSellerInfo?.address?.city]
          .filter(Boolean).join(", ") || "";

    const assignReturnItemList = Array.isArray(order.returnItems) && order.returnItems.length > 0
      ? order.returnItems
      : (Array.isArray(order.items) ? order.items : []);

    const assignMappedItems = assignReturnItemList.map((i) => ({
      name: i.name || i.productName || "",
      quantity: i.quantity || 1,
      variantName: i.variantName || "",
      price: i.price || 0,
      image: i.image || i.thumbnail || "",
    }));

    const assignEarnings = order.returnDeliveryCommission || 30;
    const assignTotal = order.returnRefundAmount || order.pricing?.subtotal || order.pricing?.total || 0;
    const assignPickup = order.address?.address || order.address?.completeAddress || "Customer Address";
    const assignDrop = assignSellerInfo?.shopName || "Seller Store";

    if (riderId) {
      await emitNotificationEvent(NOTIFICATION_EVENTS.RETURN_PICKUP_ASSIGNED, {
        orderId: order.orderId,
        deliveryId: riderId,
        sellerId: order.seller,
        customerId: order.customer,
      });
      emitToDelivery(riderId, {
        event: "delivery:broadcast",
        payload: {
          orderId: order.orderId,
          type: "RETURN_PICKUP",
          isReturnPickup: true,
          items: assignMappedItems,
          preview: {
            pickup: assignPickup,
            pickupTitle: order.address?.name || assignCustomerInfo?.name || "Customer",
            pickupAddress: assignPickup,
            drop: assignDrop,
            dropTitle: assignDrop,
            dropAddress: assignSellerAddrStr || assignDrop,
            total: assignTotal,
            earnings: assignEarnings,
            isReturnPickup: true,
            items: assignMappedItems,
            returnReason: order.returnReason || "",
          },
          // No deliverySearchExpiresAt — return pickups stay open until accepted
          at: new Date().toISOString(),
        },
      });
    } else {
      const broadcastPayload = {
        orderId: order.orderId,
        type: "RETURN_PICKUP",
        isReturnPickup: true,
        items: assignMappedItems,
        preview: {
          pickup: assignPickup,
          pickupTitle: order.address?.name || assignCustomerInfo?.name || "Customer",
          pickupAddress: assignPickup,
          drop: assignDrop,
          dropTitle: assignDrop,
          dropAddress: assignSellerAddrStr || assignDrop,
          total: assignTotal,
          earnings: assignEarnings,
          isReturnPickup: true,
          items: assignMappedItems,
          returnReason: order.returnReason || "",
        },
        // No deliverySearchExpiresAt — return pickups stay open until a rider accepts
      };

      const customerLocation = order.address?.location;
      // Broadcast to riders within the SELLER's service radius —
      // the return item goes back to the seller, so riders near the
      // seller's store are the right ones to notify.
      // Wait until the eligible rider set has been resolved and the FCM event
      // has been handed to the notification pipeline before responding.  A
      // fire-and-forget call could be lost when the request/process ended.
      await emitReturnBroadcastForSeller(order.seller?.toString(), broadcastPayload);

      emitNotificationEvent(NOTIFICATION_EVENTS.RETURN_PICKUP_ASSIGNED, {
        orderId: order.orderId,
        sellerId: order.seller,
        customerId: order.customer,
      });
    }

    return handleResponse(
      res,
      200,
      "Return pickup assigned successfully",
      order,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ACCEPT RETURN PICKUP (Delivery)
================================ */
export const acceptReturnPickup = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: userId, role } = req.user;

    if (role !== "delivery" && role !== "admin") {
      return handleResponse(res, 403, "Access denied.");
    }

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    const order = await Order.findOne(orderKey);

    if (!order) return handleResponse(res, 404, "Order not found");

    if (order.returnDeliveryBoy && order.returnDeliveryBoy.toString() !== userId) {
      return handleResponse(
        res,
        403,
        "This return pickup is already assigned to another rider.",
      );
    }

    if (!order.returnDeliveryBoy) {
      order.returnDeliveryBoy = userId;
      order.returnStatus = "return_pickup_assigned";
      await order.save();
      emitReturnStatusUpdate(order);

      // Retract broadcast so other riders stop seeing this task
      try {
        await retractDeliveryBroadcastForOrder(order.orderId, userId);
      } catch (e) {
        console.warn("[acceptReturnPickup] retract broadcast failed:", e.message);
      }

      // Notify customer their return pickup is assigned
      emitNotificationEvent(NOTIFICATION_EVENTS.RETURN_PICKUP_ASSIGNED, {
        orderId: order.orderId,
        customerId: order.customer,
        userId: order.customer,
        deliveryId: userId,
        data: { message: "A delivery partner has accepted your return pickup!" },
      });
    }

    return handleResponse(res, 200, "Return pickup accepted", order);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   REJECT RETURN PICKUP (Delivery)
================================ */
export const rejectReturnPickup = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: userId, role } = req.user;

    if (role !== "delivery" && role !== "admin") {
      return handleResponse(res, 403, "Access denied.");
    }

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    const order = await Order.findOne(orderKey);

    if (!order) return handleResponse(res, 404, "Order not found");

    if (order.returnDeliveryBoy?.toString() !== userId) {
      // If it's a broadcast order, add to skippedBy
      if (!order.returnDeliveryBoy) {
        if (!order.skippedBy.includes(userId)) {
          order.skippedBy.push(userId);
          await order.save();
        }
        return handleResponse(res, 200, "Return pickup skipped");
      }
      return handleResponse(
        res,
        403,
        "You are not assigned to this return pickup.",
      );
    }

    if (order.returnStatus !== "return_pickup_assigned") {
      return handleResponse(res, 400, "Cannot reject in current status.");
    }

    order.returnDeliveryBoy = null;
    if (!order.skippedBy.includes(userId)) {
      order.skippedBy.push(userId);
    }
    order.returnStatus = "return_approved";
    await order.save();
    emitReturnStatusUpdate(order);

    // Notify seller
    emitNotificationEvent(NOTIFICATION_EVENTS.RETURN_REJECTED, {
      orderId: order.orderId,
      sellerId: order.seller,
      customerId: order.customer,
      data: { reason: "Delivery partner rejected the pickup request." },
    });

    return handleResponse(res, 200, "Pickup rejected successfully.");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const completeReturnAndRefund = async (order) => {
  if (!order) return null;
  if (order.returnStatus === "refund_completed") {
    return order;
  }
  if (order.returnStatus !== "qc_passed") {
    return order;
  }

  const grossRefundAmount =
    order.returnRefundAmount ||
    calculateReturnedProductAmount(
      order.returnItems,
      order.paymentBreakdown?.lineItems,
    );

  // Per-item: category restocking fee (deducted from the customer's refund
  // and kept by the seller), plus the seller's *actual*
  // original payout share for the returned units (from the frozen
  // paymentBreakdown snapshot, prorated by returned/original quantity) —
  // this is what gets reversed from the seller, not the customer-facing
  // refund figure, since those differ by the original per-line commission.
  //
  // NOTE: this used to be gated on `!order.returnRefundAmount`, but
  // approveReturnRequest() always sets that field to the raw gross amount
  // before this function ever runs — so the gate made this whole block dead
  // code in the normal flow (restocking fee was configured but never
  // actually applied). Now it always runs off `returnItems` directly.
  let restockFeeDeducted = 0;
  let sellerShareOfReturnedItems = 0;
  // Admin's platform commission on the returned units, prorated the same way
  // as sellerShareOfReturnedItems below. Previously nothing ever reversed
  // this, so admin's recognized earning (paymentBreakdown.platformTotalEarning
  // / adminProductCommissionTotal, and every dashboard aggregate built on
  // them) stayed permanently overstated by the commission on every returned
  // item.
  let adminCommissionClawback = 0;
  if (Array.isArray(order.returnItems) && order.returnItems.length > 0) {
    const productIds = order.returnItems.map((item) => item.product).filter(Boolean);
    if (productIds.length > 0) {
      const products = await Product.find({ _id: { $in: productIds } })
        .select("_id categoryId")
        .lean();
      const productCategoryById = new Map(
        products.map((p) => [String(p._id), String(p.categoryId || "")]),
      );
      const categoryIds = Array.from(new Set(productCategoryById.values())).filter(Boolean);
      let restockFeeByCategory = new Map();
      if (categoryIds.length > 0) {
        const Category = (await import("../models/category.js")).default;
        const categories = await Category.find({ _id: { $in: categoryIds } })
          .select("_id restockFeePercent")
          .lean();
        restockFeeByCategory = new Map(
          categories.map((c) => [String(c._id), Number(c.restockFeePercent || 0)]),
        );
      }

      // Seller payout exactly as frozen at checkout, rather than resolving
      // commission configuration again after the purchase.
      const lineItemByProductId = new Map(
        (order.paymentBreakdown?.lineItems || []).map((li) => [String(li.productId), li]),
      );

      for (const item of order.returnItems) {
        const pid = String(item.product || "");
        const itemTotal = (item.price || 0) * (item.quantity || 0);

        const catId = productCategoryById.get(pid);
        const feePercent = catId ? restockFeeByCategory.get(catId) || 0 : 0;
        const itemRestockFee = feePercent > 0
          ? Number(((itemTotal * feePercent) / 100).toFixed(2))
          : 0;
        restockFeeDeducted += itemRestockFee;

        const netMerchandise = Math.max(0, itemTotal - itemRestockFee);
        const lineItem = lineItemByProductId.get(pid);
        if (lineItem && Number(lineItem.quantity) > 0) {
          const proration = Math.min(1, (item.quantity || 0) / Number(lineItem.quantity));
          sellerShareOfReturnedItems += Number(((Number(lineItem.sellerPayout) || 0) * proration).toFixed(2));
          adminCommissionClawback += Number(((Number(lineItem.adminProductCommission) || 0) * proration).toFixed(2));
        } else {
          // Legacy order with no frozen line-item snapshot — fall back to
          // the net merchandise value (can't recover the original per-line
          // commission split, so this may over-claw slightly).
          sellerShareOfReturnedItems += netMerchandise;
        }
      }
    }
  }

  const merchandiseRefund = Math.max(0, Number((grossRefundAmount - restockFeeDeducted).toFixed(2)));
  // The return credit is merchandise-only. Item prices already represent the
  // product amount paid; never add tax or order-level charges a second time.
  const refundAmount = merchandiseRefund;
  const commission = order.returnDeliveryCommission || 0;
  const walletRefundTotal = refundAmount;
  const sellerClawback = Math.max(0, Number((sellerShareOfReturnedItems + commission).toFixed(2)));

  if (restockFeeDeducted > 0) {
    order.returnRestockFeeDeducted = restockFeeDeducted;
  }

  // Refund Initiated: a visible intermediate state before money actually
  // moves, so a slow/partial failure downstream isn't silently invisible.
  const Refund = (await import("../models/refund.js")).default;
  const refundRecord = await Refund.create({
    order: order._id,
    orderId: order.orderId,
    type: "return",
    sourceReference: `return:${order.orderId}`,
    payer: "shared",
    payerNote: "See seller and platform clawbacks for actual recipient impact",
    amount: refundAmount,
    mode: order.paymentMode === "COD" ? "wallet" : "wallet",
    status: "initiated",
  });
  order.returnStatus = "refund_initiated";
  await order.save();
  emitReturnStatusUpdate(order);
  emitNotificationEvent(NOTIFICATION_EVENTS.REFUND_INITIATED, {
    orderId: order.orderId,
    customerId: order.customer,
    userId: order.customer,
    sellerId: order.seller,
    data: { refundAmount },
  });

  // 1. Credit customer wallet (full refund, even for COD)
  if (order.customer && walletRefundTotal > 0) {
    const customer = await User.findById(order.customer);
    if (customer) {
      customer.walletBalance = (customer.walletBalance || 0) + Number(walletRefundTotal.toFixed(2));
      await customer.save();

      await Transaction.create({
        user: customer._id,
        userModel: "User",
        order: order._id,
        type: "Refund",
        amount: Number(walletRefundTotal.toFixed(2)),
        status: "Settled",
        reference: `REF-WALLET-${order.orderId}`,
        meta: {
          orderId: order._id,
          type: "return_wallet",
          grossRefundAmount,
          restockFeeDeducted,
          gstRefunded: 0,
        },
      });
    }
  }

  // 2. Seller adjustment (cancel/reduce payout if on hold, else debit available
  // balance) — uses `sellerClawback` (the seller's actual original payout share
  // for the returned units, plus the flat return-pickup fee), not the
  // customer-facing `refundAmount` — those differ by the original per-line
  // commission and restocking fee, neither of which the seller received.
  if (order.seller && sellerClawback > 0) {
    const isHeld =
      order.settlementStatus?.sellerPayout === "HOLD" ||
      order.financeFlags?.sellerPayoutHeld;

    // Tracks what was *actually* deducted, since it differs by branch below —
    // the ledger Transaction must record the real amount, not the theoretical
    // full clawback, or the two would silently disagree.
    let actualSellerDebit = 0;

    if (isHeld) {
      try {
        const { cancelPendingPayoutForOrder } = await import("../services/finance/payoutService.js");
        const adjusted = await cancelPendingPayoutForOrder(order._id, "SELLER", {
          remarks: `Payout adjusted due to return QC passed.`,
          // Only the returned items' share comes off the payout — a partial
          // return must not wipe out the payout for items that weren't returned.
          partialAmount: sellerShareOfReturnedItems,
        });

        if (adjusted) {
          // The return-pickup fee is only ever collected via wallet debit
          // once a payout has actually been released (else branch below) —
          // preserved as-is from the original behavior, not something this
          // pass changed. So while held, only the merchandise share moves.
          actualSellerDebit = sellerShareOfReturnedItems;
        }

        if (adjusted?.status === "CANCELLED") {
          // Fully cancelled (return covered the whole payout) — the seller
          // never received any of this money, so nothing more to recover.
          await Order.findByIdAndUpdate(order._id, {
            "settlementStatus.sellerPayout": "CANCELLED",
            "financeFlags.sellerPayoutHeld": false,
          });
        }
        // else: payout was only reduced (partial return) — settlementStatus
        // stays HOLD, correctly reflecting the remaining pending payout.
      } catch (error) {
        console.error(`[ReturnFinance] Payout cancellation failed for seller ${order.seller}`, error.message);
      }
    } else {
      // If payment was already released (Available balance), we must debit to recover funds.
      try {
        const { debitWallet } = await import("../services/finance/walletService.js");
        await debitWallet({
          ownerType: "SELLER",
          ownerId: order.seller,
          amount: sellerClawback,
          bucket: "available",
          allowNegative: true,
        });
        actualSellerDebit = sellerClawback;
      } catch (error) {
        console.warn(`[ReturnFinance] Wallet debit failed for seller ${order.seller}.`, error.message);
      }
    }

    if (actualSellerDebit > 0) {
      await Transaction.create({
        user: order.seller,
        userModel: "Seller",
        order: order._id,
        type: "Refund",
        amount: -actualSellerDebit,
        status: "Settled",
        reference: `REF-SELL-${order.orderId}`,
        meta: {
          orderId: order._id,
          sellerShareOfReturnedItems,
          returnDeliveryCommission: commission,
          returnDeliveryCommissionCharged: isHeld ? 0 : commission,
        },
      });
      // Persisted so the admin order-detail money breakdown can show exactly
      // how much was actually clawed back from the seller on this return —
      // previously computed here and then discarded, with no record left
      // once the return had processed.
      order.returnSellerClawback = actualSellerDebit;
    }
  }

  // 2b. Admin commission clawback — mirror the seller adjustment above, but
  // for the platform's own commission share. Also shrink the frozen
  // paymentBreakdown totals in place so every existing aggregate that sums
  // paymentBreakdown.platformTotalEarning/adminProductCommissionTotal (e.g.
  // getAdminFinanceSummary's totalAdminEarning) reflects the return with no
  // extra query needed.
  if (adminCommissionClawback > 0) {
    if (order.paymentBreakdown) {
      order.paymentBreakdown.adminProductCommissionTotal = Math.max(
        0,
        Number((Number(order.paymentBreakdown.adminProductCommissionTotal || 0) - adminCommissionClawback).toFixed(2)),
      );
      order.paymentBreakdown.platformTotalEarning = Math.max(
        0,
        Number((Number(order.paymentBreakdown.platformTotalEarning || 0) - adminCommissionClawback).toFixed(2)),
      );
      order.markModified("paymentBreakdown");
    }

    // Admin only ever actually held this commission in its wallet for
    // ONLINE orders (creditAdminEarning explicitly skips COD orders at
    // delivery time — COD admin earning is recognized separately, via
    // remittance, not at delivery), so only debit the real wallet here for
    // ONLINE orders whose payment was actually captured.
    if (order.paymentMode !== "COD" && order.financeFlags?.onlinePaymentCaptured) {
      try {
        await walletService.debitWallet({
          ownerType: OWNER_TYPE.ADMIN,
          ownerId: null,
          amount: adminCommissionClawback,
          bucket: "available",
        });

        // Admin-side money events elsewhere in this app (handleOnlineOrderFinance,
        // creditAdminEarning, reverseOrderFinanceOnCancellation) are all recorded
        // via LedgerEntry, not the legacy Transaction collection — there is no
        // established "Admin" Transaction convention (no actorId to attach it
        // to), so this mirrors that existing pattern instead of inventing one.
        // Persisted for the same reason as returnSellerClawback above — only
        // set when a real wallet debit actually happened (ONLINE + captured),
        // since for COD orders admin never held this commission to begin
        // with (creditAdminEarning's COD skip), so there's nothing to show
        // as "clawed back" there.
        order.returnAdminCommissionClawback = adminCommissionClawback;

        await createLedgerEntry({
          orderId: order._id,
          actorType: OWNER_TYPE.ADMIN,
          actorId: null,
          type: LEDGER_TRANSACTION_TYPE.REFUND,
          direction: LEDGER_DIRECTION.DEBIT,
          amount: adminCommissionClawback,
          description: "Admin commission reversed on return QC pass",
          reference: `REF-ADMIN-${order.orderId}`,
        });
      } catch (error) {
        console.error(`[ReturnFinance] Admin commission clawback failed for order ${order.orderId}`, error.message);
      }
    }
  }

  // 3. Delivery partner earning for return pickup
  // Guard: commission is already credited at pickupOTP time (verifyReturnPickupOtp)
  // Only credit here if it wasn't already paid to prevent double payment
  const commissionAlreadyPaid = order.financeFlags?.returnPickupCommissionPaid;
  if (order.returnDeliveryBoy && commission > 0 && !commissionAlreadyPaid) {
    try {
      await walletService.creditWallet({
        ownerType: "DELIVERY_PARTNER",
        ownerId: order.returnDeliveryBoy,
        amount: commission,
        bucket: "available"
      });
    } catch (error) {
      console.error(`[ReturnFinance] Failed to credit delivery boy ${order.returnDeliveryBoy}`, error.message);
    }

    await Transaction.create({
      user: order.returnDeliveryBoy,
      userModel: "Delivery",
      order: order._id,
      type: "Delivery Earning",
      amount: commission,
      status: "Settled",
      reference: `RET-DEL-${order.orderId}`,
    });
  }

  order.returnStatus = "refund_completed";
  refundRecord.recipientImpacts = {
    seller: Number(order.returnSellerClawback || 0),
    platform: Number(order.returnAdminCommissionClawback || 0),
    rider: 0,
    tax: 0,
  };
  refundRecord.payerNote = "Actual seller and platform clawbacks recorded for this return";
  if (order.payment) {
    order.payment.status = "refunded";
  }

  await order.save();
  refundRecord.status = "completed";
  refundRecord.completedAt = new Date();
  await refundRecord.save();
  emitReturnStatusUpdate(order);
  emitNotificationEvent(NOTIFICATION_EVENTS.REFUND_COMPLETED, {
    orderId: order.orderId,
    customerId: order.customer,
    userId: order.customer,
    sellerId: order.seller,
    deliveryId: order.returnDeliveryBoy,
    data: {
      refundAmount,
      returnDeliveryCommission: commission,
      isCOD: order.paymentMode === "COD"
    },
  });
  return order;
};

/* ===============================
   UPDATE RETURN STATUS (Delivery/Admin)
================================ */
export const updateReturnStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { returnStatus } = req.body || {};
    const { id: userId, role } = req.user;

    if (!returnStatus) {
      return handleResponse(res, 400, "returnStatus is required.");
    }

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne(orderKey);

    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    const isAssignedReturnDelivery =
      role === "delivery" && order.returnDeliveryBoy?.toString() === userId;
    const isAdmin = role === "admin";

    if (!isAssignedReturnDelivery && !isAdmin) {
      return handleResponse(
        res,
        403,
        "Access denied. You are not authorized to update this return.",
      );
    }

    const oldStatus = order.returnStatus;
    const allowedStatuses = [
      "return_pickup_assigned",
      "return_in_transit",
      "returned",
    ];

    if (!allowedStatuses.includes(returnStatus)) {
      return handleResponse(res, 400, "Invalid returnStatus value.");
    }

    // Only allow forward transitions
    const orderOf = (s) =>
      s === "return_pickup_assigned"
        ? 1
        : s === "return_in_transit"
          ? 2
          : s === "returned"
            ? 3
            : 0;

    if (orderOf(returnStatus) < orderOf(oldStatus)) {
      return handleResponse(res, 400, "Return status cannot move backwards.");
    }

    const now = new Date();

    if (returnStatus === "return_in_transit") {
      order.returnStatus = "return_in_transit";
      if (!order.returnPickedAt) {
        order.returnPickedAt = now;
      }
      await order.save();
      emitReturnStatusUpdate(order);
      return handleResponse(res, 200, "Return status updated", order);
    }

    if (returnStatus === "returned") {
      order.returnStatus = "returned";
      if (!order.returnDeliveredBackAt) {
        order.returnDeliveredBackAt = now;
      }
      await order.save();
      emitReturnStatusUpdate(order);

      try {
        const adminIds = (await Admin.find().select("_id").lean()).map((a) => a?._id).filter(Boolean);
        if (adminIds.length > 0) {
          emitNotificationEvent(NOTIFICATION_EVENTS.RETURN_QC_REQUESTED, {
            orderId: order.orderId,
            adminIds,
          });
        }
      } catch (notifErr) {
        console.warn("[updateReturnStatus] Admin QC notification failed:", notifErr.message);
      }

      return handleResponse(res, 200, "Return received", order);
    }

    order.returnStatus = returnStatus;
    await order.save();
    emitReturnStatusUpdate(order);

    return handleResponse(res, 200, "Return status updated", order);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET SELLER ORDERS
================================ */
export const getSellerOrders = async (req, res) => {
  try {
    const { id: userId, role } = req.user;
    const { startDate, endDate, status: statusParam } = req.query;
    // Any AdminRole-based staff (Accountant, Assistant, Operator L1-L4, ...)
    // carries scope:"admin" but role is their custom role name, not the
    // literal string "admin" — treat them as admin-scoped here too, or this
    // query collapses to `{ seller: <their own Admin _id> }` and returns zero
    // orders for every custom role.
    const isAdminScope = isAdminScopedUser(req.user);

    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 25,
      maxLimit: 100,
    });

    const { orders, total, summary } = await fetchSellerOrdersPage({
      role: isAdminScope ? "admin" : role,
      userId,
      user: req.user,
      statusParam,
      startDate,
      endDate,
      skip,
      limit,
      sellerId: req.query.sellerId,
      customerId: req.query.customerId,
    });


    const sanitizedOrders = await maskOrdersForViewer(
      isAdminScope ? orders : orders.map((o) => sanitizeCommissionFieldsForSeller(o)),
      req.user,
    );

    return handleResponse(
      res,
      200,
      isAdminScope ? "All orders fetched" : "Seller orders fetched",
      {
        items: sanitizedOrders,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
        summary,
      },
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET AVAILABLE ORDERS (Delivery Boy)
================================ */
export const getAvailableOrders = async (req, res) => {
  try {
    const { id: userId, role } = req.user;

    if (role !== "delivery" && role !== "admin") {
      return handleResponse(
        res,
        403,
        "Access denied. Only delivery partners can view available orders.",
      );
    }

    const { requiresLocation, orders } = await fetchAvailableOrdersForDelivery({
      userId,
      requestedLimit: req.query.limit,
      type: req.query.type || "delivery",
    });

    if (requiresLocation) {
      return handleResponse(
        res,
        200,
        "Update your location to see nearby orders",
        [],
      );
    }

    return handleResponse(
      res,
      200,
      orders.length > 0 ? "Available orders fetched" : "No orders found",
      orders,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ACCEPT ORDER (Delivery Boy)
================================ */
export const acceptOrder = async (req, res) => {
  try {
    const orderId = decodeURIComponent(String(req.params.orderId || "")).trim();
    const userId = req.user?.id ?? req.user?._id;
    const { role } = req.user;

    if (!userId) {
      return handleResponse(res, 401, "Invalid or incomplete token");
    }

    if (role !== "delivery" && role !== "admin") {
      return handleResponse(res, 403, "Access denied.");
    }

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne(orderKey);

    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    if (order.workflowVersion >= 2) {
      try {
        const idem = req.headers["idempotency-key"];
        const { order: updated, duplicate } = await deliveryAcceptAtomic(
          userId,
          order.orderId,
          idem,
        );
        return handleResponse(
          res,
          200,
          duplicate ? "Already accepted" : "Order accepted successfully",
          updated,
        );
      } catch (e) {
        return handleResponse(res, e.statusCode || 500, e.message);
      }
    }

    if (order.deliveryBoy) {
      return handleResponse(
        res,
        400,
        "Order already assigned to another delivery partner",
      );
    }

    order.deliveryBoy = userId;
    if (order.status === "pending") {
      order.status = "confirmed";
    }

    await order.save();
    emitNotificationEvent(NOTIFICATION_EVENTS.DELIVERY_ASSIGNED, {
      orderId: order.orderId,
      deliveryId: userId,
      customerId: order.customer,
      sellerId: order.seller,
    });

    return handleResponse(res, 200, "Order accepted successfully", order);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   SKIP ORDER (Delivery Boy)
================================ */
export const skipOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: userId, role } = req.user;

    if (role !== "delivery" && role !== "admin") {
      return handleResponse(res, 403, "Access denied.");
    }

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }

    const order = await Order.findOne(orderKey);

    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    // Add user to skippedBy array if not already there
    if (order.workflowVersion >= 2) {
      if (order.workflowStatus !== WORKFLOW_STATUS.DELIVERY_SEARCH) {
        return handleResponse(
          res,
          400,
          "Order cannot be skipped in current state",
        );
      }
    }

    if (!order.skippedBy.includes(userId)) {
      order.skippedBy.push(userId);
      await order.save();
    }

    return handleResponse(res, 200, "Order skipped successfully");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   UPLOAD RETURN PICKUP PROOF (Delivery)
================================ */
export const uploadReturnPickupProof = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { id: userId, role } = req.user;
    const { images, condition, conditionNote } = req.body || {};

    if (role !== "delivery" && role !== "admin") {
      return handleResponse(res, 403, "Access denied.");
    }

    const orderKey = orderMatchQueryFromRouteParam(orderId);
    if (!orderKey) return handleResponse(res, 404, "Order not found");

    const order = await Order.findOne(orderKey);
    if (!order) return handleResponse(res, 404, "Order not found");

    if (role === "delivery" && order.returnDeliveryBoy?.toString() !== userId) {
      return handleResponse(res, 403, "Not assigned to this return pickup.");
    }

    if (order.returnStatus !== "return_pickup_assigned") {
      return handleResponse(
        res,
        400,
        "Proof can only be uploaded when status is return_pickup_assigned.",
      );
    }

    if (!Array.isArray(images) || images.length === 0) {
      return handleResponse(res, 400, "At least one image URL is required.");
    }

    const validConditions = ["good", "damaged", "suspicious"];
    if (condition && !validConditions.includes(condition)) {
      return handleResponse(res, 400, "Condition must be: good, damaged, or suspicious.");
    }

    order.returnPickupImages = images.slice(0, 10);
    if (condition) order.returnPickupCondition = condition;
    if (conditionNote) order.returnPickupConditionNote = String(conditionNote).trim().slice(0, 500);
    await order.save();

    return handleResponse(res, 200, "Pickup proof uploaded", {
      returnPickupImages: order.returnPickupImages,
      returnPickupCondition: order.returnPickupCondition,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

// BRD OPR-17: open a time-boxed, logged PII reveal window for this operator
// on this one order. Route-level permission check (any operations.* tier)
// happens before this handler runs; this just resolves the window and
// returns its expiry so the frontend can run its own countdown.
export const revealOrderAddress = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { reason = "" } = req.body || {};
    const { expiresAt, durationSeconds } = await openRevealWindow({
      operatorId: req.user.id,
      orderIdOrCode: orderId,
      reason,
    });
    return handleResponse(res, 200, "Address revealed", { expiresAt, durationSeconds });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

// BRD OPR-18: end the reveal early (explicit re-mask action, rider booked,
// or the frontend tab/session closing) rather than waiting out the window.
export const maskOrderAddress = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { reason = "" } = req.body || {};
    const result = await closeRevealWindow({ operatorId: req.user.id, orderIdOrCode: orderId, reason });
    return handleResponse(res, 200, "Address masked", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};
