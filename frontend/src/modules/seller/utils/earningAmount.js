// Signed rupee value of one ledger row. Only the order's own payment row shows
// the order payout; refunds, commission deductions and withdrawals are linked to
// an order too, so they must show their own (negative) amount.
export const earningAmount = (row) =>
  row.type === "Order Payment" && Number(row.sellerPayout) > 0
    ? Number(row.sellerPayout)
    : Number(row.amount || 0);
