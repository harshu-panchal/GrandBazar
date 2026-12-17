import Order from "../models/order.js";
import Setting from "../models/setting.js";
import {
  FULFILLMENT_TYPE,
  WORKFLOW_STATUS,
} from "../constants/orderWorkflow.js";
import { combineDateAndWindowEnd } from "../utils/scheduleDateUtils.js";
import { requireCanonicalOrderId } from "../utils/orderLookup.js";
import { emitOrderStatusUpdate } from "./orderSocketEmitter.js";
import { emitNotificationEvent } from "../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";
import { enterException } from "./exceptionQueueService.js";
import { logOrderEvent } from "./orderTimelineService.js";

const fmtIst = (d) =>
  d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "not started";

export const MIN_LIMIT_HOURS = 0.25;
export const MAX_LIMIT_HOURS = 72;
const DEFAULT_LIMIT_HOURS = 3;
const HOUR_MS = 3600 * 1000;
const CLOSED = [WORKFLOW_STATUS.DELIVERED, WORKFLOW_STATUS.CANCELLED, WORKFLOW_STATUS.DISPUTED];

export async function getGlobalLimitHours() {
  const s = await Setting.findOne({}).select("delivery.windowHours").lean();
  const h = Number(s?.delivery?.windowHours);
  return h >= MIN_LIMIT_HOURS && h <= MAX_LIMIT_HOURS ? h : DEFAULT_LIMIT_HOURS;
}

// Scheduled/pre-order: the clock starts when the chosen slot ends.
// Instant: no start until the seller accepts (null).
export function resolveTimerStart(fulfillmentType, schedule) {
  if (
    fulfillmentType === FULFILLMENT_TYPE.INSTANT ||
    !schedule?.deliveryDate ||
    !schedule?.windowEnd
  ) {
    return null;
  }
  const end = combineDateAndWindowEnd(schedule.deliveryDate, schedule.windowEnd, schedule.timezone);
  return Number.isNaN(end.getTime()) ? null : end;
}

export function buildTimer({ limitHours, startAt }) {
  return {
    limitHours,
    startAt: startAt || null,
    deadlineAt: startAt ? new Date(startAt.getTime() + limitHours * HOUR_MS) : null,
    startSource: "auto",
  };
}

// Used at placement: full timer for scheduled/pre-order, limit-only for instant.
export async function initialTimerForOrder(fulfillmentType, schedule) {
  return buildTimer({
    limitHours: await getGlobalLimitHours(),
    startAt: resolveTimerStart(fulfillmentType, schedule),
  });
}

// $set fragment for the seller-accept of an INSTANT order. Skips when a
// manual start was already set, so an override made before accept survives.
export async function instantAcceptTimerSet(order, now) {
  if (order?.deliveryTimer?.startAt) return {};
  const limitHours = order?.deliveryTimer?.limitHours || (await getGlobalLimitHours());
  const t = buildTimer({ limitHours, startAt: now });
  return {
    "deliveryTimer.limitHours": t.limitHours,
    "deliveryTimer.startAt": t.startAt,
    "deliveryTimer.deadlineAt": t.deadlineAt,
  };
}

// $set fragment after a reschedule: new slot => new auto start (limit kept).
export async function rescheduleTimerSet(order, scheduleMeta) {
  const limitHours = order?.deliveryTimer?.limitHours || (await getGlobalLimitHours());
  const t = buildTimer({
    limitHours,
    startAt: resolveTimerStart(order.fulfillmentType, scheduleMeta),
  });
  return {
    "deliveryTimer.limitHours": t.limitHours,
    "deliveryTimer.startAt": t.startAt,
    "deliveryTimer.deadlineAt": t.deadlineAt,
    "deliveryTimer.startSource": "auto",
    "deliveryTimer.delayAlertedAt": null,
  };
}

