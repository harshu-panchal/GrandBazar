import { jest, describe, test, expect } from "@jest/globals";

let order;
const findOneAndUpdate = jest.fn(async () => ({}));
jest.unstable_mockModule("../app/models/order.js", () => ({
  default: {
    findOne: jest.fn(async () => order),
    findOneAndUpdate,
  },
}));
jest.unstable_mockModule("../app/utils/orderLookup.js", () => ({
  requireCanonicalOrderId: async (id) => id,
}));
jest.unstable_mockModule("../app/services/orderSchedulingService.js", () => ({
  validateScheduleSelection: async () => {},
}));
jest.unstable_mockModule("../app/services/orderSocketEmitter.js", () => ({
  emitOrderStatusUpdate: () => {},
}));
jest.unstable_mockModule("../app/services/orderPriceAdjustmentService.js", () => ({
  applyOrderPriceAdjustment: jest.fn(),
}));

const { createSplitDeliveries } = await import("../app/services/orderModificationService.js");
const { keepSplitDeliveryFee } = await import("../app/services/finance/splitDeliveryFee.js");

const run = async (overrides, fee = 20) => {
  findOneAndUpdate.mockClear();
  order = {
    items: [{}, {}],
    paymentMode: "COD",
    fulfillmentMethod: "platform_logistics",
    orderStatus: "confirmed",
    paymentBreakdown: { grandTotal: 100, deliveryFeeCharged: 10, sellerPayoutTotal: 70, platformTotalEarning: 20 },
    modificationTimeline: [],
    save: async () => {},
    ...overrides,
  };
  await createSplitDeliveries({
    orderId: "O1",
    actorRole: "admin",
    splits: [
      { itemIndexes: [0] },
      { itemIndexes: [1], deliveryDate: "2030-01-01", additionalDeliveryFee: fee },
    ],
  });
  return findOneAndUpdate.mock.calls[0][1].$set;
};

describe("split delivery fee", () => {
  test("platform delivery: platform keeps the fee", async () => {
    const $set = await run({});
    expect($set["paymentBreakdown.grandTotal"]).toBe(120);
    expect($set["paymentBreakdown.platformTotalEarning"]).toBe(40);
    expect($set).not.toHaveProperty(["paymentBreakdown.sellerPayoutTotal"]);
  });

  test("self delivery: seller gets the fee", async () => {
    const $set = await run({ fulfillmentMethod: "seller_delivery" });
    expect($set["paymentBreakdown.sellerPayoutTotal"]).toBe(90);
  });

  test("saving the same plan again charges nothing", async () => {
    const $set = await run({ splitDeliveries: [{ additionalDeliveryFee: 20 }] });
    expect($set).not.toHaveProperty(["paymentBreakdown.grandTotal"]);
  });

  test("online orders and negative fees are rejected", async () => {
    await expect(run({ paymentMode: "ONLINE" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(run({ priceAdjustment: { status: "pending" } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(run({}, -5)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("repricing a split order", () => {
  const priced = { grandTotal: 80, deliveryFeeCharged: 10, sellerPayoutTotal: 60, platformTotalEarning: 15 };
  const splitDeliveries = [{ additionalDeliveryFee: 0 }, { additionalDeliveryFee: 20 }];

  test("keeps the split fee in the total and the right share", () => {
    expect(keepSplitDeliveryFee({ splitDeliveries }, priced)).toMatchObject({
      grandTotal: 100, deliveryFeeCharged: 30, sellerPayoutTotal: 60, platformTotalEarning: 35,
    });
    expect(
      keepSplitDeliveryFee({ splitDeliveries, fulfillmentMethod: "seller_delivery" }, priced),
    ).toMatchObject({ grandTotal: 100, sellerPayoutTotal: 80, platformTotalEarning: 15 });
  });

  test("leaves an order without a split fee alone", () => {
    expect(keepSplitDeliveryFee({ splitDeliveries: [] }, priced)).toBe(priced);
  });
});
