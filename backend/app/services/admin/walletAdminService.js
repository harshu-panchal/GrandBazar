import mongoose from "mongoose";
import Transaction from "../../models/transaction.js";
import Notification from "../../models/notification.js";
import Store from "../../models/store.js";
import { getAdminFinanceSummary } from "../finance/walletService.js";
import { getLedgerEntries } from "../finance/ledgerService.js";

export async function getAdminWalletOverview({ page, limit }) {
  const stats = await getAdminFinanceSummary();
  const ledger = await getLedgerEntries({ page, limit });
  const transactionItems = ledger.items.map((entry) => ({
    id: entry.transactionId || entry.reference || String(entry._id),
    type: entry.type,
    amount:
      entry.direction === "DEBIT"
        ? -Math.abs(entry.amount || 0)
        : Math.abs(entry.amount || 0),
    status: entry.status,
    sender: entry.direction === "DEBIT" ? entry.actorType : "System/Order",
    recipient: entry.direction === "CREDIT" ? entry.actorType : "Platform Wallet",
    date: new Date(entry.createdAt).toLocaleDateString(),
    time: new Date(entry.createdAt).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
    notes: entry.description || entry.type,
    method: entry.paymentMode || "N/A",
  }));

  return {
    stats: {
      totalPlatformEarning: stats.totalPlatformEarning,
      totalAdminEarning: stats.totalAdminEarning,
      availableBalance: stats.availableBalance,
      sellerPendingPayouts: stats.sellerPendingPayouts,
      deliveryPendingPayouts: stats.deliveryPendingPayouts,
      systemFloat: stats.systemFloatCOD,
    },
    transactions: {
      items: transactionItems,
      page: ledger.page,
      limit: ledger.limit,
      total: ledger.total,
      totalPages: ledger.totalPages,
    },
  };
}

