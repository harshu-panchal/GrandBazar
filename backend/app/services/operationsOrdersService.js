import Order from "../models/order.js";
import Store from "../models/store.js";
import ExceptionQueue from "../models/exceptionQueue.js";
import { WORKFLOW_STATUS } from "../constants/orderWorkflow.js";

// Dashboard table behind the Operations Console's dense order view (BRD
// OPR-04/80/84) — tabs mapped onto the REAL automated workflow's states,
// not the BRD's manual-call model: there's no separate "seller confirmed /
// customer confirmed" step to distinguish a "New" tab from "Seller
// pending", so those two collapse into one here. "Delayed" reuses Phase
// 3's ExceptionQueue rather than a fabricated age-based heuristic.
const FULFILLMENT_STATUSES = [
  WORKFLOW_STATUS.SELLER_ACCEPTED,
  WORKFLOW_STATUS.SCHEDULED_HOLD,
  WORKFLOW_STATUS.AWAITING_EXTRA_PAYMENT,
  WORKFLOW_STATUS.DELIVERY_SEARCH,
  WORKFLOW_STATUS.EXTERNAL_LOGISTICS_PENDING,
  WORKFLOW_STATUS.DELIVERY_ASSIGNED,
  WORKFLOW_STATUS.PICKUP_READY,
  WORKFLOW_STATUS.HANDED_OVER_TO_LOGISTICS,
  WORKFLOW_STATUS.CUSTOMER_PICKUP_READY,
];

const NOT_ACKNOWLEDGED_QUERY = {
  acknowledgedBy: null,
  workflowStatus: { $nin: [WORKFLOW_STATUS.CANCELLED, WORKFLOW_STATUS.DELIVERED] },
};

const TAB_QUERY = {
  all: {},
  seller_pending: { workflowStatus: WORKFLOW_STATUS.SELLER_PENDING },
  in_fulfillment: { workflowStatus: { $in: FULFILLMENT_STATUSES } },
  out_for_delivery: { workflowStatus: WORKFLOW_STATUS.OUT_FOR_DELIVERY },
  cancelled: { workflowStatus: WORKFLOW_STATUS.CANCELLED },
  completed: { workflowStatus: WORKFLOW_STATUS.DELIVERED },
  not_acknowledged: NOT_ACKNOWLEDGED_QUERY,
  // "delayed" is resolved separately below (depends on live exception ids,
  // not a static Mongo condition) and merged in afterward.
};

async function openExceptionOrderIds() {
  const open = await ExceptionQueue.find({ resolvedAt: null }).select("orderId reason enteredExceptionAt").lean();
  const map = new Map();
  for (const row of open) map.set(String(row.orderId), row);
  return map;
}

export async function listOperationsOrders({ tab = "all", cityScope = [], page = 1, limit = 25 } = {}) {
  const delayedMap = await openExceptionOrderIds();
  const delayedIds = [...delayedMap.keys()];

  const baseQuery = {};
  if (Array.isArray(cityScope) && cityScope.length > 0) {
    baseQuery["address.city"] = { $in: cityScope };
  }

  const tabQuery =
    tab === "delayed"
      ? { _id: { $in: delayedIds } }
      : TAB_QUERY[tab] || TAB_QUERY.all;

  const query = { ...baseQuery, ...tabQuery };

  const countPipelineStage = (extra) => [{ $match: { ...baseQuery, ...extra } }, { $count: "n" }];
  const [
    allCount, sellerPendingCount, inFulfillmentCount, outForDeliveryCount,
    cancelledCount, completedCount, notAcknowledgedCount, activeShopsCount,
    totalRows, items,
  ] = await Promise.all([
    Order.aggregate(countPipelineStage(TAB_QUERY.all)),
    Order.aggregate(countPipelineStage(TAB_QUERY.seller_pending)),
    Order.aggregate(countPipelineStage(TAB_QUERY.in_fulfillment)),
    Order.aggregate(countPipelineStage(TAB_QUERY.out_for_delivery)),
    Order.aggregate(countPipelineStage(TAB_QUERY.cancelled)),
    Order.aggregate(countPipelineStage(TAB_QUERY.completed)),
    Order.aggregate(countPipelineStage(NOT_ACKNOWLEDGED_QUERY)),
    Store.aggregate([{ $match: { isActive: true, isVerified: true } }, { $count: "n" }]),
    Order.aggregate([{ $match: query }, { $count: "n" }]),
    Order.aggregate([
      { $match: query },
      { $sort: { createdAt: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      {
        $lookup: { from: "users", localField: "customer", foreignField: "_id", as: "customer" },
      },
      { $lookup: { from: "stores", localField: "seller", foreignField: "_id", as: "seller" } },
      {
        $project: {
          orderId: 1,
          shortOrderId: 1,
          workflowStatus: 1,
          status: 1,
          deliveryBoy: 1,
          createdAt: 1,
          acknowledgedBy: 1,
          grandTotal: { $ifNull: ["$paymentBreakdown.grandTotal", "$pricing.total"] },
          customerName: { $arrayElemAt: ["$customer.name", 0] },
          sellerName: { $ifNull: [{ $arrayElemAt: ["$seller.shopName", 0] }, { $arrayElemAt: ["$seller.name", 0] }] },
        },
      },
    ]),
  ]);

  const count = (rows) => rows?.[0]?.n || 0;

  const rows = items.map((o) => {
    const delay = delayedMap.get(String(o._id));
    return {
      _id: o._id,
      orderId: o.orderId,
      shortOrderId: o.shortOrderId || "",
      customerName: o.customerName || "Guest",
      sellerName: o.sellerName || "Unknown",
      value: Number(o.grandTotal || 0),
      workflowStatus: o.workflowStatus,
      status: o.status,
      hasRider: Boolean(o.deliveryBoy),
      acknowledgedBy: o.acknowledgedBy || null,
      ageMinutes: Math.max(0, Math.round((Date.now() - new Date(o.createdAt).getTime()) / 60000)),
      delayed: Boolean(delay),
      delayReason: delay?.reason || null,
    };
  });

  return {
    items: rows,
    total: count(totalRows),
    page,
    limit,
    totalPages: Math.max(Math.ceil(count(totalRows) / limit), 1),
    counts: {
      all: count(allCount),
      seller_pending: count(sellerPendingCount),
      in_fulfillment: count(inFulfillmentCount),
      out_for_delivery: count(outForDeliveryCount),
      delayed: delayedIds.length,
      cancelled: count(cancelledCount),
      completed: count(completedCount),
      not_acknowledged: count(notAcknowledgedCount),
      active_shops: count(activeShopsCount),
    },
  };
}

// Order-level acknowledge (distinct from ExceptionQueue's claim) — purely
// informational, never gates any action, matching OPR-01/84.
export async function acknowledgeOrder({ orderId, operatorId }) {
  const updated = await Order.findOneAndUpdate(
    { _id: orderId, acknowledgedBy: null },
    { $set: { acknowledgedBy: operatorId, acknowledgedAt: new Date() } },
    { new: true },
  ).select("orderId acknowledgedBy acknowledgedAt");
  if (!updated) {
    const existing = await Order.findById(orderId).select("orderId acknowledgedBy acknowledgedAt");
    if (!existing) {
      const err = new Error("Order not found");
      err.statusCode = 404;
      throw err;
    }
    return existing; // already acknowledged by someone — no-op, not an error
  }
  return updated;
}