function badRequest(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function validateTimerInput({ startAt, limitHours }) {
  const out = {};
  if (startAt !== undefined && startAt !== null && startAt !== "") {
    const d = new Date(startAt);
    if (Number.isNaN(d.getTime())) throw badRequest("Invalid start time");
    out.startAt = d;
  }
  if (limitHours !== undefined && limitHours !== null && limitHours !== "") {
    const h = Number(limitHours);
    if (!(h >= MIN_LIMIT_HOURS && h <= MAX_LIMIT_HOURS)) {
      throw badRequest(`Limit must be between ${MIN_LIMIT_HOURS} and ${MAX_LIMIT_HOURS} hours`);
    }
    out.limitHours = h;
  }
  if (!out.startAt && out.limitHours === undefined) {
    throw badRequest("Provide startAt and/or limitHours");
  }
  return out;
}

// Seller (own orders only) / admin manual override of one order's timer.
export async function overrideDeliveryTimer({
  orderId,
  actorId,
  actorModel, // "Seller" | "Admin"
  startAt,
  limitHours,
  reason = "",
}) {
  const input = validateTimerInput({ startAt, limitHours });
  const canonical = await requireCanonicalOrderId(orderId);
  const order = await Order.findOne({ orderId: canonical });
  if (!order) throw badRequest("Order not found", 404);
  if (actorModel === "Seller" && String(order.seller) !== String(actorId)) {
    throw badRequest("Order not found", 404);
  }
  if (CLOSED.includes(order.workflowStatus)) {
    throw badRequest("Delivery time cannot be changed for a closed order", 409);
  }

  const prev = order.deliveryTimer || {};
  const toLimit = input.limitHours ?? prev.limitHours ?? (await getGlobalLimitHours());
  const toStart = input.startAt ?? prev.startAt ?? null;
  if (!toStart) {
    throw badRequest("Start time is required — this order has no start yet");
  }
  const deadlineAt = new Date(toStart.getTime() + toLimit * HOUR_MS);

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, workflowStatus: { $nin: CLOSED } },
    {
      $set: {
        "deliveryTimer.limitHours": toLimit,
        "deliveryTimer.startAt": toStart,
        "deliveryTimer.deadlineAt": deadlineAt,
        "deliveryTimer.startSource": "manual",
        "deliveryTimer.delayAlertedAt": null,
      },
      $push: {
        "deliveryTimer.history": {
          at: new Date(),
          by: String(actorId),
          byModel: actorModel,
          fromStartAt: prev.startAt || null,
          toStartAt: toStart,
          fromLimitHours: prev.limitHours ?? null,
          toLimitHours: toLimit,
          reason: String(reason || "").trim().slice(0, 300),
        },
      },
    },
    { new: true },
  );
  if (!updated) throw badRequest("Order changed state, try again", 409);

  const reasonText = String(reason || "").trim();
  logOrderEvent(updated.orderId, {
    type: "delivery_time_changed",
    actorRole: actorModel === "Seller" ? "seller" : "admin",
    actorId,
    note:
      `Start ${fmtIst(prev.startAt)} → ${fmtIst(toStart)}; limit ${prev.limitHours ?? "—"} → ${toLimit} hr; ` +
      `deliver by ${fmtIst(deadlineAt)}` +
      (reasonText ? `. Reason: ${reasonText}` : ""),
    meta: { fromStartAt: prev.startAt || null, toStartAt: toStart, fromLimitHours: prev.limitHours ?? null, toLimitHours: toLimit },
  });
  emitOrderStatusUpdate(
    updated.orderId,
    { deliveryTimer: updated.deliveryTimer },
    updated.customer,
    updated.seller,
  );
  emitNotificationEvent(NOTIFICATION_EVENTS.DELIVERY_TIMER_CHANGED, {
    orderId: updated.orderId,
    customerId: updated.customer,
    userId: updated.customer,
    sellerId: updated.seller,
  });
  return updated;
}

// Periodic sweep: flag orders whose deadline passed. Alerts the seller and
// raises an operator exception (auto-closed by exceptionQueueService).
export async function sweepDelayedDeliveries() {
  const late = await Order.find({
    "deliveryTimer.deadlineAt": { $lte: new Date() },
    "deliveryTimer.delayAlertedAt": null,
    workflowStatus: { $nin: CLOSED },
    // Pickup orders are only "late" until the shop marks them ready.
    $or: [
      { fulfillmentMethod: { $ne: "customer_pickup" } },
      { workflowStatus: { $ne: WORKFLOW_STATUS.CUSTOMER_PICKUP_READY } },
    ],
  })
    .select("orderId shortOrderId customer seller fulfillmentMethod")
    .limit(200)
    .lean();

  for (const o of late) {
    const claimed = await Order.updateOne(
      { _id: o._id, "deliveryTimer.delayAlertedAt": null },
      { $set: { "deliveryTimer.delayAlertedAt": new Date() } },
    );
    if (!claimed.modifiedCount) continue;
    logOrderEvent(o.orderId, { type: "delivery_delayed", actorRole: "system", note: "Delivery deadline passed" });
    await enterException({
      orderId: o._id,
      orderCode: o.orderId,
      shortOrderId: o.shortOrderId || "",
      reason: "delivery_delayed",
    });
    emitNotificationEvent(NOTIFICATION_EVENTS.DELIVERY_DELAYED, {
      orderId: o.orderId,
      sellerId: o.seller,
      pickup: o.fulfillmentMethod === "customer_pickup",
    });
    emitOrderStatusUpdate(o.orderId, { deliveryDelayed: true }, o.customer, o.seller);
  }
  return { delayed: late.length };
}
