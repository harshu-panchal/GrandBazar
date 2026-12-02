import { isAdminScopedUser } from "../utils/helper.js";
import RevealWindow from "../models/revealWindow.js";
import Admin from "../models/admin.js";
import Order from "../models/order.js";
import { orderMatchQueryFromRouteParam } from "../utils/orderLookup.js";
import { createOperatorAuditLog } from "./operatorAuditLogService.js";

// Platform fallback when an operator has no per-operator revealWindowSeconds
// set (admin.js's field default, "admin sets it dynamically" — this is only
// the floor used until they do).
const REVEAL_WINDOW_DEFAULT_SECONDS = 120;

const OPERATIONS_PERMISSIONS = [
  "operations.monitor",
  "operations.intervene",
  "operations.manage_shops",
  "operations.payments",
];

const MASK = "••••• •••••";

// BRD-confirmed model: every operator tier (L1-L4) gets PII masked by
// default — not just L1 as before. L2+ no longer sees customer PII
// permanently; it's revealed only inside a logged, time-boxed RevealWindow
// (see openRevealWindow below). Other existing custom roles (Accountant,
// Assistant, ...) that never opted into the operations.* namespace are
// untouched, same as before.
function shouldMask(user) {
  if (!isAdminScopedUser(user)) return false;
  if (user.role === "admin" || user.role === "superadmin") return false;
  const allowed = user.allowedPermissions || [];
  return OPERATIONS_PERMISSIONS.some((key) => allowed.includes(key));
}

// Commission/platform-earning fields: BRD Guiding Principle #2 — "Commission
// and profit and loss are Admin-only. No operator level (L1 to L4) sees
// them" — stripped entirely for every masked (operations.*) viewer
// regardless of level (unlike sellers, who keep their own shop-level
// commission per sanitizeCommissionFieldsForSeller in orderController.js —
// operators get none of it, so this strips unconditionally rather than
// reusing that seller-specific carve-out).
const COMMISSION_PAYMENT_BREAKDOWN_FIELDS = [
  "adminProductCommissionTotal",
  "platformLogisticsMargin",
  "platformTotalEarning",
  "codRiderCommissionRetained",
];
const COMMISSION_LINE_ITEM_FIELDS = [
  "adminProductCommission",
  "appliedCommissionCategoryId",
  "appliedCommissionCategoryLevel",
  "appliedCommissionCategoryName",
  "appliedCommissionType",
  "appliedCommissionValue",
  "appliedCommissionFixedRule",
  "appliedCommissionSourceLevel",
  "appliedCommissionSourceId",
  "appliedCommissionSource",
  "commissionFallbackTrail",
  "bulkCommissionRateApplied",
];

function maskOne(order) {
  const masked = { ...order };
  if (masked.customer && typeof masked.customer === "object") {
    masked.customer = { ...masked.customer, name: MASK, phone: MASK, email: MASK };
  }
  if (masked.address && typeof masked.address === "object") {
    masked.address = { ...masked.address, address: "Area hidden", phone: MASK, name: MASK };
  }
  delete masked.returnAdminCommissionClawback;
  delete masked.returnDeliveryCommission;
  if (masked.paymentBreakdown && typeof masked.paymentBreakdown === "object") {
    masked.paymentBreakdown = { ...masked.paymentBreakdown };
    for (const field of COMMISSION_PAYMENT_BREAKDOWN_FIELDS) {
      delete masked.paymentBreakdown[field];
    }
    if (Array.isArray(masked.paymentBreakdown.lineItems)) {
      masked.paymentBreakdown.lineItems = masked.paymentBreakdown.lineItems.map((line) => {
        const sanitized = { ...line };
        for (const field of COMMISSION_LINE_ITEM_FIELDS) {
          delete sanitized[field];
        }
        return sanitized;
      });
    }
    if (masked.paymentBreakdown.snapshots) {
      masked.paymentBreakdown.snapshots = { ...masked.paymentBreakdown.snapshots };
      delete masked.paymentBreakdown.snapshots.categoryCommissionSettings;
    }
  }
  if (masked.pricingSnapshot) {
    masked.pricingSnapshot = { ...masked.pricingSnapshot };
    delete masked.pricingSnapshot.categoryCommissionSettings;
    delete masked.pricingSnapshot.cityCommission;
    delete masked.pricingSnapshot.appliedCommissionSources;
    delete masked.pricingSnapshot.rolloutVerification;
  }
  return masked;
}

