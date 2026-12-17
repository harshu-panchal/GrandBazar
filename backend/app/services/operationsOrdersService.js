import Order from "../models/order.js";
import Store from "../models/store.js";
import ExceptionQueue from "../models/exceptionQueue.js";
import OperatorAuditLog from "../models/operatorAuditLog.js";
import { WORKFLOW_STATUS } from "../constants/orderWorkflow.js";
import { maskOrdersForViewer } from "./orderMaskingService.js";
import { buildOrderFilterQuery, openComplaintOrderMatch } from "./orderFilters.js";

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

// Evaluated once at import: the process restarts well inside a day, and the
// tab is a filter, not a report.
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

const TAB_QUERY = {
  all: {},
  seller_pending: { workflowStatus: WORKFLOW_STATUS.SELLER_PENDING },
  in_fulfillment: { workflowStatus: { $in: FULFILLMENT_STATUSES } },
  out_for_delivery: { workflowStatus: WORKFLOW_STATUS.OUT_FOR_DELIVERY },
  cancelled: { workflowStatus: WORKFLOW_STATUS.CANCELLED },
  completed: { workflowStatus: WORKFLOW_STATUS.DELIVERED },
  not_acknowledged: NOT_ACKNOWLEDGED_QUERY,
  // The mock's operator tabs that the workflow states above don't already
  // cover ("On the Way" is out_for_delivery, "Delayed" is the queue below).
  today: { createdAt: { $gte: startOfToday() } },
  pending_approval: {
    workflowStatus: { $in: [WORKFLOW_STATUS.CREATED, WORKFLOW_STATUS.PREORDER_HOLD, WORKFLOW_STATUS.SELLER_PENDING] },
  },
  rider_unassigned: {
    deliveryBoy: null,
    $or: [{ fulfillmentMethod: "platform_logistics" }, { logisticsMode: "platform_logistics" }],
    workflowStatus: { $nin: [WORKFLOW_STATUS.CANCELLED, WORKFLOW_STATUS.DELIVERED] },
  },
  // "delayed" and "open_complaints" are resolved separately below (they depend
  // on live exception / complaint rows, not a static Mongo condition).
};

async function openExceptionOrderIds() {
  const open = await ExceptionQueue.find({ resolvedAt: null }).select("orderId reason enteredExceptionAt").lean();
  const map = new Map();
  for (const row of open) map.set(String(row.orderId), row);
  return map;
}

export const SHOP_APPROVAL = {
  [WORKFLOW_STATUS.CREATED]: "Pending",
  [WORKFLOW_STATUS.PREORDER_HOLD]: "Pending",
  [WORKFLOW_STATUS.SELLER_PENDING]: "Pending",
  [WORKFLOW_STATUS.CANCELLED]: "Rejected",
  [WORKFLOW_STATUS.HANDED_OVER_TO_LOGISTICS]: "Handed to Rider",
  [WORKFLOW_STATUS.OUT_FOR_DELIVERY]: "Handed to Rider",
  [WORKFLOW_STATUS.DELIVERED]: "Handed to Rider",
};

export const LOGISTICS_PROGRESS = {
  [WORKFLOW_STATUS.DELIVERY_SEARCH]: "Finding a rider",
  [WORKFLOW_STATUS.EXTERNAL_LOGISTICS_PENDING]: "With external logistics",
  [WORKFLOW_STATUS.DELIVERY_ASSIGNED]: "Rider assigned",
  [WORKFLOW_STATUS.PICKUP_READY]: "Ready for pickup",
  [WORKFLOW_STATUS.HANDED_OVER_TO_LOGISTICS]: "Handed to rider",
  [WORKFLOW_STATUS.OUT_FOR_DELIVERY]: "On the way",
  [WORKFLOW_STATUS.DELIVERED]: "Delivered",
};

const DELIVERY_TYPE_LABEL = {
  platform_logistics: "Platform Delivery",
  seller_delivery: "Seller Delivery",
  customer_pickup: "Customer Pickup",
};

