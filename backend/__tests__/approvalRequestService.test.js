import { jest } from "@jest/globals";

// Phase 5: per-operator money limits (override) + daily cap + fail-closed
// default for the Maker-Checker credit/refund flow. No test existed for
// this file before — AGENTS.md calls for one on new money-handling logic.
const mockOrderFindOne = jest.fn();
const mockAdminRoleFindById = jest.fn();
const mockLedgerAggregate = jest.fn();
const mockCreditWallet = jest.fn();
const mockCreateLedgerEntry = jest.fn();
const mockCreateOperatorAuditLog = jest.fn();
const mockApprovalRequestCreate = jest.fn();

jest.unstable_mockModule("../app/models/order.js", () => ({
  default: { findOne: mockOrderFindOne },
}));
jest.unstable_mockModule("../app/models/adminRole.js", () => ({
  default: { findById: mockAdminRoleFindById },
}));
jest.unstable_mockModule("../app/models/ledgerEntry.js", () => ({
  default: { aggregate: mockLedgerAggregate },
}));
jest.unstable_mockModule("../app/models/approvalRequest.js", () => ({
  default: { create: mockApprovalRequestCreate },
}));
jest.unstable_mockModule("../app/services/finance/walletService.js", () => ({
  creditWallet: mockCreditWallet,
}));
jest.unstable_mockModule("../app/services/finance/ledgerService.js", () => ({
  createLedgerEntry: mockCreateLedgerEntry,
}));
jest.unstable_mockModule("../app/services/operatorAuditLogService.js", () => ({
  createOperatorAuditLog: mockCreateOperatorAuditLog,
}));

const { requestCreditOrEscalate } = await import(
  "../app/services/finance/approvalRequestService.js"
);

const ORDER_ID = "ORD-1";
const ACTOR_ID = "507f1f77bcf86cd799439011";

function mockFindOneSelectLean(order) {
  mockOrderFindOne.mockReturnValue({
    select: () => ({ lean: () => Promise.resolve(order) }),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFindOneSelectLean({ _id: ACTOR_ID, customer: "cust-1", shortOrderId: "S1" });
  mockCreditWallet.mockResolvedValue({ wallet: { _id: "w1", availableBalance: 100 } });
  mockLedgerAggregate.mockResolvedValue([]);
  mockApprovalRequestCreate.mockResolvedValue({ _id: "req-1" });
});

describe("requestCreditOrEscalate — per-operator and daily limits", () => {
  test("per-operator moneyLimitPerOrder overrides the role limit", async () => {
    mockAdminRoleFindById.mockReturnValue({ lean: () => Promise.resolve({ moneyLimit: 100 }) });
    const actor = { id: ACTOR_ID, role: "operator_l2", customRoleId: "role-1", moneyLimitPerOrder: 1000 };

    const result = await requestCreditOrEscalate({
      orderId: ORDER_ID,
      amount: 500,
      reason: "test",
      actor,
    });

    expect(result.executed).toBe(true);
    expect(mockAdminRoleFindById).not.toHaveBeenCalled();
  });

  test("no customRoleId and no override fails CLOSED (escalates), not open", async () => {
    const actor = { id: ACTOR_ID, role: "operator_l2" };

    const result = await requestCreditOrEscalate({
      orderId: ORDER_ID,
      amount: 1,
      reason: "test",
      actor,
    });

    expect(result.executed).toBe(false);
    expect(mockApprovalRequestCreate).toHaveBeenCalled();
  });

  test("under the per-order limit but over the daily cap still escalates", async () => {
    mockLedgerAggregate.mockResolvedValue([{ _id: null, total: 4800 }]);
    const actor = {
      id: ACTOR_ID,
      role: "operator_l2",
      moneyLimitPerOrder: 1000,
      moneyLimitPerDay: 5000,
    };

    const result = await requestCreditOrEscalate({
      orderId: ORDER_ID,
      amount: 500, // under per-order limit, but 4800 + 500 > 5000 daily cap
      reason: "test",
      actor,
    });

    expect(result.executed).toBe(false);
    expect(mockApprovalRequestCreate).toHaveBeenCalled();
  });

  test("root admin bypasses both the per-order and daily limits", async () => {
    const actor = { id: ACTOR_ID, role: "admin" };

    const result = await requestCreditOrEscalate({
      orderId: ORDER_ID,
      amount: 999999,
      reason: "test",
      actor,
    });

    expect(result.executed).toBe(true);
    expect(mockLedgerAggregate).not.toHaveBeenCalled();
  });
});
