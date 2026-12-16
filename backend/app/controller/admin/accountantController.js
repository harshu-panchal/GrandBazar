import handleResponse from "../../utils/helper.js";
import { getAccountantOverview, getOrdersGmv } from "../../services/finance/accountantService.js";
import { buildExcelBuffer } from "../../utils/excelExport.js";

export const getAccountantOverviewController = async (req, res) => {
  try {
    const { from, to } = req.query;
    const result = await getAccountantOverview({ from, to });
    return handleResponse(res, 200, "Accountant overview fetched successfully", result);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getOrdersGmvController = async (req, res) => {
  try {
    const admin = isOwner(req);
    const filters = pickFilters(req.query, GMV_FILTER_KEYS);
    // Margin is admin-only, so filtering by it has to be too.
    if (!admin) { delete filters.minMargin; delete filters.maxMargin; }
    const result = await getOrdersGmv({ ...filters, tab: req.query.tab, page: req.query.page, limit: req.query.limit, admin });
    return handleResponse(res, 200, "Orders/GMV fetched successfully", result);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

// Only the filter-bar keys are forwarded; anything else in the query string
// is ignored rather than reaching the Mongo query.
const GMV_FILTER_KEYS = [
  "search", "city", "product", "sellerId", "status", "deliveryType",
  "businessMode", "couponType", "complaint", "settlement", "from", "to",
  "minAmount", "maxAmount", "minMargin", "maxMargin",
];
const pickFilters = (query, keys) =>
  Object.fromEntries(keys.filter((k) => query[k] !== undefined && query[k] !== "").map((k) => [k, query[k]]));

// Margin and the logistics columns are admin-only (BRD Guiding Principle #2).
const isOwner = (req) => req.user?.role === "admin" || req.user?.role === "superadmin";

const ADMIN_GMV_COLUMNS = [
  { header: "Customer Area", key: "customerArea", width: 28 },
  { header: "Shop Address", key: "shopAddress", width: 28 },
  { header: "Shop Approval", key: "shopApproval", width: 16 },
  { header: "Distance (km)", key: "distanceKm", width: 12 },
  { header: "Driver Name", key: "driverName", width: 18 },
  { header: "Driver Contact", key: "driverPhone", width: 16 },
  { header: "Logistics Progress", key: "logisticsProgress", width: 20 },
  { header: "Delivery Margin", key: "deliveryMargin", width: 14 },
  { header: "Product Margin", key: "productMargin", width: 14 },
  { header: "Total Margin", key: "totalMargin", width: 14 },
];

const ORDERS_GMV_COLUMNS = [
  { header: "Order ID", key: "orderId", width: 16 },
  { header: "Order Date Time", key: "date", width: 18 },
  { header: "Delivery Date Time", key: "deliveryDate", width: 18 },
  { header: "Shop Name", key: "seller", width: 20 },
  { header: "Seller", key: "sellerContact", width: 18 },
  { header: "Business Mode", key: "businessMode", width: 14 },
  { header: "Seller GSTIN", key: "sellerGstin", width: 18 },
  { header: "Customer", key: "customer", width: 20 },
  { header: "Products", key: "product", width: 28 },
  { header: "HSN Code", key: "hsn", width: 14 },
  { header: "Place of Supply", key: "placeOfSupply", width: 20 },
  { header: "Current Status", key: "status", width: 16 },
  { header: "Delivery Type", key: "deliveryType", width: 18 },
  { header: "Item Amount", key: "taxable", width: 12 },
  { header: "GST", key: "gst", width: 10 },
  { header: "CGST", key: "cgst", width: 10 },
  { header: "SGST", key: "sgst", width: 10 },
  { header: "IGST", key: "igst", width: 10 },
  { header: "Delivery Charge", key: "delivery", width: 14 },
  { header: "Delivery Cost", key: "deliveryCost", width: 14 },
  { header: "Delivery Discount", key: "deliveryDiscount", width: 16 },
  { header: "Weather Surcharge", key: "weather", width: 16 },
  { header: "Packing Charge", key: "packing", width: 14 },
  { header: "Handling Fee", key: "handling", width: 14 },
  { header: "Misc Charge", key: "misc", width: 12 },
  { header: "Other Charge", key: "other", width: 12 },
  { header: "Platform Charge", key: "platform", width: 14 },
  { header: "Admin Commission", key: "commission", width: 16 },
  { header: "Coupon Code", key: "couponCode", width: 14 },
  { header: "Coupon Type", key: "couponType", width: 12 },
  { header: "Coupon Value", key: "couponValue", width: 12 },
  { header: "Complaint ID", key: "complaintId", width: 14 },
  { header: "Complaint Type", key: "complaintType", width: 16 },
  { header: "Complaint Amount", key: "complaintAmount", width: 16 },
  { header: "Invoice No", key: "invoiceNo", width: 18 },
  { header: "Credit Note No", key: "creditNoteNo", width: 18 },
  { header: "Payment ID", key: "paymentId", width: 22 },
  { header: "Seller Settlement", key: "sellerSettlement", width: 16 },
  { header: "Settlement UTR", key: "settlementUtr", width: 20 },
  { header: "Settlement Date", key: "settlementDate", width: 16 },
  { header: "Invoice Amount", key: "gross", width: 14 },
  { header: "Refund", key: "refund", width: 10 },
  { header: "Net", key: "net", width: 12 },
];

// `requested` is the column picker's "key,key,…", in screen order. It can only
// narrow `allowed`, so it can't reach a column this role may not see.
export const pickColumns = (requested, allowed) => {
  const byKey = new Map(allowed.map((c) => [c.key, c]));
  const picked = String(requested || "").split(",").map((key) => byKey.get(key)).filter(Boolean);
  return picked.length ? picked : allowed;
};

export const exportOrdersGmvController = async (req, res) => {
  try {
    const admin = isOwner(req);
    const filters = pickFilters(req.query, GMV_FILTER_KEYS);
    if (!admin) { delete filters.minMargin; delete filters.maxMargin; }
    // The export covers every filtered row, not just the page on screen.
    const { items } = await getOrdersGmv({ ...filters, tab: req.query.tab, page: 1, limit: 10000, admin });
    const asDate = (value) => (value ? new Date(value).toLocaleString("en-IN") : "—");
    const rows = items.map((row) => ({
      ...row,
      date: asDate(row.date),
      deliveryDate: asDate(row.deliveryDate),
      settlementDate: asDate(row.settlementDate),
    }));
    const buffer = await buildExcelBuffer({
      sheetName: "Orders-GMV",
      columns: pickColumns(req.query.columns, admin ? [...ORDERS_GMV_COLUMNS, ...ADMIN_GMV_COLUMNS] : ORDERS_GMV_COLUMNS),
      rows,
    });

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="orders-gmv.xlsx"');
    return res.send(buffer);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
