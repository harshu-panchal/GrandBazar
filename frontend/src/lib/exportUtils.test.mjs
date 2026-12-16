// Run with: node --test src/lib/exportUtils.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { fetchAllPages, toCsv } from "./exportUtils.js";
import { earningAmount } from "../modules/seller/utils/earningAmount.js";

test("cells are quoted and formulas defused, numbers untouched", () => {
  assert.equal(toCsv([["16 Dec, 04:34 pm", "₹1,200", '=1+1', "@x", -50, "-50", "+5%", null]]),
    `"16 Dec, 04:34 pm","₹1,200",'=1+1,'@x,-50,-50,+5%,`);
});

test("every page is collected once", async () => {
  const pages = [[{ _id: 1 }, { _id: 2 }], [{ _id: 2 }, { _id: 3 }]];
  const items = await fetchAllPages(async (page) => ({ data: { result: { items: pages[page - 1], totalPages: 2 } } }));
  assert.deepEqual(items.map((i) => i._id), [1, 2, 3]);
});

test("only the order payment row shows the order payout", () => {
  assert.equal(earningAmount({ type: "Order Payment", sellerPayout: 90, amount: 90 }), 90);
  assert.equal(earningAmount({ type: "Refund", sellerPayout: 90, amount: -40 }), -40);
  assert.equal(earningAmount({ type: "Withdrawal", sellerPayout: -100, amount: -100 }), -100);
});
