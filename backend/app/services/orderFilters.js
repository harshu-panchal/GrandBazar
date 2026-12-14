import Store from "../models/store.js";
import Seller from "../models/seller.js";
import Complaint from "../models/complaint.js";
import { OPEN_COMPLAINT_STATUSES } from "../constants/complaint.js";

// The reference mock's filter bar, as a Mongo query. Both order tables
// (Operations Console, Orders / GMV) build their match through this, so a
// filter behaves the same wherever it appears.
//
// Not here, for want of a source: Pincode (no such field — it is inside the
// free-text address) and Seller-vs-Shop as two filters (Order.seller IS the
// shop; the seller account is reached through it, and "Shop" already covers
// picking one).

// "ZN100*" style wildcards, as the mock's search box advertises.
const searchToRegex = (raw) => {
  const escaped = String(raw).trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escaped.replace(/\*/g, ".*"), "i");
};

const num = (v) => (v === "" || v === undefined || v === null ? null : Number(v));

export async function buildOrderFilterQuery({
  search,
  city,
  product,
  sellerId,
  status,
  deliveryType,
  businessMode,
  couponType,
  complaint,
  settlement,
  from,
  to,
  minAmount,
  maxAmount,
  minMargin,
  maxMargin,
} = {}) {
  const q = {};

  if (search && String(search).trim()) {
    const re = searchToRegex(search);
    // Order id, product, and the address text — what the mock's own
    // placeholder searches. Customer and shop names live in other
    // collections; `name` on the address is the one we hold here.
    q.$or = [
      { shortOrderId: re },
      { orderId: re },
      { "items.name": re },
      { "address.address": re },
      { "address.city": re },
      { "address.name": re },
    ];
  }

  if (city) q["address.city"] = searchToRegex(city);
  if (product) q["items.name"] = searchToRegex(product);
  if (sellerId) q.seller = sellerId;
  if (status) q.status = status;

  if (deliveryType) {
    // Older orders carry the mode on logisticsMode only.
    q.$and = [...(q.$and || []), { $or: [{ fulfillmentMethod: deliveryType }, { logisticsMode: deliveryType }] }];
  }

  if (complaint === "with") q.complaintRef = { $ne: null };
  if (complaint === "without") q.complaintRef = null;

  if (couponType === "delivery") q.freeDeliveryApplied = true;
  if (couponType === "product") q.$and = [...(q.$and || []), { couponId: { $ne: null } }, { freeDeliveryApplied: { $ne: true } }];
  if (couponType === "none") q.$and = [...(q.$and || []), { couponId: null }, { freeDeliveryApplied: { $ne: true } }];

  if (settlement === "settled") q["sellerSettlement.paidAt"] = { $ne: null };
  if (settlement === "pending") q["sellerSettlement.paidAt"] = null;

  if (from || to) {
    q.createdAt = {};
    if (from) q.createdAt.$gte = new Date(from);
    if (to) {
      // A date with no time means "to the end of that day".
      const end = new Date(to);
      if (!String(to).includes("T")) end.setHours(23, 59, 59, 999);
      q.createdAt.$lte = end;
    }
  }

  const range = (field, lo, hi) => {
    const min = num(lo);
    const max = num(hi);
    if (min === null && max === null) return;
    q[field] = {};
    if (min !== null) q[field].$gte = min;
    if (max !== null) q[field].$lte = max;
  };
  range("paymentBreakdown.grandTotal", minAmount, maxAmount);
  range("paymentBreakdown.platformTotalEarning", minMargin, maxMargin);

  if (businessMode) {
    // Business model lives on the Seller account, two hops away (Order.seller
    // -> Store.ownerId -> Seller). Resolve it to a list of shops.
    const sellers = await Seller.find({ businessModel: businessMode }).select("_id").lean();
    const stores = await Store.find({ ownerId: { $in: sellers.map((s) => s._id) } }).select("_id").lean();
    const ids = stores.map((s) => s._id);
    q.seller = q.seller ? { $in: ids.filter((id) => String(id) === String(q.seller)) } : { $in: ids };
  }

  return q;
}

