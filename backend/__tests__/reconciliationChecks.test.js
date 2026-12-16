import { jest } from "@jest/globals";

const orders = jest.fn();
const ledger = jest.fn();
jest.unstable_mockModule("../app/models/order.js", () => ({ default: { aggregate: orders } }));
jest.unstable_mockModule("../app/models/ledgerEntry.js", () => ({ default: { aggregate: ledger } }));
const { getOrderSplitCheck, getAdminWalletCheck } = await import("../app/services/finance/reconciliationChecks.js");

test("reports unbalanced orders even when totals cancel out", async () => {
  orders.mockResolvedValue([{ charged: 100, split: 100, unbalanced: 2 }]);
  expect(await getOrderSplitCheck({})).toEqual({ charged: 100, split: 100, diff: 0, unbalancedOrders: 2 });
});

test("compares the wallet balance with the ledger net", async () => {
  ledger.mockResolvedValue([{ net: 500.5 }]);
  expect(await getAdminWalletCheck({ _id: "w", availableBalance: 450, pendingBalance: 0 })).toEqual({
    expected: 500.5,
    actual: 450,
    diff: -50.5,
  });
});
