import { jest } from "@jest/globals";

// Phase 9: per-operator/day scorecard, merged from four independently
// grouped aggregations (actions, exception resolutions, acknowledgements,
// login sessions) that most days won't all have data for.
const mockAuditAggregate = jest.fn();
const mockExceptionAggregate = jest.fn();
const mockLoginAggregate = jest.fn();
const mockAdminFind = jest.fn();

jest.unstable_mockModule("../app/models/operatorAuditLog.js", () => ({
  default: { aggregate: mockAuditAggregate },
}));
jest.unstable_mockModule("../app/models/exceptionQueue.js", () => ({
  default: { aggregate: mockExceptionAggregate },
}));
jest.unstable_mockModule("../app/models/loginActivity.js", () => ({
  default: { aggregate: mockLoginAggregate },
}));
jest.unstable_mockModule("../app/models/admin.js", () => ({
  default: { find: mockAdminFind },
}));

const { getOperatorDailyScorecard } = await import(
  "../app/services/operatorAnalyticsService.js"
);

const OP = "507f1f77bcf86cd799439011";

beforeEach(() => {
  jest.clearAllMocks();
  mockAuditAggregate.mockResolvedValue([]);
  mockExceptionAggregate.mockResolvedValue([]);
  mockLoginAggregate.mockResolvedValue([]);
  mockAdminFind.mockReturnValue({ select: () => ({ lean: () => Promise.resolve([{ _id: OP, name: "Priya", role: "operator_l2" }]) }) });
});

test("merges an operator who only has exception activity that day (no logins, no other actions)", async () => {
  mockExceptionAggregate
    .mockResolvedValueOnce([
      { _id: { operatorId: OP, day: "2026-11-29" }, exceptionsResolved: 2, avgResolutionSeconds: 125 },
    ])
    .mockResolvedValueOnce([]);

  const rows = await getOperatorDailyScorecard({ fromDate: "2026-11-25", toDate: "2026-11-30" });

  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    operatorId: OP,
    day: "2026-11-29",
    operatorName: "Priya",
    exceptionsResolved: 2,
    avgResolutionSeconds: 125,
    actionsCount: 0,
    sessionCount: 0,
  });
});

test("merges the same operator+day across all four sources into one row", async () => {
  mockAuditAggregate.mockResolvedValue([{ _id: { operatorId: OP, day: "2026-11-29" }, actionsCount: 5 }]);
  mockExceptionAggregate
    .mockResolvedValueOnce([{ _id: { operatorId: OP, day: "2026-11-29" }, exceptionsResolved: 1, avgResolutionSeconds: 60 }])
    .mockResolvedValueOnce([{ _id: { operatorId: OP, day: "2026-11-29" }, exceptionsAcknowledged: 3 }]);
  mockLoginAggregate.mockResolvedValue([
    { _id: { operatorId: OP, day: "2026-11-29" }, sessionCount: 2, firstLoginAt: new Date("2026-11-29T09:00:00Z"), lastActiveAt: new Date("2026-11-29T18:00:00Z") },
  ]);

  const rows = await getOperatorDailyScorecard({ fromDate: "2026-11-25", toDate: "2026-11-30" });

  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    actionsCount: 5,
    exceptionsResolved: 1,
    exceptionsAcknowledged: 3,
    sessionCount: 2,
  });
});

test("rows sort newest day first", async () => {
  mockAuditAggregate.mockResolvedValue([
    { _id: { operatorId: OP, day: "2026-11-27" }, actionsCount: 1 },
    { _id: { operatorId: OP, day: "2026-11-29" }, actionsCount: 2 },
  ]);

  const rows = await getOperatorDailyScorecard({ fromDate: "2026-11-25", toDate: "2026-11-30" });

  expect(rows.map((r) => r.day)).toEqual(["2026-11-29", "2026-11-27"]);
});
