import Order from "../../models/order.js";
import Payment from "../../models/payment.js";
import Refund from "../../models/refund.js";
import Payout from "../../models/payout.js";
import { getSubscriptionIncome } from "./subscriptionIncome.js";
import { getOrderSplitCheck, getAdminWalletCheck } from "./reconciliationChecks.js";
import { getOrCreateWallet } from "./walletService.js";
import { PAYMENT_STATUS } from "../../constants/payment.js";
import { PAYOUT_STATUS, PAYOUT_TYPE, OWNER_TYPE, REFUND_MODE } from "../../constants/finance.js";
import Store from "../../models/store.js";
import Seller from "../../models/seller.js";
import Coupon from "../../models/coupon.js";
import Complaint from "../../models/complaint.js";
import ComplaintItem from "../../models/complaintItem.js";
import Invoice from "../../models/invoice.js";
import CreditNote from "../../models/creditNote.js";
import Product from "../../models/product.js";
import Delivery from "../../models/delivery.js";
import { SHOP_APPROVAL, LOGISTICS_PROGRESS } from "../operationsOrdersService.js";
import { buildOrderFilterQuery, buildQuickTabQueries, quickTabSort, QUICK_TABS } from "../orderFilters.js";
import { roundCurrency } from "../../utils/money.js";
import { getSignedLocalUrl } from "../../utils/localStorage.js";

function dateRange({ from, to }) {
  const range = {};
  if (from) range.$gte = new Date(from);
  if (to) range.$lte = new Date(to);
  return Object.keys(range).length ? range : null;
}

