import { jest } from "@jest/globals";
import mongoose from "mongoose";
import Order from "../app/models/order.js";
import "../app/models/product.js";
import { attachVariantNames } from "../app/utils/orderVariantNames.js";

afterEach(() => jest.restoreAllMocks());

test("labels order, return and priced lines from the product variant SKU", async () => {
  const product = new mongoose.Types.ObjectId();
  jest.spyOn(mongoose.model("Product"), "find").mockReturnValue({
    select: () => ({
      lean: async () => [{ _id: product, variants: [{ sku: "JALEB-002", name: "250g" }] }],
    }),
  });

  const line = { product, quantity: 1, price: 80, variantSlot: "JALEB-002" };
  const order = new Order({
    items: [line, { product, quantity: 2, price: 80 }],
    returnItems: [line],
    paymentBreakdown: { lineItems: [{ productId: String(product) }] },
  });
  await attachVariantNames(order);

  const plain = order.toObject();
  expect(plain.items[0].variantName).toBe("250g");
  expect(plain.items[1].variantName).toBeUndefined();
  expect(plain.returnItems[0].variantName).toBe("250g");
  expect(plain.paymentBreakdown.lineItems[0].variantName).toBe("250g");
});

test("falls back to the product weight when the only variant is unnamed", async () => {
  const product = new mongoose.Types.ObjectId();
  jest.spyOn(mongoose.model("Product"), "find").mockReturnValue({
    select: () => ({
      lean: async () => [{ _id: product, weight: "500 gm", variants: [{ sku: "rasma-001", name: "" }] }],
    }),
  });

  const order = { items: [{ product, variantSlot: "rasma-001" }, { product }] };
  await attachVariantNames(order);

  expect(order.items.map((i) => i.variantName)).toEqual(["500 gm", "500 gm"]);
});
