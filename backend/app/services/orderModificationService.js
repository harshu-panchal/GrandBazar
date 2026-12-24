import mongoose from "mongoose";
import Order from "../models/order.js";
import Product from "../models/product.js";
import { requireCanonicalOrderId } from "../utils/orderLookup.js";
import { applyOrderPriceAdjustment } from "./orderPriceAdjustmentService.js";
import { emitOrderStatusUpdate } from "./orderSocketEmitter.js";
import { emitNotificationEvent } from "../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";
import { validateScheduleSelection } from "./orderSchedulingService.js";
import { FULFILLMENT_TYPE } from "../constants/orderWorkflow.js";
import { roundCurrency } from "../utils/money.js";
import { deliveryFeeFields, sumSplitDeliveryFees } from "./finance/splitDeliveryFee.js";

function nextVersion(order) {
  return Number(order.modificationVersion || 0) + 1;
}

function toObjectIdString(value) {
  if (!value) return "";
  if (typeof value === "object" && value._id) return String(value._id);
  return String(value);
}

async function pushTimeline(orderId, entry) {
  const order = await Order.findOne({ orderId });
  if (!order) return null;
  const version = nextVersion(order);
  order.modificationVersion = version;
  order.modificationTimeline.push({
    version,
    createdAt: new Date(),
    ...entry,
  });
  await order.save();
  return order;
}

async function resolveReplacementProduct({ productId, productName, sellerId }) {
  const normalizedId = String(productId || "").trim();
  if (normalizedId && mongoose.Types.ObjectId.isValid(normalizedId)) {
    const byId = await Product.findOne({
      _id: normalizedId,
      sellerId,
      status: "active",
    })
      .select("_id name customerSalePrice customerPrice salePrice price variants")
      .lean();
    if (byId) return byId;
  }

  const name = String(productName || "").trim();
  if (!name) return null;

  const byName = await Product.findOne({
    sellerId,
    status: "active",
    name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
  })
    .select("_id name customerSalePrice customerPrice salePrice price variants")
    .lean();

  return byName || null;
}

export async function createReplacementRequest({
  orderId,
  itemIndex,
  alternatives = [],
  reason = "",
  actorRole = "seller",
  actorId = "",
}) {
  orderId = await requireCanonicalOrderId(orderId);
  const order = await Order.findOne({ orderId });
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }
  if (!Array.isArray(order.items) || !order.items[itemIndex]) {
    const err = new Error("Invalid item index for replacement");
    err.statusCode = 400;
    throw err;
  }
  if (!Array.isArray(alternatives) || alternatives.length === 0) {
    const err = new Error("At least one alternative is required");
    err.statusCode = 400;
    throw err;
  }

  const requestId = new mongoose.Types.ObjectId().toString();
  const sellerId = order.seller;
  const normalizedAlternatives = [];

  for (const alt of alternatives) {
    const resolved = await resolveReplacementProduct({
      productId: alt.product || alt.productId,
      productName: alt.name,
      sellerId,
    });

    if (!resolved) {
      const err = new Error(
        `Replacement product not found for "${alt.name || alt.product || "unknown"}". Use an active product from your store.`,
      );
      err.statusCode = 400;
      throw err;
    }

    const quantity = Math.max(1, Number(alt.quantity || order.items[itemIndex].quantity || 1));
    const fallbackPrice = Number(
      resolved.customerSalePrice ||
      resolved.customerPrice ||
      resolved.salePrice ||
      resolved.price ||
      0,
    );
    const price = Number(alt.price);
    const resolvedPrice = Number.isFinite(price) && price >= 0 ? price : fallbackPrice;

    normalizedAlternatives.push({
      product: resolved._id,
      name: String(alt.name || resolved.name || "").trim(),
      price: resolvedPrice,
      variantSlot: String(alt.variantSlot || alt.variantSku || "").trim(),
      quantity,
    });
  }

  order.replacementRequests.push({
    requestId,
    itemIndex,
    originalItem: {
      product: order.items[itemIndex].product,
      name: order.items[itemIndex].name,
      price: order.items[itemIndex].price,
      quantity: order.items[itemIndex].quantity,
      variantSlot: order.items[itemIndex].variantSlot || "",
    },
    alternatives: normalizedAlternatives,
    requestedBy: actorRole,
    reason: String(reason || "").trim(),
  });
  order.status = "customer_confirmation";
  order.orderStatus = "customer_confirmation";
  await order.save();

  await pushTimeline(orderId, {
    type: "replacement_requested",
    actorRole,
    actorId: String(actorId || ""),
    note: String(reason || "").trim(),
    meta: { itemIndex, requestId, alternativesCount: normalizedAlternatives.length },
  });
  emitOrderStatusUpdate(orderId, { replacementRequested: true, requestId }, order.customer);
  emitNotificationEvent(NOTIFICATION_EVENTS.REPLACEMENT_REQUESTED, {
    orderId,
    customerId: order.customer,
    userId: order.customer,
    requestId,
    itemName: order.items[itemIndex]?.name || "",
  });
  return order;
}

