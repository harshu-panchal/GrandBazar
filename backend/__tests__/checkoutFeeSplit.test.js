import { applyGlobalCategoryFeesToSellerBreakdowns } from "../app/services/checkoutPricingService.js";

// As generateOrderPaymentBreakdown hands it over: items 1000 + commission 100, rider 35 on platform delivery.
const entry = (sellerId, fulfillmentMethod, packaging) => {
  const self = fulfillmentMethod === "seller_delivery";
  return {
    sellerId,
    items: [],
    fulfillmentMethod,
    breakdown: {
      productSubtotal: 1100,
      adminProductCommissionTotal: 100,
      deliveryFeeCharged: 40,
      productPackagingChargeAmount: packaging,
      riderPayoutTotal: self ? 0 : 35,
      sellerPayoutTotal: 1000 + packaging + (self ? 40 : 0),
    },
  };
};

test("every seller order's split equals what the customer is charged", () => {
  const entries = [entry("a", "platform_logistics", 100), entry("b", "seller_delivery", 20)];
  // category-level fees only; product packaging stays with each seller
  applyGlobalCategoryFeesToSellerBreakdowns(entries, { handlingFeeCharged: 30, packingFeeCharged: 40 });

  for (const { breakdown: b } of entries) {
    expect(b.sellerPayoutTotal + b.platformTotalEarning + b.riderPayoutTotal).toBe(b.grandTotal);
  }
  const [a, b] = entries.map((e) => e.breakdown);
  expect([a.packingFeeCharged, b.packingFeeCharged]).toEqual([140, 20]);
  expect(a.grandTotal + b.grandTotal).toBe(1100 * 2 + 40 * 2 + 30 + 40 + 120);
});
