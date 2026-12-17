import ExceptionQueue from "../models/exceptionQueue.js";
import Order from "../models/order.js";
import OrderOtp from "../models/orderOtp.js";
import { WORKFLOW_STATUS } from "../constants/orderWorkflow.js";
import { createOperatorAuditLog } from "./operatorAuditLogService.js";
import { orderMatchQueryFromRouteParam } from "../utils/orderLookup.js";

// Upsert the one open entry for this order+reason — safe to call every
// time the stall condition is observed (e.g. every reminder tick); it's a
// no-op once the entry already exists and is still open.
export async function enterException({ orderId, orderCode = "", shortOrderId = "", reason, raisedBy = null, raisedByName = "", note = "" }) {
  await ExceptionQueue.updateOne(
    { orderId, reason, resolvedAt: null },
    { $setOnInsert: { orderId, orderCode, shortOrderId, reason, enteredExceptionAt: new Date(), raisedBy, raisedByName, note } },
    { upsert: true },
  );
}

// "Escalate" (mock's generic flag-to-a-manager action) — reuses the same
// open/acknowledge/resolve queue as the automated stall reasons, so it
// shows up in the Console's existing "Action Required" panel with no new
// UI surface. One open escalation per order at a time (same unique index
// as the automated reasons); raising again while one is open is a no-op.
export async function escalateOrder({ orderIdOrCode, operatorId, operatorName, note }) {
  if (!note || !note.trim()) {
    const err = new Error("A note is required to escalate an order");
    err.statusCode = 400;
    throw err;
  }
  const match = orderMatchQueryFromRouteParam(orderIdOrCode);
  const order = match ? await Order.findOne(match).select("orderId shortOrderId").lean() : null;
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }
  const alreadyOpen = await ExceptionQueue.exists({ orderId: order._id, reason: "operator_escalation", resolvedAt: null });
  if (alreadyOpen) {
    const err = new Error("This order already has an open escalation — see Action Required");
    err.statusCode = 409;
    throw err;
  }
  try {
    await enterException({
      orderId: order._id,
      orderCode: order.orderId,
      shortOrderId: order.shortOrderId || "",
      reason: "operator_escalation",
      raisedBy: operatorId,
      raisedByName: operatorName || "",
      note: note.trim(),
    });
  } catch (error) {
    if (error.code === 11000) {
      const err = new Error("This order already has an open escalation — see Action Required");
      err.statusCode = 409;
      throw err;
    }
    throw error;
  }
  await createOperatorAuditLog({
    action: "order_escalated",
    actorId: operatorId,
    orderId: order._id,
    reason: note.trim(),
  });
}

// Claim, not a lock: anyone with access can still resolve an unclaimed or
// someone-else's-claimed entry — this is purely "who's on it" visibility.
export async function acknowledgeException({ id, operatorId }) {
  const entry = await ExceptionQueue.findOne({ _id: id, resolvedAt: null });
  if (!entry) {
    const err = new Error("Exception not found or already resolved");
    err.statusCode = 404;
    throw err;
  }
  if (!entry.acknowledgedBy) {
    entry.acknowledgedBy = operatorId;
    entry.acknowledgedAt = new Date();
    await entry.save();
  }
  return entry;
}

async function closeEntry(entry, { resolvedBy = null, resolutionNote = "" } = {}) {
  entry.resolvedAt = new Date();
  entry.resolvedBy = resolvedBy;
  entry.resolutionNote = resolutionNote;
  await entry.save();

  // KRA, redefined per the confirmed decision: time to RESOLVE the
  // exception, not time to place a call. An audit-log entry only makes
  // sense for a manual resolution (it records WHO acted); a system
  // auto-resolve has no actor — its record is the ExceptionQueue row
  // itself (enteredExceptionAt/resolvedAt/resolutionNote), which Phase 9's
  // analytics reads directly.
  if (resolvedBy) {
    await createOperatorAuditLog({
      action: "exception_resolved",
      actorId: resolvedBy,
      orderId: entry.orderId,
      oldValue: { enteredExceptionAt: entry.enteredExceptionAt },
      newValue: {
        resolvedAt: entry.resolvedAt,
        resolutionSeconds: Math.round((entry.resolvedAt - entry.enteredExceptionAt) / 1000),
        reason: entry.reason,
      },
      reason: resolutionNote,
    });
  }
}

export async function resolveExceptionManually({ id, operatorId, note = "" }) {
  const entry = await ExceptionQueue.findOne({ _id: id, resolvedAt: null });
  if (!entry) {
    const err = new Error("Exception not found or already resolved");
    err.statusCode = 404;
    throw err;
  }
  await closeEntry(entry, { resolvedBy: operatorId, resolutionNote: note });
  return entry;
}

export async function listOpenExceptions() {
  return ExceptionQueue.find({ resolvedAt: null })
    .sort({ enteredExceptionAt: 1 })
    .populate("acknowledgedBy", "name")
    .lean();
}

// Auto-close entries whose underlying condition has cleared since they were
// raised — the seller accepted, the OTP eventually verified, or the order
// left that state some other way (cancelled, reassigned, etc.). Run
// periodically (exceptionQueueJob.js); cheap, bounded by how few exceptions
// are open at once.
export async function sweepResolvedExceptions() {
  const open = await ExceptionQueue.find({ resolvedAt: null }).lean();
  let resolved = 0;
  for (const row of open) {
    const order = await Order.findById(row.orderId).select("workflowStatus orderId fulfillmentMethod deliveryTimer.deadlineAt").lean();
    if (!order) {
      await closeEntry(await ExceptionQueue.findById(row._id), { resolutionNote: "Order no longer exists" });
      resolved += 1;
      continue;
    }

    if (row.reason === "seller_timeout" && order.workflowStatus !== WORKFLOW_STATUS.SELLER_PENDING) {
      await closeEntry(await ExceptionQueue.findById(row._id), {
        resolutionNote: `Auto-resolved: order moved to ${order.workflowStatus}`,
      });
      resolved += 1;
      continue;
    }

    if (row.reason === "delivery_delayed") {
      const closed =
        [WORKFLOW_STATUS.DELIVERED, WORKFLOW_STATUS.CANCELLED, WORKFLOW_STATUS.DISPUTED].includes(order.workflowStatus) ||
        (order.fulfillmentMethod === "customer_pickup" && order.workflowStatus === WORKFLOW_STATUS.CUSTOMER_PICKUP_READY);
      const extended = order.deliveryTimer?.deadlineAt && order.deliveryTimer.deadlineAt > new Date();
      if (closed || extended) {
        await closeEntry(await ExceptionQueue.findById(row._id), {
          resolutionNote: closed ? `Auto-resolved: order moved to ${order.workflowStatus}` : "Auto-resolved: delivery time was extended",
        });
        resolved += 1;
      }
      continue;
    }

    if (row.reason === "otp_handoff_failed") {
      if (order.workflowStatus !== WORKFLOW_STATUS.OUT_FOR_DELIVERY) {
        await closeEntry(await ExceptionQueue.findById(row._id), {
          resolutionNote: `Auto-resolved: order moved to ${order.workflowStatus}`,
        });
        resolved += 1;
        continue;
      }
      const usableOtpExists = await OrderOtp.exists({
        orderId: order.orderId,
        consumedAt: null,
        $expr: { $lt: ["$attempts", "$maxAttempts"] },
      });
      if (usableOtpExists) {
        await closeEntry(await ExceptionQueue.findById(row._id), {
          resolutionNote: "Auto-resolved: a fresh OTP is available",
        });
        resolved += 1;
      }
    }
  }
  return { checked: open.length, resolved };
}
