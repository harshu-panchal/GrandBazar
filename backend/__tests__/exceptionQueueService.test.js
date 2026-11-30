import { jest } from "@jest/globals";

// Phase 3/6: the operator "exception queue" (seller-timeout / OTP-handoff
// visibility, acknowledge/claim, manual resolve). No test existed for this
// file before.
const mockUpdateOne = jest.fn();
const mockFindOne = jest.fn();
const mockCreateOperatorAuditLog = jest.fn();

jest.unstable_mockModule("../app/models/exceptionQueue.js", () => ({
  default: { updateOne: mockUpdateOne, findOne: mockFindOne },
}));
jest.unstable_mockModule("../app/models/order.js", () => ({ default: {} }));
jest.unstable_mockModule("../app/models/orderOtp.js", () => ({ default: {} }));
jest.unstable_mockModule("../app/services/operatorAuditLogService.js", () => ({
  createOperatorAuditLog: mockCreateOperatorAuditLog,
}));

const { enterException, acknowledgeException, resolveExceptionManually } = await import(
  "../app/services/exceptionQueueService.js"
);

function fakeEntry(overrides = {}) {
  return {
    _id: "exc-1",
    orderId: "order-1",
    reason: "seller_timeout",
    enteredExceptionAt: new Date(Date.now() - 60000),
    acknowledgedBy: null,
    resolvedAt: null,
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

beforeEach(() => jest.clearAllMocks());

describe("enterException", () => {
  test("upserts the one open entry for order+reason", async () => {
    mockUpdateOne.mockResolvedValue({});
    await enterException({ orderId: "order-1", orderCode: "ORD-1", reason: "seller_timeout" });
    expect(mockUpdateOne).toHaveBeenCalledWith(
      { orderId: "order-1", reason: "seller_timeout", resolvedAt: null },
      expect.objectContaining({ $setOnInsert: expect.objectContaining({ reason: "seller_timeout" }) }),
      { upsert: true },
    );
  });
});

describe("acknowledgeException", () => {
  test("claims an unclaimed entry", async () => {
    const entry = fakeEntry();
    mockFindOne.mockResolvedValue(entry);
    const result = await acknowledgeException({ id: "exc-1", operatorId: "op-1" });
    expect(result.acknowledgedBy).toBe("op-1");
    expect(entry.save).toHaveBeenCalled();
  });

  test("is a no-op once already claimed — doesn't overwrite the claimer", async () => {
    const entry = fakeEntry({ acknowledgedBy: "op-first" });
    mockFindOne.mockResolvedValue(entry);
    const result = await acknowledgeException({ id: "exc-1", operatorId: "op-second" });
    expect(result.acknowledgedBy).toBe("op-first");
    expect(entry.save).not.toHaveBeenCalled();
  });

  test("throws 404 for an already-resolved or missing entry", async () => {
    mockFindOne.mockResolvedValue(null);
    await expect(acknowledgeException({ id: "exc-1", operatorId: "op-1" })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("resolveExceptionManually", () => {
  test("closes the entry and logs the manual resolution", async () => {
    const entry = fakeEntry();
    mockFindOne.mockResolvedValue(entry);
    await resolveExceptionManually({ id: "exc-1", operatorId: "op-1", note: "called the seller directly" });
    expect(entry.resolvedAt).toBeInstanceOf(Date);
    expect(entry.resolvedBy).toBe("op-1");
    expect(mockCreateOperatorAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "exception_resolved", actorId: "op-1" }),
    );
  });

  test("throws 404 for an already-resolved or missing entry", async () => {
    mockFindOne.mockResolvedValue(null);
    await expect(
      resolveExceptionManually({ id: "exc-1", operatorId: "op-1", note: "x" }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