// Everything an Accountant needs on one screen: GMV vs. gateway vs.
// seller-payout+revenue+refunds, a wallet-based stand-in for a bank
// reconciliation (there's no external bank-feed import in this codebase),
// and the concrete list of rows that don't tie together — unmatched
// payments and refunds missing a gateway reference. No GSTN/government
// filing data exists, so no "GST reports" comparison is fabricated here;
// that's handled by the GST/TCS module (Phase 4) against what the
// accountant has actually recorded as filed.
export async function getAccountantOverview({ from, to } = {}) {
  const createdAt = dateRange({ from, to });
  const orderMatch = { status: { $ne: "cancelled" } };
  if (createdAt) orderMatch.createdAt = createdAt;

  const paymentMatch = { status: PAYMENT_STATUS.CAPTURED };
  if (createdAt) paymentMatch.capturedAt = createdAt;

  const refundMatch = { status: "completed" };
  if (createdAt) refundMatch.createdAt = createdAt;

  const payoutMatch = { status: PAYOUT_STATUS.COMPLETED };
  if (createdAt) payoutMatch.createdAt = createdAt;

  const [
    orderTotals,
    orderCount,
    gatewayTotals,
    unmatchedPayments,
    refundTotals,
    refundsMissingRef,
    sellerPaidTotals,
    riderPaidTotals,
    subscriptionTotals,
    adminWallet,
    orderSplit,
  ] = await Promise.all([
    Order.aggregate([
      { $match: orderMatch },
      {
        $group: {
          _id: null,
          gmv: { $sum: { $ifNull: ["$paymentBreakdown.grandTotal", 0] } },
          sellerPayable: { $sum: { $ifNull: ["$paymentBreakdown.sellerPayoutTotal", 0] } },
          platformEarning: { $sum: { $ifNull: ["$paymentBreakdown.platformTotalEarning", 0] } },
          commission: { $sum: { $ifNull: ["$paymentBreakdown.adminProductCommissionTotal", 0] } },
          gstCollected: {
            $sum: {
              $add: [
                { $ifNull: ["$paymentBreakdown.cgstTotal", 0] },
                { $ifNull: ["$paymentBreakdown.sgstTotal", 0] },
                { $ifNull: ["$paymentBreakdown.igstTotal", 0] },
              ],
            },
          },
          additionalChargesCustomer: {
            $sum: {
              $add: [
                { $ifNull: ["$paymentBreakdown.customerSurchargeAmount", 0] },
                { $ifNull: ["$paymentBreakdown.weatherSurchargeAmount", 0] },
              ],
            },
          },
          packingCharges: { $sum: { $ifNull: ["$paymentBreakdown.productPackagingChargeAmount", 0] } },
          riderPayable: { $sum: { $ifNull: ["$paymentBreakdown.riderPayoutTotal", 0] } },
        },
      },
    ]),
    Order.countDocuments(orderMatch),
    Payment.aggregate([
      { $match: paymentMatch },
      { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    // Payments captured against an order that no longer resolves — the
    // mock's "payments with no matching order" drill-down line.
    Payment.aggregate([
      { $match: paymentMatch },
      {
        $lookup: {
          from: "orders",
          localField: "order",
          foreignField: "_id",
          as: "matchedOrder",
        },
      },
      { $match: { matchedOrder: { $size: 0 } } },
      { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    Refund.aggregate([
      { $match: refundMatch },
      { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    Refund.aggregate([
      { $match: { ...refundMatch, mode: REFUND_MODE.GATEWAY, gatewayReference: "" } },
      { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    Payout.aggregate([
      { $match: { ...payoutMatch, payoutType: PAYOUT_TYPE.SELLER } },
      { $group: { _id: null, amount: { $sum: "$amount" } } },
    ]),
    Payout.aggregate([
      { $match: { ...payoutMatch, payoutType: PAYOUT_TYPE.DELIVERY_PARTNER } },
      { $group: { _id: null, amount: { $sum: "$amount" } } },
    ]),
    getSubscriptionIncome(createdAt),
    getOrCreateWallet(OWNER_TYPE.ADMIN, null),
    getOrderSplitCheck(orderMatch),
  ]);

  const orders = orderTotals[0] || {};
  const gmv = roundCurrency(orders.gmv || 0);
  const sellerPayable = roundCurrency(orders.sellerPayable || 0);
  const platformEarning = roundCurrency(orders.platformEarning || 0);
  const commission = roundCurrency(orders.commission || 0);
  const gstCollected = roundCurrency(orders.gstCollected || 0);
  const subscriptionIncome = subscriptionTotals.amount;
  const gatewayCollected = roundCurrency((gatewayTotals[0]?.amount || 0) / 100); // Payment.amount is paise
  const totalRefunds = roundCurrency(refundTotals[0]?.amount || 0);
  const sellerPaid = roundCurrency(sellerPaidTotals[0]?.amount || 0);
  const riderPaid = roundCurrency(riderPaidTotals[0]?.amount || 0);
  const riderPayable = roundCurrency(orders.riderPayable || 0);

  // Check 1 covers the selected period. Check 2 is always all-time: a balance has no date range.
  const walletCheck = await getAdminWalletCheck(adminWallet);

  const mismatches = [];
  if (orderSplit.unbalancedOrders) {
    mismatches.push({
      label: `${orderSplit.unbalancedOrders} order${orderSplit.unbalancedOrders === 1 ? "" : "s"} where seller, platform, rider and tax don't add up to the charge (net difference)`,
      amount: Math.abs(orderSplit.diff),
    });
  }
  const unmatched = unmatchedPayments[0];
  if (unmatched?.count) {
    mismatches.push({
      label: `${unmatched.count} payment${unmatched.count === 1 ? "" : "s"} with no matching order`,
      amount: roundCurrency((unmatched.amount || 0) / 100),
    });
  }
  const missingRef = refundsMissingRef[0];
  if (missingRef?.count) {
    mismatches.push({
      label: `${missingRef.count} refund${missingRef.count === 1 ? "" : "s"} missing a gateway reference`,
      amount: roundCurrency(missingRef.amount || 0),
    });
  }

  return {
    period: { from: from || null, to: to || null },
    gmv: {
      gmv,
      orderCount,
      gatewayCollected,
      sellerPayable,
      sellerPaid,
      sellerPending: roundCurrency(Math.max(sellerPayable - sellerPaid, 0)),
      riderPayable,
      riderPaid,
      riderPending: roundCurrency(Math.max(riderPayable - riderPaid, 0)),
      additionalChargesCustomer: roundCurrency(orders.additionalChargesCustomer || 0),
      packingCharges: roundCurrency(orders.packingCharges || 0),
    },
    revenue: {
      commission,
      subscriptionIncome,
      refunds: totalRefunds,
      netRevenue: roundCurrency(commission + subscriptionIncome - totalRefunds),
      gstCollected,
    },
    reconciliation: {
      chargedTotal: orderSplit.charged,
      splitTotal: orderSplit.split,
      decompositionDiff: orderSplit.diff,
      unbalancedOrderCount: orderSplit.unbalancedOrders,
      isGmvDecompositionClean: orderSplit.unbalancedOrders === 0,
      walletExpected: walletCheck.expected,
      walletActual: walletCheck.actual,
      walletDiff: walletCheck.diff,
      isWalletReconciled: Math.abs(walletCheck.diff) < 1,
      mismatches,
    },
  };
}

// Batch-loads everything the GMV row needs that doesn't live on the order
// itself, one query per collection for the whole page (never per row).
async function loadGmvRelations(rows, admin) {
  const orderObjectIds = rows.map((o) => o._id);
  const storeIds = [...new Set(rows.map((o) => String(o.seller?._id || o.seller || "")).filter(Boolean))];
  const couponIds = [...new Set(rows.map((o) => String(o.couponId || "")).filter(Boolean))];
  const complaintIds = [...new Set(rows.map((o) => String(o.complaintRef || "")).filter(Boolean))];
  // HSN is snapshotted onto new orders (pricingService); older orders predate
  // that, so fall back to the product's current code for those rows only.
  const missingHsnProductIds = [
    ...new Set(
      rows
        .flatMap((o) => o.paymentBreakdown?.lineItems || [])
        .filter((l) => !l.hsnCode && l.productId)
        .map((l) => String(l.productId)),
    ),
  ];

  const [stores, coupons, complaints, complaintItems, invoices, creditNotes, payments, products] =
    await Promise.all([
      storeIds.length
        ? Store.find({ _id: { $in: storeIds } })
            .select(`ownerId gstNumber shopName${admin ? " address city pincode" : ""}`)
            .lean()
        : [],
      couponIds.length ? Coupon.find({ _id: { $in: couponIds } }).select("couponType discountType").lean() : [],
      complaintIds.length ? Complaint.find({ _id: { $in: complaintIds } }).select("complaintId amount").lean() : [],
      complaintIds.length
        ? ComplaintItem.find({ complaint: { $in: complaintIds } }).select("complaint reason").lean()
        : [],
      Invoice.find({ order: { $in: orderObjectIds } }).select("order invoiceNumber pdfUrl pdfPublicId billedFrom.gstin").lean(),
      CreditNote.find({ order: { $in: orderObjectIds } }).select("order creditNoteId").lean(),
      Payment.find({ order: { $in: orderObjectIds }, gatewayPaymentId: { $ne: null } })
        .select("order gatewayPaymentId")
        .lean(),
      missingHsnProductIds.length
        ? Product.find({ _id: { $in: missingHsnProductIds } }).select("hsnCode").lean()
        : [],
    ]);

  const ownerIds = [...new Set(stores.map((s) => String(s.ownerId || "")).filter(Boolean))];
  // Riders are an admin-only column set, so don't pay for the query otherwise.
  const riderIds = admin
    ? [...new Set(rows.map((o) => String(o.deliveryBoy || "")).filter(Boolean))]
    : [];
  const [sellers, riders] = await Promise.all([
    ownerIds.length ? Seller.find({ _id: { $in: ownerIds } }).select("name businessModel").lean() : [],
    riderIds.length ? Delivery.find({ _id: { $in: riderIds } }).select("name phone").lean() : [],
  ]);

  const byId = (list, key = "_id") => new Map(list.map((d) => [String(d[key]), d]));
  const byOrder = (list) => new Map(list.map((d) => [String(d.order), d]));

  const complaintReasons = new Map();
  for (const item of complaintItems) {
    const key = String(item.complaint);
    if (!complaintReasons.has(key)) complaintReasons.set(key, item.reason);
  }

  return {
    stores: byId(stores),
    sellers: byId(sellers),
    riders: byId(riders),
    coupons: byId(coupons),
    complaints: byId(complaints),
    complaintReasons,
    invoices: byOrder(invoices),
    creditNotes: byOrder(creditNotes),
    payments: byOrder(payments),
    products: byId(products),
  };
}

const DELIVERY_TYPE_LABEL = {
  platform_logistics: "Platform Delivery",
  seller_delivery: "Seller Delivery",
  customer_pickup: "Customer Pickup",
};

// `admin` adds the ten fields the reference shows to Admin but not to the
// Accountant: the logistics columns the Operations Console already has, plus
// the three platform-margin figures. BRD Guiding Principle #2 keeps margin
// admin-only, so this flag comes from the controller's role check, never the query.
export async function getOrdersGmv({ page = 1, limit = 25, admin = false, tab = "all", ...filters } = {}) {
  // from/to/sellerId/status and the rest of the mock's filter bar.
  const base = await buildOrderFilterQuery(filters);
  const tabs = admin ? QUICK_TABS.admin : QUICK_TABS.accountant;
  const tabQueries = await buildQuickTabQueries(tabs);
  // An unknown tab (e.g. an accountant asking for a margin tab) means "all".
  const match = { ...base, ...(tabQueries[tab] || {}) };

  const skip = (Math.max(Number(page) || 1, 1) - 1) * Math.max(Number(limit) || 25, 1);
  const pageSize = Math.max(Number(limit) || 25, 1);

  const [rows, total] = await Promise.all([
    Order.find(match)
      // Only the fields the rows below read; whole order docs are ~14 KB each (pricing snapshots etc.).
      .select(
        [
          "shortOrderId createdAt deliveredAt seller customer items.name status paymentMode returnRefundAmount",
          "address.state fulfillmentMethod logisticsMode couponId couponCode freeDeliveryApplied complaintRef",
          admin
            ? [
                "address.address address.city workflowStatus deliveryBoy distanceSnapshot.distanceKmRounded",
                "paymentBreakdown.distanceKmRounded paymentBreakdown.platformLogisticsMargin",
                "paymentBreakdown.platformTotalEarning",
              ].join(" ")
            : "",
          "sellerSettlement.settledAmount sellerSettlement.quotedAmount sellerSettlement.utr sellerSettlement.paidAt",
          "paymentBreakdown.productSubtotal paymentBreakdown.cgstTotal paymentBreakdown.sgstTotal",
          "paymentBreakdown.igstTotal paymentBreakdown.taxJurisdiction paymentBreakdown.deliveryFeeCharged",
          "paymentBreakdown.weatherSurchargeAmount paymentBreakdown.packingFeeCharged",
          "paymentBreakdown.productPackagingChargeAmount paymentBreakdown.handlingFeeCharged",
          "paymentBreakdown.extraChargesTotal paymentBreakdown.oddHourSurchargeAmount",
          "paymentBreakdown.customerSurchargeAmount paymentBreakdown.adminProductCommissionTotal",
          "paymentBreakdown.riderPayoutTotal paymentBreakdown.discountTotal paymentBreakdown.grandTotal",
          "paymentBreakdown.lineItems",
        ].join(" "),
      )
      .populate("customer", "name phone")
      .populate("seller", "shopName")
      .sort(quickTabSort(tab) || { createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    Order.countDocuments(match),
  ]);

  // Counts for the tab row, over the filtered set — one round trip.
  const [facet] = await Order.aggregate([
    { $match: base },
    { $facet: Object.fromEntries(tabs.map((k) => [k, [{ $match: tabQueries[k] }, { $count: "n" }]])) },
  ]);
  const counts = Object.fromEntries(tabs.map((k) => [k, facet?.[k]?.[0]?.n || 0]));

  const rel = await loadGmvRelations(rows, admin);

  const items = rows.map((order) => {
    const pb = order.paymentBreakdown || {};
    const orderKey = String(order._id);
    const store = rel.stores.get(String(order.seller?._id || order.seller || ""));
    const sellerAccount = store ? rel.sellers.get(String(store.ownerId || "")) : null;
    const coupon = rel.coupons.get(String(order.couponId || ""));
    const complaint = rel.complaints.get(String(order.complaintRef || ""));
    const invoice = rel.invoices.get(orderKey);
    const creditNote = rel.creditNotes.get(orderKey);
    const payment = rel.payments.get(orderKey);
    const settlement = order.sellerSettlement || {};
    const rider = admin ? rel.riders.get(String(order.deliveryBoy || "")) : null;

    // One order can span several HSN codes; list the distinct ones so a
    // single row still tells the accountant what was actually sold.
    const hsnCodes = [
      ...new Set(
        (pb.lineItems || [])
          .map((l) => l.hsnCode || rel.products.get(String(l.productId))?.hsnCode || "")
          .filter(Boolean),
      ),
    ];

    return {
      orderId: order.shortOrderId || String(order._id),
      date: order.createdAt,
      deliveryDate: order.deliveredAt || null,
      seller: order.seller?.shopName || "—",
      sellerContact: sellerAccount?.name || "—",
      businessMode: sellerAccount?.businessModel
        ? sellerAccount.businessModel === "commission"
          ? "Commission"
          : "Subscription"
        : "—",
      sellerGstin: store?.gstNumber || invoice?.billedFrom?.gstin || "—",
      customer: order.customer?.name || "—",
      product: order.items?.[0]?.name
        ? order.items.length > 1
          ? `${order.items[0].name} +${order.items.length - 1} more`
          : order.items[0].name
        : "—",
      hsn: hsnCodes.join(", ") || "—",
      // No separate place-of-supply field exists; for GST it IS the
      // customer's state, with the jurisdiction the order was taxed under.
      placeOfSupply: order.address?.state
        ? pb.taxJurisdiction === "inter_state"
          ? `${order.address.state} (inter-state)`
          : order.address.state
        : "—",
      deliveryType: DELIVERY_TYPE_LABEL[order.fulfillmentMethod] || DELIVERY_TYPE_LABEL[order.logisticsMode] || "—",
      taxable: roundCurrency(pb.productSubtotal || 0),
      gst: roundCurrency((pb.cgstTotal || 0) + (pb.sgstTotal || 0) + (pb.igstTotal || 0)),
      cgst: roundCurrency(pb.cgstTotal || 0),
      sgst: roundCurrency(pb.sgstTotal || 0),
      igst: roundCurrency(pb.igstTotal || 0),
      delivery: roundCurrency(pb.deliveryFeeCharged || 0),
      weather: roundCurrency(pb.weatherSurchargeAmount || 0),
      packing: roundCurrency(pb.packingFeeCharged || pb.productPackagingChargeAmount || 0),
      handling: roundCurrency(pb.handlingFeeCharged || 0),
      // "Misc" is the admin's configurable extra-charge bucket; "Other" is
      // the odd-hour surcharge — the only remaining customer-facing charge.
      misc: roundCurrency(pb.extraChargesTotal || 0),
      other: roundCurrency(pb.oddHourSurchargeAmount || 0),
      platform: roundCurrency(pb.customerSurchargeAmount || 0),
      commission: roundCurrency(pb.adminProductCommissionTotal || 0),
      deliveryCost: roundCurrency(pb.riderPayoutTotal || 0),
      // A free-delivery coupon skips the fee calculation entirely, so the
      // waived rupee amount is never stored — flag it instead of inventing one.
      deliveryDiscount: order.freeDeliveryApplied ? "Free delivery" : "—",
      couponCode: order.couponCode || "—",
      couponType: coupon ? coupon.discountType === "free_delivery" ? "Delivery" : "Product" : "—",
      couponValue: roundCurrency(pb.discountTotal || 0),
      complaintId: complaint?.complaintId || "—",
      complaintType: complaint ? rel.complaintReasons.get(String(order.complaintRef)) || "—" : "—",
      complaintAmount: roundCurrency(complaint?.amount || 0),
      sellerSettlement: roundCurrency(settlement.settledAmount || settlement.quotedAmount || 0),
      settlementUtr: settlement.utr || "—",
      settlementDate: settlement.paidAt || null,
      invoiceNo: invoice?.invoiceNumber || "—",
      invoiceUrl: invoice?.pdfPublicId ? getSignedLocalUrl(invoice.pdfPublicId) : invoice?.pdfUrl || "",
      creditNoteNo: creditNote?.creditNoteId || "—",
      paymentId: payment?.gatewayPaymentId || "—",
      gross: roundCurrency(pb.grandTotal || 0),
      refund: roundCurrency(order.returnRefundAmount || 0),
      net: roundCurrency(
        (pb.grandTotal || 0) -
        (pb.sellerPayoutTotal || 0) -
        (pb.riderPayoutTotal || 0) -
        (order.returnRefundAmount || 0),
      ),
      status: order.status,
      paymentMode: order.paymentMode,
      ...(admin
        ? {
            customerArea: [order.address?.address, order.address?.city].filter(Boolean).join(", ") || "—",
            shopAddress: [store?.address, store?.city, store?.pincode].filter(Boolean).join(", ") || "—",
            shopApproval: SHOP_APPROVAL[order.workflowStatus] || "Approved",
            distanceKm: Number(order.distanceSnapshot?.distanceKmRounded ?? pb.distanceKmRounded ?? 0),
            driverName: rider?.name || "—",
            driverPhone: rider?.phone || "—",
            logisticsProgress: LOGISTICS_PROGRESS[order.workflowStatus] || "—",
            deliveryMargin: roundCurrency(pb.platformLogisticsMargin || 0),
            // Product margin IS the admin product commission in this system —
            // one stored number, shown under both of the reference's labels.
            productMargin: roundCurrency(pb.adminProductCommissionTotal || 0),
            totalMargin: roundCurrency(pb.platformTotalEarning || 0),
          }
        : {}),
    };
  });

  return {
    items,
    total,
    counts,
    tabs,
    page: Math.max(Number(page) || 1, 1),
    totalPages: Math.max(Math.ceil(total / pageSize), 1),
  };
}
