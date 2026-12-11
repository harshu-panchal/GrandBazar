import { jest } from "@jest/globals";

jest.unstable_mockModule("../app/services/finance/financeSettingsService.js", () => ({
  getPlatformDeliveryProvider: jest.fn().mockResolvedValue("internal"),
}));

// Products with no override, so the shop's own delivery policy decides.
jest.unstable_mockModule("../app/models/product.js", () => ({
  default: { find: () => ({ select: () => ({ lean: async () => [{}] }) }) },
}));

const { resolveDeliveryOptions, resolveChosenFulfillmentMethod } = await import(
  "../app/services/deliveryOptionResolver.js"
);
const { distanceMeters } = await import("../app/utils/geoUtils.js");

const shop = { lat: 22.7196, lng: 75.8577 };
const customer = { lat: 22.7376, lng: 75.8577 }; // about 2 km north
const km = distanceMeters(customer.lat, customer.lng, shop.lat, shop.lng) / 1000;

// `pickupOnlyRadius` is the seller's own delivery reach (see
// deliveryOptionResolver.js): within it, Seller Delivery is offered instead
// of Platform Delivery; beyond it, Platform Delivery takes over.
const store = (overrides = {}) => ({
  _id: "store1",
  isActive: true,
  isVerified: true,
  location: { coordinates: [shop.lng, shop.lat] },
  serviceRadius: 5,
  pickupOnlyRadius: 3,
  availability: { openTime: "00:00", closeTime: "23:59" },
  deliveryPolicy: { customerPickup: true, sellerDelivery: true, sameDayCutoffTime: "23:59" },
  ...overrides,
});
const noon = new Date("2026-12-10T06:30:00Z");
const methods = async (args) =>
  (await resolveDeliveryOptions({ productIds: ["p1"], customerLocation: customer, now: noon, ...args }))
    .availableMethods;

describe("seller delivery radius", () => {
  test("within the radius offers Seller Delivery, not Platform Delivery", async () => {
    expect(await methods({ store: store() })).toEqual(["customer_pickup", "seller_delivery"]);
    expect(await methods({ store: store({ pickupOnlyRadius: km }) })).toEqual([
      "customer_pickup",
      "seller_delivery",
    ]);
  });

  test("beyond the radius offers Platform Delivery, not Seller Delivery", async () => {
    expect(await methods({ store: store({ pickupOnlyRadius: 1 }) })).toEqual([
      "customer_pickup",
      "platform_logistics",
    ]);
  });

  test("0 (no limit) always offers Seller Delivery", async () => {
    expect(await methods({ store: store({ pickupOnlyRadius: 0 }) })).toEqual([
      "customer_pickup",
      "seller_delivery",
    ]);
  });

  test("Platform Delivery is used regardless of radius when Seller Delivery is off", async () => {
    const noSellerDelivery = store({
      pickupOnlyRadius: 1,
      deliveryPolicy: { customerPickup: true, sellerDelivery: false, sameDayCutoffTime: "23:59" },
    });
    expect(await methods({ store: noSellerDelivery })).toEqual([
      "customer_pickup",
      "platform_logistics",
    ]);
  });

  test("applies to scheduled and pre-orders too", async () => {
    for (const fulfillmentType of ["scheduled", "preorder"]) {
      expect(await methods({ store: store(), fulfillmentType })).toEqual([
        "customer_pickup",
        "seller_delivery",
      ]);
    }
  });

  test("treats an unpinned address as within radius, same as no limit", async () => {
    expect(await methods({ store: store(), customerLocation: null })).toEqual([
      "customer_pickup",
      "seller_delivery",
    ]);
  });

  test("is skipped when the shop does not offer pickup", async () => {
    const noPickup = store({ deliveryPolicy: { sellerDelivery: true, sameDayCutoffTime: "23:59" } });
    expect(await methods({ store: noPickup })).toEqual(["seller_delivery"]);
  });

  test("falls back to the first available method instead of erroring when the request is out of range", async () => {
    const resolved = await resolveChosenFulfillmentMethod({
      store: store({ pickupOnlyRadius: 1 }),
      productIds: ["p1"],
      customerLocation: customer,
      requestedMethod: "seller_delivery",
      now: noon,
    });
    expect(resolved.fulfillmentMethod).toBe("customer_pickup");
  });
});
