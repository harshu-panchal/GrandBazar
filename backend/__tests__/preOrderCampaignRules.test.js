import { describe, test, expect } from "@jest/globals";
import { assertSellerCanList, campaignsWithProducts, keepBookedQuantities } from "../app/services/preOrderCampaignRules.js";

describe("pre-order campaign rules", () => {
  const existing = [{ product: "a", allocatedQty: 7 }];

  test("an edit keeps the booked count, whatever the client sends", () => {
    const rows = keepBookedQuantities(existing, [{ product: "a", allocatedQty: 0 }, { product: "b", allocatedQty: 9 }]);
    expect(rows.map((r) => r.allocatedQty)).toEqual([7, 0]);
  });

  test("a booked product cannot be removed or listed twice", () => {
    expect(() => keepBookedQuantities(existing, [{ product: "b" }])).toThrow(/bookings/);
    expect(() => keepBookedQuantities(existing, [{ product: "a" }, { product: "a" }])).toThrow(/once/);
  });

  test("a seller can only add own, pre-order eligible products", () => {
    const own = [{ _id: "a", isPreorderEligible: false }, { _id: "b", isPreorderEligible: true }];
    expect(() => assertSellerCanList([{ product: "z" }], own)).toThrow(/own store/);
    expect(() => assertSellerCanList([{ product: "a" }], own)).toThrow(/marked for pre-order/);
    expect(() => assertSellerCanList([{ product: "a" }, { product: "b" }], own, existing)).not.toThrow();
  });
});

test("a campaign with nothing visible to this customer is dropped", () => {
  const campaigns = [{ id: 1, products: [{ product: "a" }] }, { id: 2, products: [{ product: "gone" }] }, { id: 3, products: [] }];
  expect(campaignsWithProducts(campaigns, [{ _id: "a" }]).map((c) => c.id)).toEqual([1]);
});
