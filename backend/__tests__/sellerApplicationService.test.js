import { jest } from "@jest/globals";

const mockStoreFind = jest.fn();
const mockStoreCreate = jest.fn();
const mockStoreFindByIdAndUpdate = jest.fn();
const mockSellerFind = jest.fn();
const mockSellerFindOne = jest.fn();
const mockSellerCreate = jest.fn();
const mockSellerFindOneAndUpdate = jest.fn();
const mockSellerSubscriptionFind = jest.fn();
const mockAssignComplimentarySubscription = jest.fn();
const mockSendVendorWelcomeEmail = jest.fn().mockResolvedValue(undefined);
const mockEmitNotificationEvent = jest.fn().mockResolvedValue(undefined);

const chain = (rows) => {
  const q = {
    sort: jest.fn(() => q),
    select: jest.fn(() => q),
    populate: jest.fn(() => q),
    lean: jest.fn().mockResolvedValue(rows),
  };
  return q;
};

jest.unstable_mockModule("../app/models/store.js", () => ({
  default: {
    find: mockStoreFind,
    create: mockStoreCreate,
    findByIdAndUpdate: mockStoreFindByIdAndUpdate,
  },
}));

jest.unstable_mockModule("../app/models/seller.js", () => ({
  default: {
    find: mockSellerFind,
    findOne: mockSellerFindOne,
    create: mockSellerCreate,
    findOneAndUpdate: mockSellerFindOneAndUpdate,
  },
}));
jest.unstable_mockModule("../app/models/sellerSubscription.js", () => ({
  default: { find: mockSellerSubscriptionFind },
}));

jest.unstable_mockModule("../app/models/sellerInvite.js", () => ({ default: {} }));

// The service fires these and chains .catch(), so they must return promises.
jest.unstable_mockModule("../app/modules/notifications/notification.emitter.js", () => ({
  emitNotificationEvent: mockEmitNotificationEvent,
}));

jest.unstable_mockModule("../app/modules/notifications/notification.constants.js", () => ({
  NOTIFICATION_EVENTS: { STORE_APPLICATION_APPROVED: "STORE_APPLICATION_APPROVED" },
}));

jest.unstable_mockModule("../app/services/emailService.js", () => ({
  sendVendorWelcomeEmail: mockSendVendorWelcomeEmail,
  sendSellerInviteEmail: jest.fn().mockResolvedValue(undefined),
}));
jest.unstable_mockModule("../app/services/sellerVerificationService.js", () => ({
  describeSellerConflict: jest.fn(),
}));

jest.unstable_mockModule("../app/services/auditTrailService.js", () => ({
  recordAuditLog: jest.fn(),
}));

jest.unstable_mockModule("../app/services/subscriptionService.js", () => ({
  assignComplimentarySubscription: mockAssignComplimentarySubscription,
}));

const {
  getPendingSellerApplications,
  approveSellerApplicationById,
  createVendorAccountByAdmin,
} = await import("../app/services/admin/sellerApplicationService.js");

const OWNER = { _id: "owner1", name: "Palak", email: "p@x.com", phone: "1", createdAt: new Date("2026-10-02") };
const SHOP = { _id: "store1", shopName: "Vmart", ownerId: { _id: "owner9", name: "Jiya" }, createdAt: new Date("2026-10-01") };

