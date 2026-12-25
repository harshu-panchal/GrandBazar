import { jest } from "@jest/globals";

describe("QA Sheet Post-435 Fixes", () => {
  test("operationsOrdersService maps PICKUP_READY to Packed", async () => {
    const { LOGISTICS_PROGRESS } = await import("../app/services/operationsOrdersService.js");
    const { WORKFLOW_STATUS } = await import("../app/constants/orderWorkflow.js");
    expect(LOGISTICS_PROGRESS[WORKFLOW_STATUS.PICKUP_READY]).toBe("Packed");
  });

  test("Coupon schema allows optional validTill (null = forever)", async () => {
    const { default: Coupon } = await import("../app/models/coupon.js");
    const validTillPath = Coupon.schema.path("validTill");
    expect(validTillPath).toBeDefined();
    expect(validTillPath.isRequired).toBeFalsy();
  });

  test("Delivery schema includes upiId field", async () => {
    const { default: Delivery } = await import("../app/models/delivery.js");
    expect(Delivery.schema.path("upiId")).toBeDefined();
  });

  test("Notification constants include ADMIN_PRODUCT_ADDED_FOR_SELLER and MODEL_SWITCH_APPROVED", async () => {
    const { NOTIFICATION_EVENTS } = await import("../app/modules/notifications/notification.constants.js");
    expect(NOTIFICATION_EVENTS.ADMIN_PRODUCT_ADDED_FOR_SELLER).toBe("ADMIN_PRODUCT_ADDED_FOR_SELLER");
    expect(NOTIFICATION_EVENTS.MODEL_SWITCH_APPROVED).toBe("MODEL_SWITCH_APPROVED");
  });

  test("listCustomerCoupons deduplicates coupons with identical code", async () => {
    jest.resetModules();
    const leanChain = (rows) => ({
      sort: () => ({ lean: async () => rows }),
      populate: () => ({
        populate: () => ({ sort: () => ({ lean: async () => rows }) }),
      }),
      select: () => ({ lean: async () => rows }),
    });

    jest.unstable_mockModule("../app/models/coupon.js", () => ({
      default: {
        find: () => leanChain([
          { _id: "c1", code: "SAVE20", isActive: true, perUserLimit: 1, metadata: {} },
          { _id: "c2", code: "save20", isActive: true, perUserLimit: 1, metadata: {} },
        ]),
        findById: () => ({ lean: async () => null }),
        findOne: () => ({ lean: async () => null }),
      },
    }));
    jest.unstable_mockModule("../app/modules/rewards/models/rewardGrant.model.js", () => ({
      default: { find: () => leanChain([]) },
    }));
    jest.unstable_mockModule("../app/modules/rewards/models/rewardCampaign.model.js", () => ({
      default: { find: () => leanChain([]), updateOne: async () => ({}) },
    }));
    jest.unstable_mockModule("../app/modules/rewards/models/couponRedemption.model.js", () => ({
      default: { find: () => leanChain([]) },
    }));

    const { listCustomerCoupons } = await import("../app/modules/rewards/services/couponService.js");
    const list = await listCustomerCoupons("cust1");
    expect(list).toHaveLength(1);
    expect(list[0].code).toBe("SAVE20");
  });
});
