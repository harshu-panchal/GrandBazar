import { jest } from "@jest/globals";

const approved = jest.fn();
const unlinked = jest.fn();
jest.unstable_mockModule("../app/models/subscriptionPaymentRequest.js", () => ({
  default: { aggregate: approved },
}));
jest.unstable_mockModule("../app/models/sellerSubscriptionPayment.js", () => ({
  default: { aggregate: unlinked },
}));
const { getSubscriptionIncome } = await import("../app/services/finance/subscriptionIncome.js");

test("adds rupee requests to unlinked paise payments without double counting", async () => {
  approved.mockResolvedValue([{ amount: 999, count: 1 }]);
  unlinked.mockResolvedValue([{ amount: 249900, count: 1 }]);
  expect(await getSubscriptionIncome()).toEqual({ amount: 3498, count: 2 });
  expect(unlinked.mock.calls[0][0][0].$match.paymentRequestId).toBeNull();
});