export async function getDeliveryTransactionsData({ page, limit, skip }) {
  const query = { userModel: "Delivery" };
  const transactions = await Transaction.find(query)
    .populate("user", "name phone documents")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

  const total = await Transaction.countDocuments(query);

  return {
    items: transactions,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function getSellerWithdrawalsData({ page, limit, skip }) {
  // Seller withdrawals are created with userModel: "Store" (sellerController.js) —
  // "user" always holds a Store _id, never a Seller _id, for seller-side transactions.
  const query = { userModel: "Store", type: "Withdrawal" };

  const [transactions, total] = await Promise.all([
    Transaction.find(query)
      .populate({
        path: "user",
        model: "Store",
        select: "shopName accountHolder accountNumber ifsc bankName ownerId",
        populate: { path: "ownerId", model: "Seller", select: "name phone" },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Transaction.countDocuments(query),
  ]);

  return {
    items: transactions,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function getSellerTransactionsData({ page, limit, skip, sellerId, storeId, status, type, search }) {
  const query = { userModel: "Seller" };
  const targetId = sellerId || storeId;
  if (targetId && mongoose.isValidObjectId(targetId)) {
    const stores = await Store.find({
      $or: [{ _id: targetId }, { ownerId: targetId }],
    }).select("_id ownerId").lean();

    const ids = new Set([targetId.toString()]);
    stores.forEach((s) => {
      if (s._id) ids.add(s._id.toString());
      if (s.ownerId) ids.add(s.ownerId.toString());
    });
    query.user = { $in: Array.from(ids) };
  }

  if (status && status !== "all") {
    query.status = new RegExp(`^${String(status).trim()}$`, "i");
  }
  if (type && type !== "all") {
    const normType = String(type).trim().toLowerCase();
    if (normType === "sale") {
      query.type = { $in: ["Order Payment", "Seller Earning"] };
    } else if (normType === "payout") {
      query.type = { $in: ["Withdrawal", "Payout", "Settlement"] };
    } else if (normType === "refund") {
      query.type = "Refund";
    }
  }
  if (search && String(search).trim()) {
    const term = String(search).trim();
    const matchingStores = await Store.find({
      shopName: { $regex: term, $options: "i" },
    }).select("_id").lean();
    const storeIds = matchingStores.map((s) => s._id);
    query.$or = [
      { reference: { $regex: term, $options: "i" } },
      ...(storeIds.length ? [{ user: { $in: storeIds } }] : []),
    ];
  }

  const summaryP = Transaction.aggregate([
    { $match: query },
    {
      $lookup: {
        from: "orders",
        localField: "order",
        foreignField: "_id",
        as: "orderDoc",
      },
    },
    { $unwind: { path: "$orderDoc", preserveNullAndEmptyArrays: true } },
    {
      $group: {
        _id: null,
        totalGross: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$type", ["Order Payment", "Seller Earning"]] },
                  { $ne: ["$status", "Failed"] },
                ],
              },
              { $ifNull: ["$amount", 0] },
              0,
            ],
          },
        },
        totalCommission: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$type", ["Order Payment", "Seller Earning"]] },
                  { $ne: ["$status", "Failed"] },
                ],
              },
              { $ifNull: ["$orderDoc.paymentBreakdown.adminProductCommissionTotal", 0] },
              0,
            ],
          },
        },
        totalPayouts: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$type", ["Withdrawal", "Payout", "Settlement"]] },
                  { $eq: ["$status", "Settled"] },
                ],
              },
              { $abs: { $ifNull: ["$amount", 0] } },
              0,
            ],
          },
        },
        pendingSettlements: {
          $sum: {
            $cond: [
              { $eq: ["$status", "Pending"] },
              { $abs: { $ifNull: ["$amount", 0] } },
              0,
            ],
          },
        },
      },
    },
  ]).exec();

  const totalP = Transaction.countDocuments(query).exec();
  const transactions = await Transaction.find(query)
    // NOTE: these Transaction docs are labeled userModel:"Seller" but "user" actually
    // holds a Store _id (see orderPlacementService.js) — refPath("Seller") would look
    // the id up in the wrong collection and always return null. Populate Store explicitly.
    .populate({
      path: "user",
      model: "Store",
      select: "shopName accountHolder accountNumber ifsc bankName ownerId",
      populate: { path: "ownerId", model: "Seller", select: "name phone" },
    })
    .populate({
      path: "order",
      // Was "orderId pricing" only — paymentBreakdown/isBulkOrder were never
      // sent, so the admin UI's commission/tax/packaging/bulk-order fields
      // (which read from paymentBreakdown) were silently always zero/false.
      // paymentBreakdown narrowed to what SellerTransactions.jsx reads (the full blob incl. pricing snapshots is large).
      select: "orderId pricing isBulkOrder items paymentBreakdown.lineItems paymentBreakdown.adminProductCommissionTotal paymentBreakdown.taxTotal paymentBreakdown.packagingChargeAmount paymentBreakdown.isBulkOrder",
      populate: {
        path: "items.product",
        select: "name",
      },
    })
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

  const [total, summaryRows] = await Promise.all([totalP, summaryP]);
  const summaryRow = summaryRows[0] || {};

  return {
    items: transactions,
    summary: {
      totalGross: Number((summaryRow.totalGross || 0).toFixed(2)),
      totalCommission: Number((summaryRow.totalCommission || 0).toFixed(2)),
      totalPayouts: Number((summaryRow.totalPayouts || 0).toFixed(2)),
      pendingSettlements: Number((summaryRow.pendingSettlements || 0).toFixed(2)),
    },
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function getDeliveryWithdrawalsData({ page, limit, skip }) {
  const query = { userModel: "Delivery", type: "Withdrawal" };

  const [transactions, total] = await Promise.all([
    Transaction.find(query)
      .populate("user", "name phone accountHolder accountNumber ifsc")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Transaction.countDocuments(query),
  ]);

  return {
    items: transactions,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function updateWithdrawalStatusById({ id, status, reason, reference }) {
  if (!["Settled", "Failed", "Processing"].includes(status)) {
    throw new Error("Invalid status");
  }

  const transaction = await Transaction.findById(id).populate("user", "name");
  if (!transaction) {
    return null;
  }

  transaction.status = status;
  if (reason) {
    transaction.notes = reason;
  }
  if (reference && String(reference).trim()) {
    transaction.reference = String(reference).trim();
  }

  await transaction.save();
  return transaction;
}

export async function settleDeliveryTransactionById(id) {
  const transaction = await Transaction.findByIdAndUpdate(
    id,
    { status: "Settled" },
    { new: true },
  ).populate("user", "name");

  if (!transaction) {
    return null;
  }

  await Notification.create({
    recipient: transaction.user._id,
    recipientModel: "Delivery",
    title: "Payment Settled",
    message: `Your payment of \u20B9${transaction.amount} has been settled.`,
    type: "payment",
    data: { transactionId: transaction._id },
  });

  return transaction;
}

export async function bulkSettleDeliveryTransactions() {
  return Transaction.updateMany(
    { userModel: "Delivery", status: "Pending" },
    { status: "Settled" },
  );
}