export async function reviewReplacementRequest({
  orderId,
  requestId,
  decision,
  selectedAlternativeIndex = 0,
  customerId,
  note = "",
}) {
  orderId = await requireCanonicalOrderId(orderId);
  const order = await Order.findOne({ orderId, customer: customerId });
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }

  const reqIndex = order.replacementRequests.findIndex((r) => String(r.requestId) === String(requestId));
  if (reqIndex === -1) {
    const err = new Error("Replacement request not found");
    err.statusCode = 404;
    throw err;
  }
  const reqEntry = order.replacementRequests[reqIndex];
  if (reqEntry.customerDecision !== "pending") {
    const err = new Error("Replacement request already reviewed");
    err.statusCode = 409;
    throw err;
  }
  const normalizedDecision = String(decision || "").toLowerCase();
  if (!["approved", "rejected"].includes(normalizedDecision)) {
    const err = new Error("Invalid replacement decision");
    err.statusCode = 400;
    throw err;
  }

  if (normalizedDecision === "approved") {
    const pickedIndex = Math.max(0, Number(selectedAlternativeIndex || 0));
    const picked = reqEntry.alternatives[pickedIndex];
    if (!picked) {
      const err = new Error("Selected replacement option is invalid");
      err.statusCode = 400;
      throw err;
    }

    const pickedProductId = toObjectIdString(picked.product);
    if (!pickedProductId || !mongoose.Types.ObjectId.isValid(pickedProductId)) {
      const err = new Error("Selected replacement has no valid product id");
      err.statusCode = 400;
      throw err;
    }

    const nextItems = order.items.map((item, idx) => {
      if (idx !== reqEntry.itemIndex) {
        return {
          product: toObjectIdString(item.product),
          variantSlot: item.variantSlot || "",
          quantity: Number(item.quantity || 1),
        };
      }
      return {
        product: pickedProductId,
        quantity: Math.max(1, Number(picked.quantity || item.quantity || 1)),
        variantSlot: picked.variantSlot || item.variantSlot || "",
        // Honor the tolerance-checked price the customer actually saw and
        // approved — without this, applyOrderPriceAdjustment falls back to
        // the replacement product's live catalog price, which can silently
        // differ from what was quoted.
        price: picked.price,
      };
    });

    await applyOrderPriceAdjustment({
      orderId,
      items: nextItems,
      reason: `Replacement approved: ${note || reqEntry.reason || "customer approved replacement"}`,
      actorLabel: "seller",
    });
  }

  const finalOrder = await Order.findOneAndUpdate(
    { orderId, "replacementRequests.requestId": requestId },
    {
      $set: {
        "replacementRequests.$.customerDecision": normalizedDecision,
        "replacementRequests.$.status": normalizedDecision === "approved" ? "approved" : "rejected",
        "replacementRequests.$.selectedAlternativeIndex":
          normalizedDecision === "approved" ? Math.max(0, Number(selectedAlternativeIndex || 0)) : null,
        "replacementRequests.$.customerDecisionAt": new Date(),
        "replacementRequests.$.customerNote": String(note || "").trim(),
        status: normalizedDecision === "approved" ? "partial_updated" : "confirmed",
        orderStatus: normalizedDecision === "approved" ? "partial_updated" : "confirmed",
      },
    },
    { new: true },
  );

  await pushTimeline(orderId, {
    type: "replacement_reviewed",
    actorRole: "customer",
    actorId: String(customerId || ""),
    note: String(note || "").trim(),
    meta: { requestId, decision: normalizedDecision },
  });
  emitOrderStatusUpdate(orderId, { replacementReviewed: true, requestId, decision: normalizedDecision }, finalOrder?.customer);
  return finalOrder;
}

