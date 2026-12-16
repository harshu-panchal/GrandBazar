import SellerSubscriptionPayment from "../../models/sellerSubscriptionPayment.js";
import SubscriptionPaymentRequest from "../../models/subscriptionPaymentRequest.js";
import { PAYMENT_STATUS } from "../../constants/payment.js";
import { PAYMENT_REQUEST_STATUS } from "../../constants/subscription.js";
import { roundCurrency } from "../../utils/money.js";

const totals = async (model, match) => {
  const [row] = await model.aggregate([
    { $match: match },
    { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
  ]);
  return row || { amount: 0, count: 0 };
};

/**
 * Subscription money received, in rupees. Every paid subscription gets an approved
 * request (rupees), so gateway payments (paise) only count if they never got one.
 */
export async function getSubscriptionIncome(range) {
  const [approved, unlinked] = await Promise.all([
    totals(SubscriptionPaymentRequest, {
      status: PAYMENT_REQUEST_STATUS.APPROVED,
      amount: { $gt: 0 },
      ...(range && { reviewedAt: range }),
    }),
    totals(SellerSubscriptionPayment, {
      status: PAYMENT_STATUS.CAPTURED,
      paymentRequestId: null,
      ...(range && { createdAt: range }),
    }),
  ]);
  return {
    amount: roundCurrency(approved.amount + unlinked.amount / 100),
    count: approved.count + unlinked.count,
  };
}
