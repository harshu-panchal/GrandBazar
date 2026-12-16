import { jest } from "@jest/globals";

const campaignUpdate = jest.fn();
jest.unstable_mockModule("../app/models/preOrderCampaign.js", () => ({
  default: { updateOne: campaignUpdate },
}));
jest.unstable_mockModule("../app/models/product.js", () => ({
  default: { updateOne: jest.fn() },
}));
jest.unstable_mockModule("../app/models/stockHistory.js", () => ({
  default: { create: jest.fn() },
}));
jest.unstable_mockModule("../app/services/lowStockAlertService.js", () => ({
  createLowStockAlertCandidate: jest.fn(),
}));

const { releaseReservedStockForOrder } = await import("../app/services/stockService.js");

test("releasing a pre-order frees its booked quantity exactly once", async () => {
  const order = { preOrderCampaign: "c1", items: [{ product: "p1", quantity: 2 }] };

  await releaseReservedStockForOrder(order);
  await releaseReservedStockForOrder(order);

  expect(campaignUpdate).toHaveBeenCalledTimes(1);
  expect(campaignUpdate.mock.calls[0][1]).toEqual({ $inc: { "products.$[booked].allocatedQty": -2 } });
});
