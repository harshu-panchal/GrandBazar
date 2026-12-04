import Order from "../models/order.js";
import { orderMatchQueryFromRouteParam } from "../utils/orderLookup.js";
import { createOperatorAuditLog } from "./operatorAuditLogService.js";

// Mock's "Correct pickup / delivery time" — the two timestamps an operator
// might need to fix (wrong rider-side clock, a late status update, etc.).
// Everything else (assignedAt, deliveredAt-driven settlement, …) is still
// system-managed; only these two are exposed for manual correction.
const CORRECTABLE_FIELDS = {
  pickup: "handedOverToLogisticsAt",
  delivery: "deliveredAt",
};

export async function correctOrderTime({ orderIdOrCode, operatorId, operatorRole, field, time, reason }) {
  const dbField = CORRECTABLE_FIELDS[field];
  if (!dbField) {
    const err = new Error("field must be 'pickup' or 'delivery'");
    err.statusCode = 400;
    throw err;
  }
  const parsed = new Date(time);
  if (Number.isNaN(parsed.getTime())) {
    const err = new Error("A valid time is required");
    err.statusCode = 400;
    throw err;
  }
  if (!reason || !reason.trim()) {
    const err = new Error("A reason is required to correct a time");
    err.statusCode = 400;
    throw err;
  }
  const match = orderMatchQueryFromRouteParam(orderIdOrCode);
  const order = match ? await Order.findOne(match).select(`_id ${dbField}`).lean() : null;
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }
  const oldValue = order[dbField] || null;
  await Order.updateOne({ _id: order._id }, { $set: { [dbField]: parsed } });

  await createOperatorAuditLog({
    action: "time_corrected",
    actorId: operatorId,
    actorRole: operatorRole,
    orderId: order._id,
    oldValue: { [dbField]: oldValue },
    newValue: { [dbField]: parsed },
    reason: reason.trim(),
  });

  return { field, time: parsed };
}
