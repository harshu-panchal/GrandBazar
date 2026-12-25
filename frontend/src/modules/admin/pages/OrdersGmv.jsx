import React, { useEffect, useMemo, useState, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import PageHeader from "@shared/components/ui/PageHeader";
import Pagination from "@shared/components/ui/Pagination";
import { HiOutlineArrowDownTray } from "react-icons/hi2";
import { toast } from "sonner";
import { useAuth } from "@core/context/AuthContext";
import { adminApi } from "../services/adminApi";
import useExportBlob from "@shared/hooks/useExportBlob";
import ColumnPicker, { useVisibleColumns } from "@shared/components/ui/ColumnPicker";
import MaximizeToggle from "@shared/components/ui/MaximizeToggle";
import OrderDetailDrawer from "@shared/components/ui/OrderDetailDrawer";
import TableFilters from "@shared/components/ui/TableFilters";
import {
  DELIVERY_TYPE_OPTIONS,
  BUSINESS_MODE_OPTIONS,
  COUPON_TYPE_OPTIONS,
  COMPLAINT_OPTIONS,
  QUICK_TAB_LABEL,
  SETTLEMENT_OPTIONS,
} from "@shared/constants/orderFilterOptions";
import { chainWheelToPage } from "@shared/utils/scrollChain";

const formatMoney = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_OPTIONS = [
  { value: "delivered", label: "Delivered" },
  { value: "out_for_delivery", label: "Out for delivery" },
  { value: "handed_over_to_logistics", label: "Handed over to logistics" },
  { value: "cancelled", label: "Cancelled" },
  { value: "returned", label: "Returned" },
];

const STATUS_BADGE_VARIANT = {
  delivered: "success",
  out_for_delivery: "info",
  handed_over_to_logistics: "info",
  cancelled: "error",
  returned: "warning",
};

const formatDateTime = (value) =>
  value ? new Date(value).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }) : "—";
const text = (value) => (value === null || value === undefined || value === "" ? "—" : value);

