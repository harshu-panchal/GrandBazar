import { jest } from "@jest/globals";

const mockOrderAggregate = jest.fn();
const mockStoreAggregate = jest.fn();
const mockExceptionFind = jest.fn();
const mockOrderFindOneAndUpdate = jest.fn();
const mockOrderFindById = jest.fn();
const mockRevealFind = jest.fn();
const mockComplaintFind = jest.fn();
let noteLogs = [];

jest.unstable_mockModule("../app/models/operatorAuditLog.js", () => ({
  default: { find: () => ({ populate: () => ({ sort: () => ({ lean: async () => noteLogs }) }) }) },
}));

jest.unstable_mockModule("../app/models/order.js", () => ({
  default: {
    aggregate: mockOrderAggregate,
    findOneAndUpdate: mockOrderFindOneAndUpdate,
    findById: mockOrderFindById,
  },
}));
jest.unstable_mockModule("../app/models/store.js", () => ({
  default: { aggregate: mockStoreAggregate },
}));
jest.unstable_mockModule("../app/models/exceptionQueue.js", () => ({
  default: { find: mockExceptionFind },
}));
jest.unstable_mockModule("../app/models/revealWindow.js", () => ({
  default: { find: mockRevealFind },
}));
// listOperationsOrders resolves the "Open Complaints" tab through the
// Complaint collection (orderFilters.openComplaintOrderMatch).
jest.unstable_mockModule("../app/models/complaint.js", () => ({
  default: { find: mockComplaintFind },
}));

const { listOperationsOrders, acknowledgeOrder } = await import(
  "../app/services/operationsOrdersService.js"
);

const ORDER_MONGO_ID = "507f1f77bcf86cd799439011";

beforeEach(() => {
  jest.clearAllMocks();
  mockComplaintFind.mockReturnValue({ select: () => ({ lean: () => Promise.resolve([]) }) });
});

