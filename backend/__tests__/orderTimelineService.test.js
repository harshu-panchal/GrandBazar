import { jest } from "@jest/globals";

const mockOrderFindOne = jest.fn();
const mockOrderUpdateOne = jest.fn();
const mockComplaintFind = jest.fn();
const mockComplaintEventFind = jest.fn();
const mockAuditLogFind = jest.fn();

jest.unstable_mockModule("../app/models/order.js", () => ({
  default: { findOne: mockOrderFindOne, updateOne: mockOrderUpdateOne },
}));
jest.unstable_mockModule("../app/models/complaint.js", () => ({
  default: { find: mockComplaintFind },
}));
jest.unstable_mockModule("../app/models/complaintEvent.js", () => ({
  default: { find: mockComplaintEventFind },
}));
jest.unstable_mockModule("../app/models/operatorAuditLog.js", () => ({
  default: { find: mockAuditLogFind },
}));

const { logOrderEvent, getOrderTimeline } = await import("../app/services/orderTimelineService.js");

beforeEach(() => jest.clearAllMocks());

describe("logOrderEvent", () => {
  test("pushes a timeline entry and never throws, even if the write fails", () => {
    mockOrderUpdateOne.mockReturnValue(Promise.reject(new Error("db down")));
    expect(() =>
      logOrderEvent("ORD-1", { type: "seller_accepted", actorRole: "seller", actorId: "s1" }),
    ).not.toThrow();
    expect(mockOrderUpdateOne).toHaveBeenCalledWith(
      { orderId: "ORD-1" },
      expect.objectContaining({
        $push: { modificationTimeline: expect.objectContaining({ type: "seller_accepted", actorRole: "seller" }) },
        $inc: { modificationVersion: 1 },
      }),
    );
  });

  test("does nothing without an orderId or a type", () => {
    logOrderEvent(null, { type: "seller_accepted" });
    logOrderEvent("ORD-1", { type: "" });
    expect(mockOrderUpdateOne).not.toHaveBeenCalled();
  });

  test("never throws even when the model call itself throws synchronously (unmocked collection methods)", () => {
    mockOrderUpdateOne.mockImplementation(() => {
      throw new TypeError("Order.updateOne is not a function");
    });
    expect(() => logOrderEvent("ORD-1", { type: "seller_accepted" })).not.toThrow();
  });
});

describe("getOrderTimeline", () => {
  const baseOrder = {
    _id: "mongo1",
    orderId: "ORD-1",
    createdAt: new Date("2026-01-01T10:00:00Z"),
    customer: { name: "Anita" },
    seller: { shopName: "Fresh Basket" },
    modificationTimeline: [
      { type: "seller_accepted", actorRole: "seller", createdAt: new Date("2026-01-01T10:05:00Z"), note: "" },
    ],
    acceptedAt: new Date("2026-01-01T10:05:00Z"), // same type already logged — must NOT duplicate
    deliveredAt: new Date("2026-01-01T11:00:00Z"), // no "delivered" entry exists — must backfill
    status: "delivered",
  };

  beforeEach(() => {
    // One shape serves both callers: requireCanonicalOrderId's own
    // Order.findOne(...).select(...).lean(), and getOrderTimeline's
    // Order.findOne(...).select(...).populate(...).populate(...).lean() —
    // every link just returns the same chainable node until .lean() resolves.
    const chain = { select: () => chain, populate: () => chain, lean: () => Promise.resolve(baseOrder) };
    mockOrderFindOne.mockReturnValue(chain);
    mockComplaintFind.mockReturnValue({ select: () => ({ lean: () => Promise.resolve([]) }) });
    mockAuditLogFind.mockReturnValue({
      populate: () => ({ sort: () => ({ lean: () => Promise.resolve([]) }) }),
    });
  });

  test("merges order placed + real timeline entries + backfill, oldest first, without duplicating a type that already has a real entry", async () => {
    const { items } = await getOrderTimeline("ORD-1");

    const types = items.map((i) => i.action);
    expect(types).toEqual(["Order placed", "Seller accepted", "Order delivered"]);
    // Chronological order preserved.
    expect(new Date(items[0].at) <= new Date(items[1].at)).toBe(true);
    expect(new Date(items[1].at) <= new Date(items[2].at)).toBe(true);
    // The real "seller_accepted" entry wasn't duplicated by the acceptedAt backfill.
    expect(types.filter((t) => t === "Seller accepted")).toHaveLength(1);
  });

  test("throws a 404 when the order doesn't exist", async () => {
    const nullChain = { select: () => nullChain, populate: () => nullChain, lean: () => Promise.resolve(null) };
    mockOrderFindOne.mockReturnValue(nullChain);
    await expect(getOrderTimeline("ORD-missing")).rejects.toMatchObject({ statusCode: 404 });
  });
});