// Orders this operator currently holds an active (unexpired, unrevoked)
// reveal window for — these skip masking for this one read.
async function activeRevealOrderIds(operatorId, orderIds) {
  if (!operatorId || !orderIds.length) return new Set();
  const windows = await RevealWindow.find({
    operatorId,
    orderId: { $in: orderIds },
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .select("orderId")
    .lean();
  return new Set(windows.map((w) => String(w.orderId)));
}

function applyOrderMediaVisibility(order, user) {
  if (!order) return order;
  const role = String(user?.role || "").toLowerCase();
  if (role !== "customer" && role !== "user") return order;

  const visible = { ...order };
  // Product handover proof is operational evidence shared only with the
  // seller, assigned rider, and admins. Customers still receive the status.
  delete visible.pickupProofImages;
  return visible;
}

export async function maskOrderForViewer(order, user) {
  const mediaSafeOrder = applyOrderMediaVisibility(order, user);
  if (!mediaSafeOrder || !shouldMask(user)) return mediaSafeOrder;
  const revealed = await activeRevealOrderIds(user.id, [mediaSafeOrder._id]);
  if (revealed.has(String(mediaSafeOrder._id))) return mediaSafeOrder;
  return maskOne(mediaSafeOrder);
}

// Opens a time-boxed reveal window for this operator on this order,
// returning the real address/phone for exactly that window (OPR-17). The
// caller (controller) is responsible for checking the operator actually
// holds an operations.* permission before calling this — this function
// itself only resolves duration and writes state.
export async function openRevealWindow({ operatorId, orderIdOrCode, reason = "" }) {
  const match = orderMatchQueryFromRouteParam(orderIdOrCode);
  if (!match) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }
  const order = await Order.findOne(match).select("_id address customer").lean();
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }

  const operator = await Admin.findById(operatorId).select("revealWindowSeconds role").lean();
  const durationSeconds = Number(operator?.revealWindowSeconds) > 0
    ? Number(operator.revealWindowSeconds)
    : REVEAL_WINDOW_DEFAULT_SECONDS;
  const expiresAt = new Date(Date.now() + durationSeconds * 1000);

  await RevealWindow.create({ operatorId, orderId: order._id, expiresAt });

  await createOperatorAuditLog({
    action: "address_revealed",
    actorId: operatorId,
    actorRole: operator?.role || "",
    orderId: order._id,
    oldValue: null,
    newValue: { expiresAt, durationSeconds },
    reason,
  });

  return { expiresAt, durationSeconds, order };
}

// Ends a reveal window early — explicit re-mask, rider booked, or session
// end (OPR-18). Idempotent: closing an already-closed/expired window is a
// no-op, not an error, so callers can call it defensively on cleanup paths.
export async function closeRevealWindow({ operatorId, orderIdOrCode, reason = "" }) {
  const match = orderMatchQueryFromRouteParam(orderIdOrCode);
  if (!match) return { closed: false };
  const order = await Order.findOne(match).select("_id").lean();
  if (!order) return { closed: false };

  const result = await RevealWindow.updateMany(
    { operatorId, orderId: order._id, revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { revokedAt: new Date() } },
  );
  if (result.modifiedCount > 0) {
    await createOperatorAuditLog({
      action: "address_masked_again",
      actorId: operatorId,
      orderId: order._id,
      oldValue: null,
      newValue: null,
      reason,
    });
  }
  return { closed: result.modifiedCount > 0 };
}

export async function maskOrdersForViewer(orders, user) {
  if (!Array.isArray(orders)) return orders;
  const mediaSafeOrders = orders.map((order) => applyOrderMediaVisibility(order, user));
  if (!shouldMask(user)) return mediaSafeOrders;
  const revealed = await activeRevealOrderIds(
    user.id,
    mediaSafeOrders.map((o) => o._id).filter(Boolean),
  );
  return mediaSafeOrders.map((order) => (revealed.has(String(order._id)) ? order : maskOne(order)));
}
