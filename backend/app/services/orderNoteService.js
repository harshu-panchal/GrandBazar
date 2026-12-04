import Order from "../models/order.js";
import { orderMatchQueryFromRouteParam } from "../utils/orderLookup.js";
import { createOperatorAuditLog } from "./operatorAuditLogService.js";

// Internal note (mock's "note" action) — no dedicated model: it's just an
// OperatorAuditLog entry with action "internal_note", so it shows up for
// free in the per-order Activity Log (OrderDetail.jsx) and the Console's
// own audit log, exactly like every other operator action.
export async function addOrderNote({ orderIdOrCode, operatorId, operatorRole, note }) {
  if (!note || !note.trim()) {
    const err = new Error("Note text is required");
    err.statusCode = 400;
    throw err;
  }
  const match = orderMatchQueryFromRouteParam(orderIdOrCode);
  const order = match ? await Order.findOne(match).select("_id").lean() : null;
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }
  return createOperatorAuditLog({
    action: "internal_note",
    actorId: operatorId,
    actorRole: operatorRole,
    orderId: order._id,
    reason: note.trim(),
  });
}