export async function createSplitDeliveries({
  orderId,
  splits = [],
  actorRole = "seller",
  actorId = "",
  sellerId = null,
}) {
  orderId = await requireCanonicalOrderId(orderId);
  const order = await Order.findOne({ orderId });
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }
  if (actorRole !== "admin" && sellerId && String(order.seller) !== String(sellerId)) {
    const err = new Error("Access denied. You are not authorized to split this order.");
    err.statusCode = 403;
    throw err;
  }
  if (!Array.isArray(splits) || splits.length < 2) {
    const err = new Error("At least two split delivery records are required");
    err.statusCode = 400;
    throw err;
  }

  // Every leg after the first is, by definition, a delayed delivery for
  // items that couldn't go out with the rest — it must carry a real,
  // seller-committed date/window rather than a vague "next delivery" label
  // with nothing behind it, so the customer sees an actual timeline.
  for (let idx = 1; idx < splits.length; idx += 1) {
    if (!splits[idx]?.deliveryDate) {
      const err = new Error(`Split ${idx + 1} needs a delivery date — only the first split can go out immediately.`);
      err.statusCode = 400;
      throw err;
    }
    await validateScheduleSelection({
      sellerId: order.seller,
      deliveryDate: splits[idx].deliveryDate,
      windowLabel: splits[idx].windowLabel,
      fulfillmentType: FULFILLMENT_TYPE.SCHEDULED,
    });
  }

  if (splits.some((split) => {
    const fee = Number(split?.additionalDeliveryFee || 0);
    return !Number.isFinite(fee) || fee < 0;
  })) {
    const err = new Error("Additional delivery fee must be zero or a positive amount");
    err.statusCode = 400;
    throw err;
  }

  const used = new Set();
  const totalItems = order.items.length;
  const mapped = splits.map((split, idx) => {
    const itemIndexes = Array.isArray(split.itemIndexes) ? split.itemIndexes.map((v) => Number(v)) : [];
    if (!itemIndexes.length) {
      const err = new Error(`Split ${idx + 1} does not include items`);
      err.statusCode = 400;
      throw err;
    }
    itemIndexes.forEach((i) => {
      if (i < 0 || i >= totalItems) {
        const err = new Error(`Invalid item index ${i} in split ${idx + 1}`);
        err.statusCode = 400;
        throw err;
      }
      if (used.has(i)) {
        const err = new Error(`Item index ${i} cannot belong to multiple split deliveries`);
        err.statusCode = 400;
        throw err;
      }
      used.add(i);
    });
    return {
      splitId: new mongoose.Types.ObjectId().toString(),
      label: String(split.label || `Split ${idx + 1}`).trim(),
      itemIndexes,
      status: "pending",
      deliveryDate: split.deliveryDate || null,
      windowLabel: String(split.windowLabel || "").trim(),
      additionalDeliveryFee: roundCurrency(split.additionalDeliveryFee || 0),
      trackingLink: "",
    };
  });
  if (used.size !== totalItems) {
    const err = new Error("All order items must be assigned exactly once in split deliveries");
    err.statusCode = 400;
    throw err;
  }

  const extraDeliveryFee = sumSplitDeliveryFees(mapped);
  // Only the change against an earlier split plan moves money, so saving again never charges twice.
  const feeDelta = roundCurrency(extraDeliveryFee - sumSplitDeliveryFees(order.splitDeliveries));
  const $set = { splitDeliveries: mapped, status: "partial_updated", orderStatus: "partial_updated" };

  if (feeDelta !== 0) {
    let blocked = "";
    if (order.paymentMode === "ONLINE") {
      blocked = "This order was paid online, so an extra delivery fee cannot be charged";
    } else if (
      ["delivered", "cancelled"].includes(order.orderStatus) ||
      order.financeFlags?.codMarkedCollected ||
      order.financeFlags?.sellerPayoutQueued
    ) {
      blocked = "The delivery fee cannot be changed after the order is completed or settled";
    } else if (
      order.priceAdjustment?.status === "pending" ||
      order.itemAdditionRequest?.status === "requested"
    ) {
      // Approving it would overwrite the totals with a breakdown priced before this fee.
      blocked = "Resolve the pending order change before adding a delivery fee";
    }
    if (blocked) {
      const err = new Error(blocked);
      err.statusCode = 400;
      throw err;
    }

    const breakdown = order.paymentBreakdown || {};
    const fields = deliveryFeeFields(
      order.fulfillmentMethod,
      {
        grandTotal: breakdown.grandTotal || order.pricing?.total,
        deliveryFeeCharged: order.pricing?.deliveryFee || breakdown.deliveryFeeCharged,
        sellerPayoutTotal: breakdown.sellerPayoutTotal,
        platformLogisticsMargin: breakdown.platformLogisticsMargin,
        platformTotalEarning: breakdown.platformTotalEarning,
      },
      feeDelta,
    );
    for (const [key, value] of Object.entries(fields)) $set[`paymentBreakdown.${key}`] = value;
    $set["pricing.deliveryFee"] = fields.deliveryFeeCharged;
    $set["pricing.total"] = fields.grandTotal;
    // Otherwise cash collection already reads grandTotal.
    if (order.financeFlags?.hasExtraCashDue) {
      $set["paymentBreakdown.codPendingAmount"] = roundCurrency(
        Number(breakdown.codPendingAmount || 0) + feeDelta,
      );
    }
  }

  const updated = await Order.findOneAndUpdate({ orderId }, { $set }, { new: true });

  await pushTimeline(orderId, {
    type: "split_delivery_created",
    actorRole,
    actorId: String(actorId || ""),
    note: "Split delivery plan created",
    meta: { splitCount: mapped.length, extraDeliveryFee },
  });
  emitOrderStatusUpdate(orderId, { splitDeliveryCreated: true, splitCount: mapped.length }, updated?.customer);
  return updated;
}

