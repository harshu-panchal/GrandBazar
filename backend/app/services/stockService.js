import Product from "../models/product.js";
import StockHistory from "../models/stockHistory.js";
import PreOrderCampaign from "../models/preOrderCampaign.js";
import { createLowStockAlertCandidate } from "./lowStockAlertService.js";

const ONLINE_RESERVATION_MS = () =>
  parseInt(process.env.ONLINE_STOCK_RESERVATION_MS || "900000", 10);

export function computeStockReservationWindow(paymentMode) {
  const now = new Date();
  if (String(paymentMode || "").toUpperCase() !== "ONLINE") {
    return {
      status: "COMMITTED",
      reservedAt: now,
      expiresAt: null,
      releasedAt: null,
    };
  }
  return {
    status: "RESERVED",
    reservedAt: now,
    expiresAt: new Date(now.getTime() + ONLINE_RESERVATION_MS()),
    releasedAt: null,
  };
}

export async function reserveStockForItems({
  items,
  sellerId,
  orderId,
  session,
  paymentMode = "COD",
}) {
  const stockType = String(paymentMode || "").toUpperCase() === "ONLINE" ? "Reservation" : "Sale";
  const lowStockAlerts = [];
  // Stock decrements below MUST stay sequential — they share one
  // transaction session (a MongoDB ClientSession can't run concurrent
  // operations) and each $gte-guarded decrement needs to see the effect of
  // any prior decrement in this same order (e.g. the same product
  // appearing across two line items). StockHistory audit rows have no such
  // dependency, so they're collected here and written in a single
  // insertMany after the loop instead of one create() per item —
  // roughly halves the round-trips for a multi-item cart without touching
  // the correctness-critical decrement ordering.
  const stockHistoryRows = [];

  for (const item of items) {
    const variantSku = String(item.variantSku || "").trim();

    let updated;
    if (variantSku) {
      // Gate and decrement on the variant's own stock only — the top-level
      // `stock` field is meant to mirror sum(variants[].stock), but nothing
      // guarantees that invariant holds (e.g. a manual top-level stock
      // correction elsewhere), and gating on a possibly-stale aggregate here
      // previously caused false "insufficient stock" errors on an in-stock
      // variant whenever a sibling variant's edits had desynced it. The
      // pipeline update below also recomputes `stock` from the variants
      // array in the same atomic write, self-healing any prior desync.
      updated = await Product.findOneAndUpdate(
        {
          _id: item.productId,
          variants: {
            $elemMatch: {
              sku: variantSku,
              stock: { $gte: item.quantity },
            },
          },
        },
        [
          {
            $set: {
              variants: {
                $map: {
                  input: "$variants",
                  as: "v",
                  in: {
                    $cond: [
                      { $eq: ["$$v.sku", variantSku] },
                      { $mergeObjects: ["$$v", { stock: { $subtract: ["$$v.stock", item.quantity] } }] },
                      "$$v",
                    ],
                  },
                },
              },
            },
          },
          { $set: { stock: { $sum: "$variants.stock" } } },
        ],
        { new: true, session, updatePipeline: true },
      );
    } else {
      updated = await Product.findOneAndUpdate(
        {
          _id: item.productId,
          stock: { $gte: item.quantity },
        },
        {
          $inc: { stock: -item.quantity },
        },
        { new: true, session },
      );
    }

    if (!updated) {
      const err = new Error(`Insufficient stock for product: ${item.productName}${variantSku ? ` (variant: ${variantSku})` : ""}`);
      err.statusCode = 409;
      throw err;
    }

    stockHistoryRows.push({
      product: item.productId,
      seller: sellerId,
      type: stockType,
      quantity: -item.quantity,
      note: `Order #${orderId} ${stockType.toLowerCase()}${variantSku ? ` [variant: ${variantSku}]` : ""}`,
    });

    const previousStock = Number(updated.stock || 0) + Number(item.quantity || 0);
    let previousVariantStock = null;
    let currentVariantStock = null;

    if (variantSku) {
      const matchedVariant = Array.isArray(updated.variants)
        ? updated.variants.find(
          (variant) => String(variant?.sku || "").trim() === variantSku,
        )
        : null;
      if (matchedVariant) {
        currentVariantStock = Number(matchedVariant.stock || 0);
        previousVariantStock = currentVariantStock + Number(item.quantity || 0);
      }
    }

    const alertCandidate = createLowStockAlertCandidate({
      product: updated,
      previousStock,
      currentStock: Number(updated.stock || 0),
      variantSku,
      previousVariantStock,
      currentVariantStock,
    });

    if (alertCandidate) {
      lowStockAlerts.push(alertCandidate);
    }
  }

  if (stockHistoryRows.length > 0) {
    if (typeof StockHistory.insertMany === "function") {
      await StockHistory.insertMany(stockHistoryRows, { session, ordered: true });
    } else if (typeof StockHistory.create === "function") {
      await StockHistory.create(stockHistoryRows, session ? { session } : {});
    }
  }

  return lowStockAlerts;
}

export async function releaseReservedStockForOrder(order, { session = null, reason = "Reservation released" } = {}) {
  if (!order || !Array.isArray(order.items) || order.items.length === 0) {
    return false;
  }

  const reservation = order.stockReservation || {};
  if (reservation.status === "RELEASED") {
    return false;
  }

  for (const item of order.items) {
    const variantSku = String(item.variantSku || item.variantSlot || "").trim();

    if (variantSku) {
      await Product.updateOne(
        { _id: item.product, "variants.sku": variantSku },
        {
          $inc: {
            stock: item.quantity,
            "variants.$.stock": item.quantity,
          },
        },
        session ? { session } : {},
      );
    } else {
      await Product.updateOne(
        { _id: item.product },
        { $inc: { stock: item.quantity } },
        session ? { session } : {},
      );
    }

    await StockHistory.create(
      [
        {
          product: item.product,
          seller: order.seller,
          type: "Release",
          quantity: item.quantity,
          note: `Order #${order.orderId} ${reason}${variantSku ? ` [variant: ${variantSku}]` : ""}`,
          order: order._id,
        },
      ],
      session ? { session } : {},
    );
  }

  if (order.preOrderCampaign) {
    for (const item of order.items) {
      await PreOrderCampaign.updateOne(
        { _id: order.preOrderCampaign },
        { $inc: { "products.$[booked].allocatedQty": -item.quantity } },
        {
          arrayFilters: [
            { "booked.product": item.product, "booked.allocatedQty": { $gte: item.quantity } },
          ],
          ...(session ? { session } : {}),
        },
      );
    }
  }

  order.stockReservation = {
    ...(order.stockReservation || {}),
    status: "RELEASED",
    releasedAt: new Date(),
  };

  return true;
}
