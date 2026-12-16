import { getLedgerEntries } from "./ledgerService.js";

function escapeCsv(value) {
  if (value == null) return "";
  let text = String(value);
  // Text starting like a formula is prefixed with ' so Excel does not run it.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text) && !/^[+-]?\d+(\.\d+)?%?$/.test(text)) {
    text = `'${text}`;
  }
  text = text.replace(/"/g, "\"\"");
  if (/[",\n\r]/.test(text)) {
    return `"${text}"`;
  }
  return text;
}

export function buildLedgerCsv(entries = []) {
  const headers = [
    "Transaction ID",
    "Date",
    "Type",
    "Direction",
    "Amount",
    "Status",
    "Payment Mode",
    "Actor Type",
    "Actor ID",
    "Order ID",
    "Reference",
    "Description",
  ];

  const rows = entries.map((entry) => [
    entry.transactionId,
    new Date(entry.createdAt).toISOString(),
    entry.type,
    entry.direction,
    entry.amount,
    entry.status,
    entry.paymentMode || "",
    entry.actorType,
    entry.actorId || "",
    entry.orderId || "",
    entry.reference || "",
    entry.description || "",
  ]);

  const content = [headers, ...rows]
    .map((row) => row.map(escapeCsv).join(","))
    .join("\n");

  return content;
}

export async function exportFinanceStatement(filters = {}) {
  // A statement must hold every matching entry: a capped one looks complete and isn't.
  const ledger = await getLedgerEntries(filters, { all: true });

  return {
    fileName: `finance_statement_${new Date().toISOString().slice(0, 10)}.csv`,
    csv: buildLedgerCsv(ledger.items),
    totalRows: ledger.items.length,
  };
}