/**
 * Advances one split's status (e.g. to "delivered") — the transition
 * createSplitDeliveries's own schema anticipates (see order.js
 * splitDeliveries.status enum) but that nothing previously ever wrote past
 * the initial "pending" value.
 *
 * Deliberately does NOT create a separate per-stage payout — the seller's
 * payout for the whole order is still created once, when the order itself
 * reaches "delivered" (see orderFinanceService.createPendingSellerPayout),
 * which already includes the split's extra delivery fee because
 * createSplitDeliveries adds it to sellerPayoutTotal for self-delivery. Splitting the actual payout
 * per-stage is a real, separate change to the settlement engine's payment
 * timing that needs its own design pass (double-payment risk if done
 * without care) rather than being bolted on here — this function closes
 * the status-visibility gap without touching money movement.
 */
export async function markSplitDeliveryStage({ orderId, splitId, status, actorRole = "seller", actorId = "", sellerId = null }) {
  orderId = await requireCanonicalOrderId(orderId);
  const allowedStatuses = ["processing", "out_for_delivery", "delivered", "cancelled"];
  if (!allowedStatuses.includes(status)) {
    const err = new Error(`status must be one of: ${allowedStatuses.join(", ")}`);
    err.statusCode = 400;
    throw err;
  }

  const orderQuery = { orderId, "splitDeliveries.splitId": splitId };
  if (actorRole !== "admin" && sellerId) {
    orderQuery.seller = sellerId;
  }
  const order = await Order.findOne(orderQuery);
  if (!order) {
    const err = new Error("Order or split delivery not found");
    err.statusCode = 404;
    throw err;
  }

  const setFields = { "splitDeliveries.$.status": status };
  if (status === "delivered") {
    setFields["splitDeliveries.$.deliveredAt"] = new Date();
  }

  const updated = await Order.findOneAndUpdate(
    { orderId, "splitDeliveries.splitId": splitId },
    { $set: setFields },
    { new: true },
  );

  await pushTimeline(orderId, {
    type: "split_delivery_status",
    actorRole,
    actorId: String(actorId || ""),
    note: `Split ${splitId} marked ${status}`,
    meta: { splitId, status },
  });
  emitOrderStatusUpdate(orderId, { splitDeliveryStatus: status, splitId }, updated?.customer);
  return updated;
}

export async function getOrderModificationTimeline({ orderId, actorId, role }) {
  orderId = await requireCanonicalOrderId(orderId);
  const query = { orderId };
  if (role === "customer") query.customer = actorId;
  if (role === "seller") query.seller = actorId;
  const order = await Order.findOne(query).select("orderId modificationVersion modificationTimeline replacementRequests splitDeliveries revisedInvoices");
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }
  return {
    orderId: order.orderId,
    modificationVersion: order.modificationVersion || 0,
    timeline: order.modificationTimeline || [],
    replacementRequests: order.replacementRequests || [],
    splitDeliveries: order.splitDeliveries || [],
    revisedInvoices: order.revisedInvoices || [],
  };
}
