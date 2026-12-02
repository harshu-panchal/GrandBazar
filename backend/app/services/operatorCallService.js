import Order from "../models/order.js";
import OperatorCallLog from "../models/operatorCallLog.js";
import { orderMatchQueryFromRouteParam } from "../utils/orderLookup.js";
import { createOperatorAuditLog } from "./operatorAuditLogService.js";

async function resolveOrderOrThrow(orderIdOrCode, select) {
  const match = orderMatchQueryFromRouteParam(orderIdOrCode);
  const order = match
    ? await Order.findOne(match)
        .select(select)
        .populate("customer", "name phone")
        .populate("seller", "phone name shopName")
        .lean()
    : null;
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }
  return order;
}

// Click-to-call: numbers stay masked everywhere else (OPR-12) — this is the
// one place the real number is handed to the operator, for exactly this
// action, and it's logged the same way address-reveal is (orderMaskingService
// .openRevealWindow) rather than ever appearing in a list/export response.
export async function initiateOperatorCall({ operatorId, operatorRole, orderIdOrCode, party }) {
  if (party !== "seller" && party !== "customer") {
    const err = new Error("party must be 'seller' or 'customer'");
    err.statusCode = 400;
    throw err;
  }
  const order = await resolveOrderOrThrow(orderIdOrCode, "_id customer seller");
  const phone = party === "seller" ? order.seller?.phone : order.customer?.phone;
  if (!phone) {
    const err = new Error(`No phone number on file for the ${party}`);
    err.statusCode = 404;
    throw err;
  }

  await createOperatorAuditLog({
    action: "call_initiated",
    actorId: operatorId,
    actorRole: operatorRole,
    orderId: order._id,
    oldValue: null,
    newValue: { party },
    reason: "",
  });

  return { phone, party, orderId: order._id };
}

// Logs the outcome after the call (OPR-13/44/45).
export async function logOperatorCall({
  operatorId,
  operatorRole,
  orderIdOrCode,
  party,
  outcome,
  callType = "confirmation",
  productAvailability = null,
  deliveryMode = null,
  orderConfirmed = null,
  addressVerified = null,
  durationSeconds = 0,
  note = "",
}) {
  if (party !== "seller" && party !== "customer") {
    const err = new Error("party must be 'seller' or 'customer'");
    err.statusCode = 400;
    throw err;
  }
  if (outcome !== "connected" && outcome !== "no_answer") {
    const err = new Error("outcome must be 'connected' or 'no_answer'");
    err.statusCode = 400;
    throw err;
  }
  if (callType !== "confirmation" && callType !== "completion") {
    const err = new Error("callType must be 'confirmation' or 'completion'");
    err.statusCode = 400;
    throw err;
  }
  const order = await resolveOrderOrThrow(orderIdOrCode, "_id");

  const log = await OperatorCallLog.create({
    order: order._id,
    operator: operatorId,
    operatorRole,
    party,
    outcome,
    callType,
    productAvailability: party === "seller" ? productAvailability : null,
    deliveryMode: party === "seller" ? deliveryMode : null,
    orderConfirmed: party === "customer" ? orderConfirmed : null,
    addressVerified: party === "customer" ? addressVerified : null,
    durationSeconds: Number(durationSeconds) || 0,
    note,
  });

  await createOperatorAuditLog({
    action: "call_logged",
    actorId: operatorId,
    actorRole: operatorRole,
    orderId: order._id,
    oldValue: null,
    newValue: { party, outcome, productAvailability, deliveryMode, orderConfirmed, addressVerified },
    reason: note,
  });

  return log;
}

// OPR-51/64: a logged, connected completion call is required before an
// order can be marked Delivered — checked by updateOrderStatus.
export async function hasLoggedCompletionCall(orderObjectId) {
  const log = await OperatorCallLog.findOne({
    order: orderObjectId,
    party: "customer",
    callType: "completion",
    outcome: "connected",
  })
    .select("_id")
    .lean();
  return Boolean(log);
}

export async function listCallsForOrder(orderIdOrCode) {
  const order = await resolveOrderOrThrow(orderIdOrCode, "_id");
  return OperatorCallLog.find({ order: order._id })
    .populate("operator", "name email role")
    .sort({ createdAt: -1 })
    .lean();
}

// Admin-only reporting (OPR-14): "how many times each operator reached out,
// filter by operator/date/seller/customer/order, export".
export async function listCallsForAdmin({ operatorId, orderId, dateFrom, dateTo, page = 1, limit = 50 } = {}) {
  const match = {};
  if (operatorId) match.operator = operatorId;
  if (orderId) {
    const order = await resolveOrderOrThrow(orderId, "_id");
    match.order = order._id;
  }
  if (dateFrom || dateTo) {
    match.createdAt = {};
    if (dateFrom) match.createdAt.$gte = new Date(dateFrom);
    if (dateTo) match.createdAt.$lte = new Date(dateTo);
  }

  const pageSize = Math.max(Number(limit) || 50, 1);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * pageSize;

  const [items, total] = await Promise.all([
    OperatorCallLog.find(match)
      .populate("operator", "name email role")
      .populate("order", "shortOrderId orderId")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    OperatorCallLog.countDocuments(match),
  ]);

  return { items, total, page: Math.max(Number(page) || 1, 1), totalPages: Math.max(Math.ceil(total / pageSize), 1) };
}
