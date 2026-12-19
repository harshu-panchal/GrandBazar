import { nextPayoutReconcileAt } from "../app/services/finance/sellerSettlementService.js";

const now = new Date("2026-12-19T12:00:00Z");
const waitMin = (createdAt) => (nextPayoutReconcileAt(createdAt, now) - now) / 60_000;

describe("nextPayoutReconcileAt", () => {
  it("re-checks a fresh payout after one minute", () => {
    expect(waitMin(new Date(now - 2 * 60_000))).toBe(1);
  });

  it("waits a tenth of the payout's age", () => {
    expect(waitMin(new Date(now - 10 * 3_600_000))).toBe(60);
  });

  it("caps the wait at six hours for long-stuck payouts", () => {
    expect(waitMin(new Date(now - 50 * 86_400_000))).toBe(360);
  });
});