// Every field the reference's Accountant role shows, as one spec the header,
// the body and the column picker all read from. `m` marks a money column
// (right-aligned, rupee-formatted). TCS, TDS, Razorpay Settled, Razorpay Fee
// and GST on Fee are deliberately absent: nothing in this system records
// them per order (no TDS field at all, and no Razorpay settlement ingestion),
// so there is no honest value to put in those columns.
const GMV_COLUMNS = [
  { key: "orderId", label: "Order ID", locked: true }, // rendered as the drawer trigger
  { key: "date", label: "Order Date Time", cell: (r) => <span className="text-slate-500">{formatDateTime(r.date)}</span> },
  { key: "deliveryDate", label: "Delivery Date Time", defaultOn: false, cell: (r) => <span className="text-slate-500">{formatDateTime(r.deliveryDate)}</span> },
  { key: "seller", label: "Shop Name", clamp: true, cell: (r) => text(r.seller) },
  { key: "sellerContact", label: "Seller", defaultOn: false, clamp: true, cell: (r) => text(r.sellerContact) },
  { key: "businessMode", label: "Business Mode", defaultOn: false, cell: (r) => text(r.businessMode) },
  { key: "shopAddress", label: "Shop Address", admin: true, defaultOn: false, clamp: true, cell: (r) => text(r.shopAddress) },
  { key: "sellerGstin", label: "Seller GSTIN", defaultOn: false, cell: (r) => <span className="font-mono text-xs">{text(r.sellerGstin)}</span> },
  { key: "customer", label: "Customer", clamp: true, cell: (r) => text(r.customer) },
  { key: "customerArea", label: "Customer Area", admin: true, defaultOn: false, clamp: true, cell: (r) => text(r.customerArea) },
  { key: "product", label: "Products", clamp: true, cell: (r) => text(r.product) },
  { key: "hsn", label: "HSN Code", defaultOn: false, clamp: true, cell: (r) => <span className="font-mono text-xs">{text(r.hsn)}</span> },
  { key: "placeOfSupply", label: "Place of Supply", defaultOn: false, clamp: true, cell: (r) => text(r.placeOfSupply) },
  {
    key: "status",
    label: "Current Status",
    cell: (r) => (
      <Badge variant={STATUS_BADGE_VARIANT[r.status] || "gray"}>{String(r.status || "—").replace(/_/g, " ")}</Badge>
    ),
  },
  { key: "shopApproval", label: "Shop Approval", admin: true, defaultOn: false, cell: (r) => text(r.shopApproval) },
  { key: "deliveryType", label: "Delivery Type", defaultOn: false, cell: (r) => text(r.deliveryType) },
  { key: "distanceKm", label: "Distance (km)", admin: true, defaultOn: false, cell: (r) => (r.distanceKm ? `${r.distanceKm} km` : "—") },
  { key: "driverName", label: "Driver Name", admin: true, defaultOn: false, cell: (r) => text(r.driverName) },
  { key: "driverPhone", label: "Driver Contact", admin: true, defaultOn: false, cell: (r) => text(r.driverPhone) },
  { key: "logisticsProgress", label: "Logistics Progress", admin: true, defaultOn: false, cell: (r) => text(r.logisticsProgress) },
  { key: "taxable", label: "Item Amount", m: true },
  { key: "gst", label: "GST", m: true },
  { key: "cgst", label: "CGST", m: true, defaultOn: false },
  { key: "sgst", label: "SGST", m: true, defaultOn: false },
  { key: "igst", label: "IGST", m: true, defaultOn: false },
  { key: "delivery", label: "Delivery Charge", m: true },
  { key: "deliveryCost", label: "Delivery Cost", m: true, defaultOn: true },
  { key: "deliveryDiscount", label: "Delivery Discount", defaultOn: false, cell: (r) => text(r.deliveryDiscount) },
  { key: "weather", label: "Weather Surcharge", m: true },
  { key: "packing", label: "Packing Charge", m: true },
  { key: "handling", label: "Handling Fee", m: true, defaultOn: true },
  { key: "misc", label: "Misc Charge", m: true, defaultOn: false },
  { key: "other", label: "Other Charge", m: true, defaultOn: false },
  { key: "platform", label: "Platform Charge", m: true, defaultOn: true },
  { key: "commission", label: "Admin Commission", m: true, defaultOn: true },
  { key: "couponCode", label: "Coupon Code", defaultOn: false, cell: (r) => text(r.couponCode) },
  { key: "couponType", label: "Coupon Type", defaultOn: false, cell: (r) => text(r.couponType) },
  { key: "couponValue", label: "Coupon Value", m: true, defaultOn: false },
  { key: "complaintId", label: "Complaint ID", defaultOn: false, cell: (r) => text(r.complaintId) },
  { key: "complaintType", label: "Complaint Type", defaultOn: false, clamp: true, cell: (r) => String(r.complaintType || "—").replace(/_/g, " ") },
  { key: "complaintAmount", label: "Complaint Amount", m: true, defaultOn: false },
  {
    key: "invoiceNo",
    label: "Invoice No",
    defaultOn: false,
    cell: (r) =>
      r.invoiceUrl ? (
        <a href={r.invoiceUrl} target="_blank" rel="noreferrer" className="text-brand-600 underline underline-offset-2">
          {text(r.invoiceNo)}
        </a>
      ) : (
        text(r.invoiceNo)
      ),
  },
  { key: "creditNoteNo", label: "Credit Note No", defaultOn: false, cell: (r) => text(r.creditNoteNo) },
  { key: "paymentId", label: "Payment ID", defaultOn: false, cell: (r) => <span className="font-mono text-xs">{text(r.paymentId)}</span> },
  { key: "sellerSettlement", label: "Seller Settlement", m: true, defaultOn: false },
  { key: "settlementUtr", label: "Settlement UTR", defaultOn: false, cell: (r) => <span className="font-mono text-xs">{text(r.settlementUtr)}</span> },
  { key: "settlementDate", label: "Settlement Date", defaultOn: false, cell: (r) => <span className="text-slate-500">{formatDateTime(r.settlementDate)}</span> },
  // The admin's own numbers: what the platform earned on this order.
  { key: "deliveryMargin", label: "Delivery Margin", m: true, admin: true },
  { key: "productMargin", label: "Product Margin", m: true, admin: true },
  { key: "totalMargin", label: "Total Margin", m: true, admin: true },
  { key: "gross", label: "Invoice Amount", m: true, cell: (r) => <span className="font-medium">{formatMoney(r.gross)}</span> },
  { key: "refund", label: "Refund", m: true, cell: (r) => <span className="text-red-600">{r.refund ? formatMoney(r.refund) : "—"}</span> },
  { key: "net", label: "Net", m: true, cell: (r) => <span className="font-semibold">{formatMoney(r.net)}</span> },
];

