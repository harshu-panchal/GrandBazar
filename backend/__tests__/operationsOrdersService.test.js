import { jest } from "@jest/globals";

const mockOrderAggregate = jest.fn();
const mockStoreAggregate = jest.fn();
const mockExceptionFind = jest.fn();
const mockOrderFindOneAndUpdate = jest.fn();
const mockOrderFindById = jest.fn();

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

const { listOperationsOrders, acknowledgeOrder } = await import(
  "../app/services/operationsOrdersService.js"
);

const ORDER_MONGO_ID = "507f1f77bcf86cd799439011";

beforeEach(() => jest.clearAllMocks());

describe("listOperationsOrders", () => {
  test("flags a row as delayed when it has an open exception, and reports its count", async () => {
    mockExceptionFind.mockReturnValue({
      select: () => ({
        lean: () =>
          Promise.resolve([{ orderId: ORDER_MONGO_ID, reason: "seller_timeout", enteredExceptionAt: new Date() }]),
      }),
    });
    // 7 Order.aggregate count calls (all/seller_pending/in_fulfillment/
    // out_for_delivery/cancelled/completed/not_acknowledged), each []
    for (let i = 0; i < 7; i += 1) mockOrderAggregate.mockResolvedValueOnce([]);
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
    expect(result.counts.active_shops).toBe(3);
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
