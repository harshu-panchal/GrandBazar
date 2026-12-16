import Order from "../models/order.js";
import Complaint from "../models/complaint.js";
import ComplaintEvent from "../models/complaintEvent.js";
import OperatorAuditLog from "../models/operatorAuditLog.js";
import { requireCanonicalOrderId } from "../utils/orderLookup.js";

// The order's complete activity log — "every action, whoever did it,
// chronological" — merged from the four places an order's life already
// gets recorded, rather than a new collection duplicating them:
//
//  1. order.modificationTimeline — written going forward at every seller,
//     customer, admin/operator and delivery-rider transition (see the
//     logOrderEvent() call sites below). Already existed for price
//     adjustments, item additions, replacements, split delivery and
//     reassignment; this file adds the write points that were missing
//     (accept/reject, status advance, cancel, rider pickup/delivery…).
//  2. OperatorAuditLog — the existing unified operator/admin action log
//     (calls, rider assignment, notes, escalation, credit, address reveal).
//  3. ComplaintEvent — the complaint lifecycle's own append-only log, for
//     any complaint raised against this order.
//  4. BEST-EFFORT BACKFILL for orders placed before this feature existed:
//     a handful of timestamp fields already on the order (acceptedAt,
//     deliveredAt, refund/settlement dates…) are synthesized into entries,
//     but ONLY when no real modificationTimeline entry of that same type
//     already exists — so once this ships, the real write point always
//     wins and nothing double-logs.
//
// Deliberately NOT logged (BRD-style "human-meaningful events only"):
// background job retries, delivery-search attempts, OTP-sent pings.

const actorLabel = (role) => {
  const map = { customer: "Customer", seller: "Seller", admin: "Admin/Operator", system: "System", delivery: "Delivery partner" };
  return map[String(role || "").toLowerCase()] || (role ? String(role) : "—");
};

const readable = (type) => String(type || "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// Never throws — a logging failure must never break the real order action
// that triggered it. Call sites fire this without awaiting or wrapping it.
export function logOrderEvent(orderId, { type, actorRole = "system", actorId = "", note = "", meta = {} }) {
  if (!orderId || !type) return;
  try {
    Order.updateOne(
      { orderId },
      {
        $push: { modificationTimeline: { type, actorRole, actorId: String(actorId || ""), note, meta, createdAt: new Date() } },
        $inc: { modificationVersion: 1 },
      },
    )?.catch?.((err) => console.warn("[logOrderEvent] failed", orderId, type, err.message));
  } catch (err) {
    console.warn("[logOrderEvent] failed", orderId, type, err.message);
  }
}

export async function getOrderTimeline(orderIdParam) {
  const orderId = await requireCanonicalOrderId(orderIdParam);
  const order = await Order.findOne({ orderId })
    .select(
      "orderId createdAt customer seller modificationTimeline acceptedAt deliveredAt status cancelReason cancelledBy " +
        "refundIssuedAt sellerPayoutReleasedAt returnDropVerifiedAt complaintRef sellerSettlement.paidAt",
    )
    .populate("customer", "name")
    .populate("seller", "shopName")
    .lean();
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }

  const entries = [];
  const existingTypes = new Set((order.modificationTimeline || []).map((e) => e.type));

  entries.push({
    at: order.createdAt,
    actorRole: "customer",
    actor: actorLabel("customer"),
    action: "Order placed",
    note: order.customer?.name ? `By ${order.customer.name}` : "",
  });

  for (const e of order.modificationTimeline || []) {
    entries.push({ at: e.createdAt, actorRole: e.actorRole, actor: actorLabel(e.actorRole), action: readable(e.type), note: e.note || "" });
  }

  // Backfill — only fires when the real write point above never ran for
  // this order (i.e. it predates this feature).
  const backfill = [
    { type: "seller_accepted", at: order.acceptedAt, actorRole: "seller", action: "Seller accepted the order" },
    { type: "delivered", at: order.deliveredAt, actorRole: "delivery", action: "Order delivered" },
    { type: "refund_issued", at: order.refundIssuedAt, actorRole: "admin", action: "Refund issued to customer" },
    { type: "seller_payout_released", at: order.sellerPayoutReleasedAt, actorRole: "admin", action: "Seller payout released" },
    { type: "return_drop_verified", at: order.returnDropVerifiedAt, actorRole: "admin", action: "Return drop verified" },
    { type: "seller_settlement_paid", at: order.sellerSettlement?.paidAt, actorRole: "admin", action: "Seller settlement paid" },
  ];
  for (const b of backfill) {
    if (b.at && !existingTypes.has(b.type)) entries.push({ at: b.at, actorRole: b.actorRole, actor: actorLabel(b.actorRole), action: b.action, note: "(reconstructed — logged before this feature existed)" });
  }
  // Cancellation has several real actors (customer / admin / system timeout);
  // the field alone can't tell them apart, so this backfill entry is always
  // generic, and is skipped once ANY real cancel-type entry exists.
  const cancelTypes = ["customer_cancelled", "cancellation_approved", "cancellation_rejected", "auto_cancelled", "order_cancelled"];
  if (order.status === "cancelled" && !cancelTypes.some((t) => existingTypes.has(t))) {
    entries.push({
      at: order.updatedAt || order.createdAt,
      actorRole: order.cancelledBy || "system",
      actor: actorLabel(order.cancelledBy || "system"),
      action: "Order cancelled",
      note: [order.cancelReason].filter(Boolean).join(" ") || "(reconstructed — logged before this feature existed)",
    });
  }

  // Complaint lifecycle, if one was raised against this order.
  const complaints = await Complaint.find({ order: order._id }).select("_id").lean();
  if (complaints.length) {
    const events = await ComplaintEvent.find({ complaint: { $in: complaints.map((c) => c._id) } })
      .sort({ createdAt: 1 })
      .lean();
    for (const e of events) {
      entries.push({ at: e.createdAt, actorRole: e.actorRole, actor: actorLabel(e.actorRole), action: `Complaint: ${readable(e.action)}`, note: e.note || "" });
    }
  }

  // Operator/admin actions on this order (calls, rider assignment, notes,
  // escalation, credit, address reveal, time correction, reassignment…).
  const auditLogs = await OperatorAuditLog.find({ orderId: order._id })
    .populate("actorId", "name")
    .sort({ createdAt: 1 })
    .lean();
  for (const log of auditLogs) {
    entries.push({ type: log.action, at: log.createdAt, actorRole: "admin", actor: log.actorId?.name || "Admin/Operator", action: readable(log.action), note: log.reason || "" });
  }

  entries.sort((a, b) => new Date(a.at) - new Date(b.at));
  return { items: entries };
}
