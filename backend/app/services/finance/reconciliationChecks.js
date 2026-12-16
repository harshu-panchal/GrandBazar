import Order from "../../models/order.js";
import LedgerEntry from "../../models/ledgerEntry.js";
import { LEDGER_DIRECTION, LEDGER_TRANSACTION_TYPE, OWNER_TYPE } from "../../constants/finance.js";
import { roundCurrency } from "../../utils/money.js";

const field = (name) => ({ $ifNull: [`$paymentBreakdown.${name}`, 0] });
const CHARGED = { $add: [field("grandTotal"), field("discountTotal")] };
// A completed return takes the platform commission back out of the stored totals; the line items keep the original.
const RETURNED_COMMISSION = {
  $cond: [
    { $eq: ["$returnStatus", "refund_completed"] },
    { $max: [0, { $subtract: [{ $sum: "$paymentBreakdown.lineItems.adminProductCommission" }, field("adminProductCommissionTotal")] }] },
    0,
  ],
};
const SPLIT = {
  $add: [field("sellerPayoutTotal"), field("platformTotalEarning"), field("riderPayoutTotal"), field("taxTotal"), RETURNED_COMMISSION],
};

/** Every order's charge (plus discounts) must equal seller + platform + rider + tax. */
export async function getOrderSplitCheck(orderMatch) {
  const [row] = await Order.aggregate([
    { $match: orderMatch },
    {
      $group: {
        _id: null,
        charged: { $sum: CHARGED },
        split: { $sum: SPLIT },
        // Counted per order so that over- and under-allocations cannot cancel out.
        unbalanced: { $sum: { $cond: [{ $gte: [{ $abs: { $subtract: [CHARGED, SPLIT] } }, 1] }, 1, 0] } },
      },
    },
  ]);
  const charged = roundCurrency(row?.charged || 0);
  const split = roundCurrency(row?.split || 0);
  return { charged, split, diff: roundCurrency(charged - split), unbalancedOrders: row?.unbalanced || 0 };
}

/** The admin wallet balance must equal the money in minus money out recorded in the ledger. */
export async function getAdminWalletCheck(wallet) {
  const [row] = await LedgerEntry.aggregate([
    {
      $match: {
        status: "COMPLETED",
        // Some older rows name no wallet; an admin row without one still moved the admin wallet.
        $or: [{ walletId: wallet._id }, { walletId: null, actorType: OWNER_TYPE.ADMIN }],
        // These rows record who earned or owes what; no money moves.
        type: {
          $nin: [
            LEDGER_TRANSACTION_TYPE.COMPLAINT_PLATFORM_PAID,
            LEDGER_TRANSACTION_TYPE.COMPLAINT_LOGISTICS_PAID,
          ],
        },
        description: { $ne: "Platform earning recognized on delivery" },
      },
    },
    {
      $group: {
        _id: null,
        net: {
          $sum: {
            $cond: [{ $eq: ["$direction", LEDGER_DIRECTION.CREDIT] }, "$amount", { $multiply: ["$amount", -1] }],
          },
        },
      },
    },
  ]);
  const expected = roundCurrency(row?.net || 0);
  const actual = roundCurrency((wallet.availableBalance || 0) + (wallet.pendingBalance || 0));
  return { expected, actual, diff: roundCurrency(actual - expected) };
}