export async function listOperationsOrders({ tab = "all", cityScope = [], page = 1, limit = 25, viewer = null, filters = {} } = {}) {
  const delayedMap = await openExceptionOrderIds();
  const delayedIds = [...delayedMap.keys()];

  // Filters go into the base query, so the tab counts above the table
  // describe the filtered set — as they do in the reference mock.
  const baseQuery = await buildOrderFilterQuery(filters);
  if (Array.isArray(cityScope) && cityScope.length > 0) {
    // A staff member's city scope always wins over a city they typed.
    baseQuery["address.city"] = { $in: cityScope };
  }

  const openComplaints = await openComplaintOrderMatch();
  const DELAYED_QUERY = { _id: { $in: delayedIds } };
  const tabQuery =
    tab === "delayed" ? DELAYED_QUERY
      : tab === "open_complaints" ? openComplaints
        : TAB_QUERY[tab] || TAB_QUERY.all;

  const query = { ...baseQuery, ...tabQuery };

  const countPipelineStage = (extra) => [{ $match: { ...baseQuery, ...extra } }, { $count: "n" }];
  const [
    allCount, sellerPendingCount, inFulfillmentCount, outForDeliveryCount,
    cancelledCount, completedCount, notAcknowledgedCount, activeShopsCount,
    todayCount, pendingApprovalCount, riderUnassignedCount, openComplaintsCount, delayedCount,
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
    Order.aggregate(countPipelineStage(TAB_QUERY.today)),
    Order.aggregate(countPipelineStage(TAB_QUERY.pending_approval)),
    Order.aggregate(countPipelineStage(TAB_QUERY.rider_unassigned)),
    Order.aggregate(countPipelineStage(openComplaints)),
    Order.aggregate(countPipelineStage(DELAYED_QUERY)),
    Order.aggregate([{ $match: query }, { $count: "n" }]),
    Order.aggregate([
      { $match: query },
      { $sort: { createdAt: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      {
        $lookup: { from: "users", localField: "customer", foreignField: "_id", as: "customerDoc" },
      },
      { $lookup: { from: "stores", localField: "seller", foreignField: "_id", as: "storeDoc" } },
      {
        $lookup: {
          from: "sellers",
          localField: "storeDoc.ownerId",
          foreignField: "_id",
          as: "sellerAccountDoc",
        },
      },
      { $lookup: { from: "deliveries", localField: "deliveryBoy", foreignField: "_id", as: "riderDoc" } },
      // Guest couriers (seller-arranged, no Delivery account) carry their name on the assignment.
      { $lookup: { from: "guestcourierassignments", localField: "guestCourierAssignment", foreignField: "_id", as: "guestDoc" } },
      { $lookup: { from: "complaints", localField: "complaintRef", foreignField: "_id", as: "complaintDoc" } },
      {
        $lookup: {
          from: "complaintitems",
          localField: "complaintRef",
          foreignField: "complaint",
          as: "complaintItemDocs",
        },
      },
      {
        $project: {
          orderId: 1,
          shortOrderId: 1,
          workflowStatus: 1,
          status: 1,
          deliveryBoy: 1,
          guestCourierAssignment: 1,
          createdAt: 1,
          deliveredAt: 1,
          "deliveryTimer.limitHours": 1,
          "deliveryTimer.startAt": 1,
          "deliveryTimer.deadlineAt": 1,
          acknowledgedBy: 1,
          fulfillmentMethod: 1,
          logisticsMode: 1,
          // maskOne() in orderMaskingService reads these exact shapes — keep
          // them nested so operator PII masking applies before we flatten.
          customer: { $arrayElemAt: ["$customerDoc", 0] },
          address: 1,
          grandTotal: { $ifNull: ["$paymentBreakdown.grandTotal", "$pricing.total"] },
          distanceKm: {
            $ifNull: ["$distanceSnapshot.distanceKmRounded", "$paymentBreakdown.distanceKmRounded"],
          },
          productNames: "$items.name",
          sellerName: { $ifNull: [{ $arrayElemAt: ["$storeDoc.shopName", 0] }, { $arrayElemAt: ["$storeDoc.name", 0] }] },
          sellerContact: { $arrayElemAt: ["$sellerAccountDoc.name", 0] },
          shopAddress: { $arrayElemAt: ["$storeDoc.address", 0] },
          shopCity: { $arrayElemAt: ["$storeDoc.city", 0] },
          shopPincode: { $arrayElemAt: ["$storeDoc.pincode", 0] },
          riderName: { $ifNull: [{ $arrayElemAt: ["$riderDoc.name", 0] }, { $arrayElemAt: ["$guestDoc.courier.name", 0] }] },
          riderPhone: { $ifNull: [{ $arrayElemAt: ["$riderDoc.phone", 0] }, { $arrayElemAt: ["$guestDoc.courier.phone", 0] }] },
          complaintCode: { $arrayElemAt: ["$complaintDoc.complaintId", 0] },
          complaintType: { $arrayElemAt: ["$complaintItemDocs.reason", 0] },
        },
      },
    ]),
  ]);

  const count = (rows) => rows?.[0]?.n || 0;

  // Operator tiers get customer name/address masked unless they hold an open
  // RevealWindow — the same rule every other order read goes through.
  const visible = viewer ? await maskOrdersForViewer(items, viewer) : items;

  // Operator notes travel with the row, so whoever picks the order up next sees them.
  const noteLogs = await OperatorAuditLog.find({
    action: "internal_note",
    orderId: { $in: items.map((o) => o._id) },
  })
    .populate("actorId", "name")
    .sort({ createdAt: -1 })
    .lean();
  const notesByOrder = new Map();
  for (const log of noteLogs) {
    const key = String(log.orderId);
    if (!notesByOrder.has(key)) notesByOrder.set(key, []);
    notesByOrder.get(key).push({ text: log.reason, by: log.actorId?.name || "Admin/Operator", at: log.createdAt });
  }

  const rows = visible.map((o) => {
    const delay = delayedMap.get(String(o._id));
    const products = Array.isArray(o.productNames) ? o.productNames.filter(Boolean) : [];
    const shopParts = [o.shopAddress, o.shopCity, o.shopPincode].filter(Boolean);
    return {
      _id: o._id,
      orderId: o.orderId,
      shortOrderId: o.shortOrderId || "",
      placedAt: o.createdAt,
      deliveredAt: o.deliveredAt || null,
      deliveryTimer: o.deliveryTimer || null,
      fulfillmentMethod: o.fulfillmentMethod || null,
      customerName: o.customer?.name || "Guest",
      customerArea: [o.address?.address, o.address?.city].filter(Boolean).join(", ") || "—",
      products: products.length
        ? products.length > 1
          ? `${products[0]} +${products.length - 1} more`
          : products[0]
        : "—",
      sellerName: o.sellerName || "Unknown",
      sellerContact: o.sellerContact || "—",
      shopAddress: shopParts.join(", ") || "—",
      value: Number(o.grandTotal || 0),
      workflowStatus: o.workflowStatus,
      status: o.status,
      shopApproval: SHOP_APPROVAL[o.workflowStatus] || "Approved",
      deliveryType: DELIVERY_TYPE_LABEL[o.fulfillmentMethod] || DELIVERY_TYPE_LABEL[o.logisticsMode] || "—",
      distanceKm: Number(o.distanceKm || 0),
      driverName: o.riderName || "—",
      driverPhone: o.riderPhone || "—",
      logisticsProgress: LOGISTICS_PROGRESS[o.workflowStatus] || "—",
      complaintId: o.complaintCode || "—",
      complaintType: o.complaintType || "—",
      hasRider: Boolean(o.deliveryBoy),
      acknowledgedBy: o.acknowledgedBy || null,
      ageMinutes: Math.max(0, Math.round((Date.now() - new Date(o.createdAt).getTime()) / 60000)),
      delayed: Boolean(delay),
      delayReason: delay?.reason || null,
      notes: notesByOrder.get(String(o._id)) || [],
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
      delayed: count(delayedCount),
      cancelled: count(cancelledCount),
      completed: count(completedCount),
      not_acknowledged: count(notAcknowledgedCount),
      active_shops: count(activeShopsCount),
      today: count(todayCount),
      pending_approval: count(pendingApprovalCount),
      rider_unassigned: count(riderUnassignedCount),
      open_complaints: count(openComplaintsCount),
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