describe("listOperationsOrders", () => {
  test("flags a row as delayed when it has an open exception, and reports its count", async () => {
    noteLogs = [{ orderId: ORDER_MONGO_ID, reason: "Call after 5pm", actorId: { name: "Ravi" }, createdAt: new Date() }];
    mockExceptionFind.mockReturnValue({
      select: () => ({
        lean: () =>
          Promise.resolve([{ orderId: ORDER_MONGO_ID, reason: "seller_timeout", enteredExceptionAt: new Date() }]),
      }),
    });
    // 12 Order.aggregate count calls (all/seller_pending/in_fulfillment/
    // out_for_delivery/cancelled/completed/not_acknowledged, then today/
    // pending_approval/rider_unassigned/open_complaints/delayed). The last
    // one is this test's delayed order.
    for (let i = 0; i < 11; i += 1) mockOrderAggregate.mockResolvedValueOnce([]);
    mockOrderAggregate.mockResolvedValueOnce([{ n: 1 }]); // delayed
    mockStoreAggregate.mockResolvedValueOnce([{ n: 3 }]);
    mockOrderAggregate.mockResolvedValueOnce([{ n: 1 }]); // total for the selected tab
    mockOrderAggregate.mockResolvedValueOnce([
      {
        _id: ORDER_MONGO_ID,
        orderId: "ORD-1",
        workflowStatus: "SELLER_PENDING",
        createdAt: new Date(Date.now() - 5 * 60000),
        acknowledgedBy: null,
        grandTotal: 250,
        customerName: "Anita",
        sellerName: "Fresh Basket",
      },
    ]); // items

    const result = await listOperationsOrders({ tab: "all", page: 1, limit: 25 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      orderId: "ORD-1",
      delayed: true,
      delayReason: "seller_timeout",
      value: 250,
    });
    expect(result.counts.delayed).toBe(1);
    expect(result.items[0].notes).toEqual([expect.objectContaining({ text: "Call after 5pm", by: "Ravi" })]);
    expect(result.counts.active_shops).toBe(3);
  });

  // The 14 fields added for the reference's Operator column set. A row that
  // silently drops one of these is the exact regression this guards.
  test("maps every operator-visible field from the projected order", async () => {
    mockExceptionFind.mockReturnValue({ select: () => ({ lean: () => Promise.resolve([]) }) });
    for (let i = 0; i < 12; i += 1) mockOrderAggregate.mockResolvedValueOnce([]);
    mockStoreAggregate.mockResolvedValueOnce([{ n: 1 }]);
    mockOrderAggregate.mockResolvedValueOnce([{ n: 1 }]);
    mockOrderAggregate.mockResolvedValueOnce([
      {
        _id: ORDER_MONGO_ID,
        orderId: "ORD-2",
        shortOrderId: "AB12CD34",
        workflowStatus: "OUT_FOR_DELIVERY",
        status: "out_for_delivery",
        createdAt: new Date("2026-12-01T10:00:00Z"),
        deliveredAt: new Date("2026-12-01T13:00:00Z"),
        deliveryBoy: "rider-1",
        fulfillmentMethod: "platform_logistics",
        customer: { name: "Anita" },
        address: { address: "12 Lake View", city: "Bengaluru" },
        grandTotal: 410,
        distanceKm: 3.5,
        productNames: ["Rice", "Dal", "Ghee"],
        sellerName: "Fresh Basket",
        sellerContact: "Imran Khan",
        shopAddress: "Main Road",
        shopCity: "Bengaluru",
        shopPincode: "560103",
        riderName: "Suresh",
        riderPhone: "9800000000",
        complaintCode: "C-1042",
        complaintType: "damaged_item",
      },
    ]);

    const { items } = await listOperationsOrders({ tab: "all", page: 1, limit: 25 });

    expect(items[0]).toMatchObject({
      customerName: "Anita",
      customerArea: "12 Lake View, Bengaluru",
      products: "Rice +2 more",
      sellerContact: "Imran Khan",
      shopAddress: "Main Road, Bengaluru, 560103",
      shopApproval: "Handed to Rider",
      deliveryType: "Platform Delivery",
      distanceKm: 3.5,
      driverName: "Suresh",
      driverPhone: "9800000000",
      logisticsProgress: "On the way",
      complaintId: "C-1042",
      complaintType: "damaged_item",
    });
    expect(items[0].deliveredAt).toEqual(new Date("2026-12-01T13:00:00Z"));
  });

  test("falls back to a dash when a rider, complaint or shop address is absent", async () => {
    mockExceptionFind.mockReturnValue({ select: () => ({ lean: () => Promise.resolve([]) }) });
    for (let i = 0; i < 12; i += 1) mockOrderAggregate.mockResolvedValueOnce([]);
    mockStoreAggregate.mockResolvedValueOnce([{ n: 1 }]);
    mockOrderAggregate.mockResolvedValueOnce([{ n: 1 }]);
    mockOrderAggregate.mockResolvedValueOnce([
      {
        _id: ORDER_MONGO_ID,
        orderId: "ORD-3",
        workflowStatus: "SELLER_PENDING",
        status: "pending",
        createdAt: new Date(),
        grandTotal: 100,
      },
    ]);

    const { items } = await listOperationsOrders({ tab: "all", page: 1, limit: 25 });

    expect(items[0]).toMatchObject({
      customerName: "Guest",
      customerArea: "—",
      products: "—",
      driverName: "—",
      driverPhone: "—",
      complaintId: "—",
      shopAddress: "—",
      shopApproval: "Pending",
      deliveryType: "—",
      logisticsProgress: "—",
      deliveredAt: null,
    });
  });

  // Operator tiers must not see customer PII through this endpoint just
  // because it is a raw aggregate rather than an Order.find().
  test("masks customer name and area for an operations-tier viewer", async () => {
    mockExceptionFind.mockReturnValue({ select: () => ({ lean: () => Promise.resolve([]) }) });
    mockRevealFind.mockReturnValue({ select: () => ({ lean: () => Promise.resolve([]) }) });
    for (let i = 0; i < 12; i += 1) mockOrderAggregate.mockResolvedValueOnce([]);
    mockStoreAggregate.mockResolvedValueOnce([{ n: 1 }]);
    mockOrderAggregate.mockResolvedValueOnce([{ n: 1 }]);
    mockOrderAggregate.mockResolvedValueOnce([
      {
        _id: ORDER_MONGO_ID,
        orderId: "ORD-4",
        workflowStatus: "SELLER_PENDING",
        status: "pending",
        createdAt: new Date(),
        customer: { name: "Anita", phone: "9800000000" },
        address: { address: "12 Lake View", city: "Bengaluru" },
        grandTotal: 100,
      },
    ]);

    const { items } = await listOperationsOrders({
      tab: "all",
      page: 1,
      limit: 25,
      viewer: { id: "op-1", scope: "admin", role: "Operations Executive", allowedPermissions: ["operations.monitor"] },
    });

    expect(items[0].customerName).not.toBe("Anita");
    expect(items[0].customerArea).toContain("Area hidden");
  });
});

describe("acknowledgeOrder", () => {
  test("sets acknowledgedBy on first acknowledge", async () => {
    mockOrderFindOneAndUpdate.mockReturnValue({
      select: () =>
        Promise.resolve({ orderId: "ORD-1", acknowledgedBy: "op-1", acknowledgedAt: new Date() }),
    });
    const result = await acknowledgeOrder({ orderId: ORDER_MONGO_ID, operatorId: "op-1" });
    expect(result.acknowledgedBy).toBe("op-1");
  });

  test("is a no-op (not an error) when already acknowledged by someone else", async () => {
    mockOrderFindOneAndUpdate.mockReturnValue({ select: () => Promise.resolve(null) });
    mockOrderFindById.mockReturnValue({
      select: () => Promise.resolve({ orderId: "ORD-1", acknowledgedBy: "op-first" }),
    });
    const result = await acknowledgeOrder({ orderId: ORDER_MONGO_ID, operatorId: "op-second" });
    expect(result.acknowledgedBy).toBe("op-first");
  });

  test("throws 404 for a missing order", async () => {
    mockOrderFindOneAndUpdate.mockReturnValue({ select: () => Promise.resolve(null) });
    mockOrderFindById.mockReturnValue({ select: () => Promise.resolve(null) });
    await expect(acknowledgeOrder({ orderId: ORDER_MONGO_ID, operatorId: "op-1" })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