describe("getPendingSellerApplications applicationType filter", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStoreFind.mockImplementation(() => chain([SHOP]));
    mockSellerFind.mockImplementation(() => chain([OWNER]));
    mockSellerSubscriptionFind.mockImplementation(() => chain([]));
  });

  const run = (applicationType) =>
    getPendingSellerApplications({ status: "pending", applicationType, page: 1, limit: 50, skip: 0 });

  it("merges both kinds by default, preserving the combined screen", async () => {
    const result = await run("all");
    expect(result.items.map((i) => i.applicationType).sort()).toEqual(["seller_admin", "store"]);
  });

  it("returns only owner-account registrations for seller_admin", async () => {
    const result = await run("seller_admin");

    expect(result.items).toHaveLength(1);
    expect(result.items[0].applicationType).toBe("seller_admin");
    // The shop collection must not even be queried for this screen.
    expect(mockStoreFind).not.toHaveBeenCalled();
  });

  it("returns only shop applications for store", async () => {
    const result = await run("store");

    expect(result.items).toHaveLength(1);
    expect(result.items[0].applicationType).toBe("store");
    expect(mockSellerFind).not.toHaveBeenCalled();
  });

  it("scopes the stats to the filtered type rather than the combined backlog", async () => {
    expect((await run("all")).stats.totalApplications).toBe(2);
    expect((await run("seller_admin")).stats.totalApplications).toBe(1);
    expect((await run("store")).stats.totalApplications).toBe(1);
  });

  it("includes the active plan for a subscription shop", async () => {
    mockStoreFind.mockImplementation(() => chain([{
      ...SHOP,
      ownerId: { ...SHOP.ownerId, businessModel: "subscription" },
    }]));
    mockSellerSubscriptionFind.mockImplementation(() => chain([{
      sellerId: "owner9",
      planSnapshot: { name: "Growth", price: 499, shopCount: 2, productCountPerShop: 100 },
      currentPeriodEnd: new Date("2027-02-01"),
      isComplimentary: false,
    }]));

    const result = await run("store");
    expect(mockSellerSubscriptionFind).toHaveBeenCalledWith(expect.objectContaining({
      sellerId: { $in: ["owner9"] },
      status: "active",
      currentPeriodEnd: { $gt: expect.any(Date) },
    }));
    expect(result.items[0]).toMatchObject({
      businessModel: "subscription",
      subscription: { name: "Growth", price: 499, shopCount: 2, productCountPerShop: 100 },
    });
  });

  it("keeps commission shops free of subscription details", async () => {
    mockStoreFind.mockImplementation(() => chain([{
      ...SHOP,
      ownerId: { ...SHOP.ownerId, businessModel: "commission" },
    }]));

    const result = await run("store");
    expect(result.items[0]).toMatchObject({ businessModel: "commission", subscription: null });
    expect(mockSellerSubscriptionFind).not.toHaveBeenCalled();
  });
});

describe("approveSellerApplicationById", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStoreFindByIdAndUpdate.mockReturnValue({
      populate: jest.fn().mockResolvedValue(null),
    });
    // The service returns formatSellerApplication(account.toObject()).
    const account = { _id: "owner1", name: "Palak", email: "" };
    mockSellerFindOneAndUpdate.mockResolvedValue({
      ...account,
      toObject: () => account,
    });
  });

  const ownerUpdate = () => mockSellerFindOneAndUpdate.mock.calls[0][1].$set;

  // Setting a model here defaulted every approved seller to "commission", which
  // meant the seller-side /seller/choose-model gate could never fire.
  it("approves without choosing a business model for the seller", async () => {
    await approveSellerApplicationById({ sellerId: "owner1", reviewedBy: "admin1" });

    const update = ownerUpdate();
    expect(update.applicationStatus).toBe("approved");
    expect(update.isVerified).toBe(true);
    expect(update).not.toHaveProperty("businessModel");
    expect(update).not.toHaveProperty("businessModelChosenAt");
  });

  it("still applies the admin per-store commission override when given", async () => {
    await approveSellerApplicationById({
      sellerId: "store1",
      reviewedBy: "admin1",
      commissionConfig: {
        applyCommission: true,
        adminCommissionType: "percentage",
        adminCommissionValue: 12,
      },
    });

    const storeUpdate = mockStoreFindByIdAndUpdate.mock.calls[0][1].$set;
    expect(storeUpdate.applyCommission).toBe(true);
    expect(storeUpdate.adminCommissionValue).toBe(12);
  });

  it("leaves the store commission override alone when none is supplied", async () => {
    await approveSellerApplicationById({ sellerId: "store1", reviewedBy: "admin1" });

    const storeUpdate = mockStoreFindByIdAndUpdate.mock.calls[0][1].$set;
    expect(storeUpdate).not.toHaveProperty("applyCommission");
  });

  it("grants a complimentary plan only when the admin picked one", async () => {
    await approveSellerApplicationById({ sellerId: "owner1", reviewedBy: "admin1" });
    expect(mockAssignComplimentarySubscription).not.toHaveBeenCalled();

    await approveSellerApplicationById({
      sellerId: "owner1",
      reviewedBy: "admin1",
      subscriptionPlanId: "plan1",
    });
    expect(mockAssignComplimentarySubscription).toHaveBeenCalledWith(
      expect.objectContaining({ planId: "plan1" }),
    );
  });
});

