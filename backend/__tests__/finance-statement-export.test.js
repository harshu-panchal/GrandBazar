import { jest } from "@jest/globals";
import LedgerEntry from "../app/models/ledgerEntry.js";
import { exportFinanceStatement } from "../app/services/finance/statementService.js";

describe("finance statement export", () => {
  afterEach(() => jest.restoreAllMocks());

  it("exports every matching entry and defuses formula-like text", async () => {
    const entries = Array.from({ length: 500 }, (_, i) => ({
      transactionId: `T${i}`,
      createdAt: new Date(),
      amount: -5,
      description: i === 0 ? '=HYPERLINK("x"),y' : "ok",
    }));
    const find = { sort: () => find, skip: jest.fn(), limit: jest.fn(), lean: async () => entries };
    jest.spyOn(LedgerEntry, "find").mockReturnValue(find);
    jest.spyOn(LedgerEntry, "countDocuments").mockResolvedValue(entries.length);

    const { csv, totalRows } = await exportFinanceStatement({ limit: 10 });

    expect(totalRows).toBe(500);
    expect(find.limit).not.toHaveBeenCalled();
    expect(csv).toContain(`"'=HYPERLINK(""x""),y"`);
    expect(csv).toContain(",-5,");
  });
});
