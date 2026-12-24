import { calculateReturnedProductAmount } from "../app/utils/returnRefund.js";

describe("genuine bug fixes — return refund commission & unit checks", () => {
  it("uses commission-inclusive lineItems.itemSubtotal when present (Row 86)", () => {
    const returnItems = [{ product: "prod-1", price: 200, quantity: 1 }];
    const lineItems = [{ productId: "prod-1", quantity: 1, itemSubtotal: 220 }];
    expect(calculateReturnedProductAmount(returnItems, lineItems)).toBe(220);
  });

  it("prorates partial return quantity against lineItems.itemSubtotal", () => {
    const returnItems = [{ product: "prod-1", price: 100, quantity: 1 }];
    const lineItems = [{ productId: "prod-1", quantity: 2, itemSubtotal: 220 }];
    expect(calculateReturnedProductAmount(returnItems, lineItems)).toBe(110);
  });

  it("falls back to raw item.price * quantity when lineItems snapshot is absent", () => {
    const returnItems = [{ product: "prod-1", price: 200, quantity: 2 }];
    expect(calculateReturnedProductAmount(returnItems)).toBe(400);
  });
});