describe("createVendorAccountByAdmin with existingOwnerId", () => {
  const OWNER_ID = "507f1f77bcf86cd799439011";
  const approvedOwner = {
    _id: OWNER_ID,
    name: "Ramesh Kumar",
    email: "ramesh@example.com",
    phone: "9876543210",
    accountType: "owner",
    isVerified: true,
    isActive: true,
    applicationStatus: "approved",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockSellerFindOne.mockResolvedValue(approvedOwner);
    mockStoreCreate.mockImplementation(async (doc) => ({ _id: "store99", ...doc }));
  });

  it("attaches a new approved store to an existing owner without creating a seller or sending a password", async () => {
    const result = await createVendorAccountByAdmin({
      existingOwnerId: OWNER_ID,
      shopName: "Ramesh Branch 2",
      category: "Grocery",
      city: "Indore",
      reviewedBy: "admin1",
      subscriptionPlanId: "plan-should-be-ignored",
    });

    expect(mockSellerFindOne).toHaveBeenCalledWith({
      _id: OWNER_ID,
      accountType: { $ne: "staff" },
      $or: [{ parentId: { $exists: false } }, { parentId: null }],
    });
    expect(mockSellerCreate).not.toHaveBeenCalled();
    expect(mockAssignComplimentarySubscription).not.toHaveBeenCalled();
    expect(mockStoreCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: OWNER_ID,
        shopName: "Ramesh Branch 2",
        isVerified: true,
        isActive: true,
        applicationStatus: "approved",
      }),
    );
    expect(mockSendVendorWelcomeEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "ramesh@example.com",
        password: null,
        storeName: "Ramesh Branch 2",
      }),
    );
    expect(mockEmitNotificationEvent).toHaveBeenCalledWith(
      "STORE_APPLICATION_APPROVED",
      expect.objectContaining({ sellerId: OWNER_ID, shopName: "Ramesh Branch 2" }),
    );
    expect(result).toMatchObject({
      addedToExistingSeller: true,
      credentials: null,
      store: { id: "store99", shopName: "Ramesh Branch 2" },
    });
  });

  it("rejects invalid owner ID, missing shopName, missing owner, or unapproved owner", async () => {
    await expect(
      createVendorAccountByAdmin({ existingOwnerId: "not-an-id", shopName: "Shop 2" }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      createVendorAccountByAdmin({ existingOwnerId: OWNER_ID, shopName: "   " }),
    ).rejects.toMatchObject({ statusCode: 400 });

    mockSellerFindOne.mockResolvedValueOnce(null);
    await expect(
      createVendorAccountByAdmin({ existingOwnerId: OWNER_ID, shopName: "Shop 2" }),
    ).rejects.toMatchObject({ statusCode: 404 });

    mockSellerFindOne.mockResolvedValueOnce({ ...approvedOwner, applicationStatus: "pending", isVerified: false });
    await expect(
      createVendorAccountByAdmin({ existingOwnerId: OWNER_ID, shopName: "Shop 2" }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