// ---------------------------------------------------------------------------
// The mock's quick-tab row above the table (TABS in zinto-order-summary.html).
// One set per role: Admin sees margin tabs, the Accountant period and money
// tabs, the Operator fulfilment tabs. Each is a plain Mongo condition applied
// on top of whatever the filter bar already matched, so counts and rows agree.

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};
// "Last 7 days" in the mock is today plus the six before it.
const sinceDays = (n) => {
  const d = startOfToday();
  d.setDate(d.getDate() - n + 1);
  return d;
};
const monthStart = (back = 0) => {
  const d = startOfToday();
  d.setDate(1);
  d.setMonth(d.getMonth() - back);
  return d;
};
const quarterStart = () => {
  const d = monthStart(0);
  d.setMonth(Math.floor(d.getMonth() / 3) * 3);
  return d;
};

export const QUICK_TAB_LABEL = {
  all: "All",
  today: "Today",
  last7: "Last 7 Days",
  last14: "Last 14 Days",
  last30: "Last 30 Days",
  highest_margin: "Highest Margin",
  loss_making: "Loss-Making",
  open_complaints: "Open Complaints",
  settlement_pending: "Settlement Pending",
  this_month: "This Month",
  last_month: "Last Month",
  this_quarter: "This Quarter",
  refunds: "Refunds / Credit Notes",
};

// Margin is Admin-only data (BRD guiding principle #2), so the margin tabs are
// Admin-only too. The Operator's own set lives in operationsOrdersService,
// merged into the workflow tabs that page already shows.
export const QUICK_TABS = {
  admin: ["all", "today", "last7", "last14", "last30", "highest_margin", "loss_making", "open_complaints", "settlement_pending"],
  accountant: ["all", "this_month", "last_month", "this_quarter", "settlement_pending", "refunds"],
};

// "Highest Margin" filters nothing — it re-sorts, exactly as the mock does.
export const quickTabSort = (tab) =>
  tab === "highest_margin" ? { "paymentBreakdown.platformTotalEarning": -1 } : null;

// Orders whose complaint is still open. One id lookup, because the status
// lives on the Complaint, not on the order.
export async function openComplaintOrderMatch() {
  const open = await Complaint.find({ status: { $in: OPEN_COMPLAINT_STATUSES } }).select("_id").lean();
  return { complaintRef: { $in: open.map((c) => c._id) } };
}

export async function buildQuickTabQueries(tabs = []) {
  const out = {};
  for (const tab of tabs) {
    if (tab === "all" || tab === "highest_margin") out[tab] = {};
    else if (tab === "today") out[tab] = { createdAt: { $gte: startOfToday() } };
    else if (tab === "last7") out[tab] = { createdAt: { $gte: sinceDays(7) } };
    else if (tab === "last14") out[tab] = { createdAt: { $gte: sinceDays(14) } };
    else if (tab === "last30") out[tab] = { createdAt: { $gte: sinceDays(30) } };
    else if (tab === "this_month") out[tab] = { createdAt: { $gte: monthStart(0) } };
    else if (tab === "last_month") out[tab] = { createdAt: { $gte: monthStart(1), $lt: monthStart(0) } };
    else if (tab === "this_quarter") out[tab] = { createdAt: { $gte: quarterStart() } };
    else if (tab === "loss_making") out[tab] = { "paymentBreakdown.platformTotalEarning": { $lt: 0 } };
    else if (tab === "settlement_pending") out[tab] = { "sellerSettlement.paidAt": null };
    else if (tab === "refunds") out[tab] = { $or: [{ "priceAdjustment.creditNoteId": { $ne: null } }, { refundIssuedAt: { $ne: null } }] };
    else if (tab === "open_complaints") out[tab] = await openComplaintOrderMatch();
    else out[tab] = {};
  }
  return out;
}