const renderGmvValue = (c, row) =>
  c.cell ? c.cell(row) : c.m ? formatMoney(row[c.key]) : text(row[c.key]);

// Order-level GMV ledger for the accountant: taxable value, GST and every
// customer-facing charge broken out per order, with a gross/refund/net
// column — the "Orders / GMV" module from the reference mock.
const OrdersGmv = () => {
  const [searchParams] = useSearchParams();
  const initialSearch = searchParams.get("search") || "";
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [sellers, setSellers] = useState([]);
  const [filters, setFilters] = useState(() => (initialSearch ? { search: initialSearch } : {}));
  const [detail, setDetail] = useState(null);
  const [maximized, setMaximized] = useState(false);
  // The mock's quick-tab row. The API decides which tabs this role gets.
  const [tab, setTab] = useState("all");
  const [tabs, setTabs] = useState([]);
  const [tabCounts, setTabCounts] = useState({});
  const { user } = useAuth();
  // Margin and logistics columns are admin-only, and the API only sends
  // them to an admin token — the filter here just keeps the picker honest.
  const isOwner = ["admin", "superadmin"].includes(user?.adminRole ?? user?.role);
  const columns = useMemo(() => GMV_COLUMNS.filter((c) => isOwner || !c.admin), [isOwner]);
  // The mock's filter bar. Pincode is absent: orders store no pincode field,
  // it is part of the free-text address (the search box reaches it).
  const filterSpec = useMemo(
    () => [
      { key: "sellerId", label: "Shop", type: "select", options: sellers.map((s) => ({ value: s._id, label: s.shopName })) },
      { key: "status", label: "Status", type: "select", options: STATUS_OPTIONS },
      { key: "deliveryType", label: "Delivery type", type: "select", options: DELIVERY_TYPE_OPTIONS },
      { key: "businessMode", label: "Business mode", type: "select", options: BUSINESS_MODE_OPTIONS },
      { key: "couponType", label: "Coupon type", type: "select", options: COUPON_TYPE_OPTIONS },
      { key: "complaint", label: "Complaint", type: "select", options: COMPLAINT_OPTIONS },
      { key: "settlement", label: "Settlement", type: "select", options: SETTLEMENT_OPTIONS },
      { key: "city", label: "City", type: "text" },
      { key: "product", label: "Product", type: "text" },
      { key: "from", label: "From", type: "date" },
      { key: "to", label: "To", type: "date" },
      { key: "minAmount", label: "Min amount", type: "number" },
      { key: "maxAmount", label: "Max amount", type: "number" },
      // Margin is admin-only data, so is filtering by it.
      ...(isOwner
        ? [
            { key: "minMargin", label: "Min margin", type: "number" },
            { key: "maxMargin", label: "Max margin", type: "number" },
          ]
        : []),
    ],
    [sellers, isOwner],
  );
  const { exportBlob, isExporting } = useExportBlob();
  const { visible, shown, toggle, showAll, reset } = useVisibleColumns("zinto.gmv.columns", columns);

  const fetchData = useCallback(async (requestedPage = 1) => {
    setLoading(true);
    try {
      const res = await adminApi.getOrdersGmv({ ...filters, tab, page: requestedPage, limit: pageSize });
      if (res?.data?.success) {
        const result = res.data.result || {};
        setItems(result.items || []);
        setTotal(result.total || 0);
        setTotalPages(result.totalPages || 1);
        setPage(result.page || requestedPage);
        setTabs(result.tabs || []);
        setTabCounts(result.counts || {});
      }
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to load orders/GMV report");
    } finally {
      setLoading(false);
    }
  }, [pageSize, filters, tab]);

  useEffect(() => {
    fetchData(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageSize, filters, tab]);

  useEffect(() => {
    // getSellers() returns every verified/active/approved store, no params needed.
    adminApi
      .getSellers()
      .then((res) => {
        const list = res?.data?.results || res?.data?.result || [];
        setSellers(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        // Filter dropdown is a convenience — a failed fetch (e.g. an accountant
        // role without the "sellers" permission) just leaves "All sellers".
      });
  }, []);

  const handleExport = () => {
    exportBlob(
      () => adminApi.exportOrdersGmv({ ...filters, tab, columns: columns.map((c) => c.key).join(",") }),
      `orders-gmv_${new Date().toISOString().slice(0, 10)}.xlsx`,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Orders / GMV"
        description={
          isOwner
            ? "Every order field on one screen — charges, tax, logistics and platform margin. Use Columns to pick what you see."
            : "Seller money (GMV) at the order level — taxable value, GST and every charge, with gross/refund/net."
        }
        badge={<Badge variant="info">{isOwner ? "Admin" : "Accountant"}</Badge>}
        actions={
          <button
            onClick={handleExport}
            disabled={isExporting}
            className="flex items-center gap-2 px-3 py-2 bg-brand-600 text-white rounded-xl text-sm font-medium disabled:opacity-50"
          >
            <HiOutlineArrowDownTray className="w-4 h-4" />
            {isExporting ? "Exporting…" : "Export Excel"}
          </button>
        }
      />

      {/* Filters stay with the table when maximized, so the exit button is reachable. */}
      <div className={maximized ? "ztable-max p-4 space-y-4" : "space-y-6"}>
      <div className="flex flex-wrap gap-1.5">
        {tabs.map((key) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              tab === key ? "bg-primary-600 border-primary-600 text-white" : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
            }`}
          >
            {QUICK_TAB_LABEL[key] || key} ({tabCounts[key] ?? 0})
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0">
          <TableFilters
            spec={filterSpec}
            values={filters}
            onChange={setFilters}
            searchPlaceholder="Search, e.g. W9G4* or Indore"
          />
        </div>
        <ColumnPicker columns={columns} shown={shown} onToggle={toggle} onShowAll={showAll} onReset={reset} />
        <MaximizeToggle on={maximized} onToggle={setMaximized} />
      </div>

      <Card className={`border-none shadow-sm ${maximized ? "ztable-max-body" : ""}`} contentClassName={maximized ? "ztable-max-body" : undefined}>
        <div className="ztable-wrap" data-lenis-prevent onWheel={chainWheelToPage}>
          <table className="ztable">
            <thead>
              <tr>
                {visible.map((c) => (
                  <th key={c.key} className={c.m ? "n" : ""}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={visible.length} className="py-8 text-center text-slate-400">Loading…</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={visible.length} className="py-8 text-center text-slate-400">No orders match these filters.</td></tr>
              ) : (
                items.map((row) => (
                  <tr
                    key={row.orderId}
                    onClick={() => setDetail(row)}
                    className="cursor-pointer hover:bg-slate-50/70"
                  >
                    {visible.map((c) => (
                      <td key={c.key} className={c.m ? `n${Number(row[c.key]) < 0 ? " neg" : ""}` : ""}>
                        {c.key === "orderId" ? (
                          <button type="button" onClick={(e) => { e.stopPropagation(); setDetail(row); }} className="zlink">
                            {row.orderId}
                          </button>
                        ) : c.clamp ? (
                          // Free text of unbounded length — clip to one line
                          // so one long name can't stretch the row.
                          <div className="max-w-56 truncate" title={row[c.key] || ""}>
                            {renderGmvValue(c, row)}
                          </div>
                        ) : (
                          renderGmvValue(c, row)
                        )}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
            {items.length > 0 && !loading && (
              <tfoot>
                <tr>
                  {visible.map((c, i) => (
                    <td key={c.key} className={c.m ? "n" : ""}>
                      {c.m ? formatMoney(items.reduce((sum, r) => sum + Number(r[c.key] || 0), 0)) : i === 0 ? "Total (page)" : ""}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <div className="px-4 py-3 border-t border-gray-100">
          <Pagination
            page={page}
            totalPages={totalPages}
            total={total}
            pageSize={pageSize}
            onPageChange={(p) => fetchData(p)}
            onPageSizeChange={setPageSize}
          />
        </div>
      </Card>
      </div>

      {detail && (
        <OrderDetailDrawer
          title={detail.orderId}
          subtitle={detail.product}
          orderId={detail.orderId}
          onClose={() => setDetail(null)}
          // Every field of the row, not just the visible columns — the
          // panel is how an accountant sees what the picker hides.
          fields={columns.filter((c) => c.key !== "orderId" && c.key !== "product").map((c) => ({
            label: c.label,
            money: c.m,
            value: renderGmvValue(c, detail),
          }))}
        />
      )}
    </div>
  );
};

export default OrdersGmv;
