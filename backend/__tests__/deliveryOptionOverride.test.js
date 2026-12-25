import { jest } from "@jest/globals";

const mockProductFind = jest.fn();

jest.unstable_mockModule("../app/services/finance/financeSettingsService.js", () => ({
  getPlatformDeliveryProvider: jest.fn().mockResolvedValue("internal"),
}));

jest.unstable_mockModule("../app/models/product.js", () => ({
  default: { find: mockProductFind },
}));

const { resolveDeliveryOptions } = await import(
  "../app/services/deliveryOptionResolver.js"
);

function makeStore(deliveryPolicy) {
  return {
    _id: "store-1",
    shopName: "Test store",
    isActive: true,
    isVerified: true,
    location: { coordinates: [75.8577, 22.7196] },
    serviceRadius: 5,
    pickupOnlyRadius: 0,
    availability: { openTime: "00:00", closeTime: "23:59" },
    deliveryPolicy: { sameDayCutoffTime: "23:59", ...deliveryPolicy },
  };
}

function mockProducts(rows) {
  mockProductFind.mockReturnValue({
    select: () => ({
      lean: async () => rows,
    }),
  });
}

const noon = new Date("2026-12-10T06:30:00Z");

describe("resolveDeliveryOptions product override vs store deliveryPolicy", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("product override replaces store deliveryPolicy", async () => {
    mockProducts([
      {
        deliveryOptions: {
          mode: "override",
          customerPickup: true,
          sellerDelivery: true,
          platformLogistics: true,
        },
      },
    ]);

    const result = await resolveDeliveryOptions({
      store: makeStore({
        customerPickup: false,
        sellerDelivery: false,
        platformLogistics: true,
      }),
      productIds: ["prod-1"],
      now: noon,
    });

    expect(result.policy).toEqual(
      expect.objectContaining({
        customerPickup: true,
        sellerDelivery: true,
        platformLogistics: true,
      }),
    );
    expect(result.availableMethods).toEqual(["customer_pickup", "seller_delivery"]);
  });

  test("product with inherit mode uses store deliveryPolicy", async () => {
    mockProducts([
      {
        deliveryOptions: {
          mode: "inherit",
          customerPickup: true,
          sellerDelivery: true,
          platformLogistics: false,
        },
      },
    ]);

    const result = await resolveDeliveryOptions({
      store: makeStore({
        customerPickup: false,
        sellerDelivery: false,
        platformLogistics: true,
      }),
      productIds: ["prod-1"],
      now: noon,
    });

    expect(result.availableMethods).toEqual(["platform_logistics"]);
  });
});
