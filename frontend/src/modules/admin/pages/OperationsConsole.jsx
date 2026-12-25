import React, { useEffect, useState, useCallback, useMemo, useRef, Suspense } from "react";
import GuestCourierPhoneLookup from "../components/GuestCourierPhoneLookup";
import DeliveryTimerEditor from "@/shared/components/order/DeliveryTimerEditor";
import OrderTimerChip from "@/shared/components/order/OrderTimerChip";
import { Link } from "react-router-dom";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import Modal from "@shared/components/ui/Modal";
import PageHeader from "@shared/components/ui/PageHeader";
import Pagination from "@shared/components/ui/Pagination";
import StatCard from "@shared/components/ui/StatCard";

const OrderDetail = React.lazy(() => import("./OrderDetail"));
import {
  HiOutlineShoppingCart,
  HiOutlineTruck,
  HiOutlineClipboardDocumentCheck,
  HiOutlineBanknotes,
  HiOutlineClock,
  HiOutlineExclamationTriangle,
  HiOutlinePhone,
  HiOutlinePhoneArrowUpRight,
  HiOutlineCheckCircle,
  HiOutlineCheckBadge,
  HiOutlinePaperAirplane,
  HiOutlineArrowRight,
  HiOutlineEye,
  HiOutlineXMark,
  HiOutlineChatBubbleLeftEllipsis,
  HiOutlineSquares2X2,
} from "react-icons/hi2";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@core/context/AuthContext";
import { adminApi } from "../services/adminApi";
import { formatOrderId } from "@/shared/utils/orderId";
import ColumnPicker, { useVisibleColumns } from "@shared/components/ui/ColumnPicker";
import MaximizeToggle from "@shared/components/ui/MaximizeToggle";
import OrderDetailDrawer from "@shared/components/ui/OrderDetailDrawer";
import { chainWheelToPage } from "@shared/utils/scrollChain";
import TableFilters from "@shared/components/ui/TableFilters";
import { DELIVERY_TYPE_OPTIONS, COMPLAINT_OPTIONS } from "@shared/constants/orderFilterOptions";

const formatMoney = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatTime = (value) =>
  value ? new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
const formatAge = (minutes) => {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
};

const STATUS_LABELS = {
  CREATED: "Created",
  SELLER_PENDING: "Awaiting seller",
  SELLER_ACCEPTED: "Seller accepted",
  SCHEDULED_HOLD: "Scheduled",
  AWAITING_EXTRA_PAYMENT: "Awaiting payment",
  DELIVERY_SEARCH: "Finding rider",
  EXTERNAL_LOGISTICS_PENDING: "Seller delivery",
  DELIVERY_ASSIGNED: "Rider assigned",
  PICKUP_READY: "Ready for pickup",
  HANDED_OVER_TO_LOGISTICS: "Picked up",
  CUSTOMER_PICKUP_READY: "Ready for pickup",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  DISPUTED: "Disputed",
  CANCELLED: "Cancelled",
};
const STATUS_BADGE_VARIANT = {
  DELIVERED: "success",
  CANCELLED: "error",
  DISPUTED: "error",
  OUT_FOR_DELIVERY: "info",
  DELIVERY_ASSIGNED: "info",
  HANDED_OVER_TO_LOGISTICS: "info",
};
const ORDER_TABS = [
  { key: "all", label: "All" },
  { key: "seller_pending", label: "Seller Pending" },
  { key: "in_fulfillment", label: "In Fulfillment" },
  { key: "out_for_delivery", label: "Out for Delivery" },
  { key: "delayed", label: "Delayed" },
  { key: "cancelled", label: "Cancelled" },
  { key: "completed", label: "Completed" },
  // The mock's operator tabs that the workflow states above don't cover.
  { key: "today", label: "Today" },
  { key: "pending_approval", label: "Pending Approval" },
  { key: "rider_unassigned", label: "Rider Not Assigned" },
  { key: "open_complaints", label: "Open Complaints" },
];

// assignOrderToRider (adminAssignRiderAtomic) succeeds on confirmed and any
// post-confirm non-terminal status when no rider is assigned yet — operators
// don't have to wait for seller manual acceptance or the search window. Keep
// this in sync with RIDER_ASSIGNABLE_STATUSES in orderWorkflowService.js.
const RIDER_BOOKABLE_STATUSES = [
  "SELLER_ACCEPTED",
  "SCHEDULED_HOLD",
  "AWAITING_EXTRA_PAYMENT",
  "DELIVERY_SEARCH",
  "EXTERNAL_LOGISTICS_PENDING",
  "DELIVERY_ASSIGNED",
  "PICKUP_READY",
  "HANDED_OVER_TO_LOGISTICS",
  "CUSTOMER_PICKUP_READY",
  "OUT_FOR_DELIVERY",
];
const RIDER_BOOKABLE_LEGACY_STATUSES = [
  "confirmed",
  "awaiting_extra_payment",
  "packed",
  "handed_over_to_logistics",
  "ready_for_pickup",
  "out_for_delivery",
];
const OPERATOR_ROLE_NAMES = ["operator_l1", "operator_l2", "operator_l3", "operator_l4"];

// One outlined green button for every row action: the colour said nothing
// (each action had its own), and an icon + a quiet outline reads better in a
// line of eight than eight solid blocks of colour.
const ROW_BUTTON =
  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-white " +
  "text-xs font-semibold whitespace-nowrap text-emerald-700 transition-colors " +
  "hover:bg-emerald-50 hover:border-emerald-300";
const ROW_ICON = "w-4 h-4 shrink-0";
// Status tags are plain dot + text so they don't read as buttons.
const STATUS_TAG = "border-0 !bg-transparent px-0 gap-1.5 text-xs before:size-1.5 before:rounded-full before:bg-current";
// Row actions always render (so operators can see every action that exists),
// but show as disabled and explain why via toast on click instead of
// vanishing, when the action doesn't apply yet.
function ActionButton({ enabled, disabledReason, onClick, className, children }) {
  if (enabled) {
    return <button onClick={onClick} className={className}>{children}</button>;
  }
  return (
    <button
      type="button"
      onClick={() => toast.error(disabledReason)}
      className={cn(className, "bg-slate-50 border-slate-200 text-slate-400 shadow-none cursor-not-allowed hover:bg-slate-50 hover:border-slate-200")}
      title={disabledReason}
    >
      {children}
    </button>
  );
}
const NO_PERMISSION_REASON = "You don't have permission for this action";
function Field({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
const formatDateTime = (value) =>
  value ? new Date(value).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }) : "—";

// Every field the reference's Operator role shows. Commission, margin and
// settlement columns are absent on purpose: BRD Guiding Principle #2 keeps
// profit-and-loss admin-only, and orderMaskingService strips those fields
// from any operations.* token server-side anyway. Customer area and shop
// address come through the same masking, so an operator sees them only
// inside an open RevealWindow.
const OPS_COLUMNS = [
  { key: "order", label: "Order ID", locked: true },
  { key: "placedAt", label: "Order Date Time" },
  { key: "customerName", label: "Customer Name" },
  { key: "customerArea", label: "Customer Area", defaultOn: false, clamp: true },
  { key: "products", label: "Products" },
  { key: "deliveredAt", label: "Delivery Date Time", defaultOn: false },
  { key: "sellerContact", label: "Seller", defaultOn: false },
  { key: "sellerName", label: "Shop Name" },
  { key: "shopAddress", label: "Shop Address", defaultOn: false, clamp: true },
  { key: "value", label: "Invoice Amount", m: true },
  { key: "workflowStatus", label: "Current Status" },
  { key: "shopApproval", label: "Shop Approval", defaultOn: false },
  { key: "deliveryType", label: "Delivery Type", defaultOn: false },
  { key: "distanceKm", label: "Distance (km)", defaultOn: false },
  { key: "driverName", label: "Driver Name", defaultOn: false },
  { key: "driverPhone", label: "Driver Contact", defaultOn: false },
  { key: "logisticsProgress", label: "Logistics Progress", defaultOn: false },
  { key: "complaintId", label: "Complaint ID", defaultOn: false },
  { key: "complaintType", label: "Complaint Type", defaultOn: false },
  { key: "acknowledgedBy", label: "Acknowledged" },
  { key: "ageMinutes", label: "Received" },
];

function renderOpsCell(key, o) {
  switch (key) {
    case "order":
      return `#${formatOrderId({ shortOrderId: o.shortOrderId, orderId: o.orderId })}`;
    case "placedAt":
      return formatDateTime(o.placedAt);
    case "deliveredAt": {
      // Delivered: the actual time. Otherwise the promised deadline + live countdown.
      if (o.deliveredAt) return formatDateTime(o.deliveredAt);
      const t = o.deliveryTimer;
      if (!t?.limitHours || o.workflowStatus === "CANCELLED") return "—";
      return (
        <div className="flex flex-col items-start gap-1">
          <span>{t.deadlineAt ? formatDateTime(t.deadlineAt) : "Starts on seller accept"}</span>
          <OrderTimerChip order={o} />
        </div>
      );
    }
    case "value":
      return formatMoney(o.value);
    case "distanceKm":
      return o.distanceKm ? `${o.distanceKm} km` : "—";
    case "workflowStatus":
      return (
        <Badge className={STATUS_TAG} variant={STATUS_BADGE_VARIANT[o.workflowStatus] || "gray"}>
          {STATUS_LABELS[o.workflowStatus] || o.workflowStatus}
        </Badge>
      );
    case "acknowledgedBy":
      return o.acknowledgedBy ? (
        <Badge className={STATUS_TAG} variant="success">Acknowledged</Badge>
      ) : (
        <Badge className={STATUS_TAG} variant="warning">Not yet</Badge>
      );
    case "ageMinutes":
      return formatAge(o.ageMinutes);
    case "complaintType":
      return String(o.complaintType || "—").replace(/_/g, " ");
    default: {
      const value = o[key];
      return value === null || value === undefined || value === "" ? "—" : value;
    }
  }
}

// Fixed checklist items (not admin-configurable — nobody asked for that).
const CHECKLIST_GROUPS = {
  "Start of day": ["WhatsApp login by 8:00 AM", "Read handover notes", "Call sellers for product availability", "Check carry-forward orders"],
  "End of day": ["Send daily handover email", "Fill Daily Work Status Report", "Review My Activity", "WhatsApp logout by 7:00 PM"],
};
const CAPABILITY_ROWS = [
  { label: "Monitor orders & own audit log", key: "operations.monitor" },
  { label: "Reroute, reschedule, assign rider, credit within limit", key: "operations.intervene" },
  { label: "Shop controls, reassign store, approve L2 requests", key: "operations.manage_shops" },
  { label: "Payments & settlement, Maker-Checker approvals", key: "operations.payments" },
];

// Operations Console — the mock's tiered live-ops screen, rebuilt on real
// data: unassigned/active orders from the existing delivery endpoints, the
// credit/refund + Maker-Checker flow from Phase 2, and the unified audit
// log from Phase 4. Deliberately has no "zone load" panel — this app has
// no zone concept, so that panel would have to be fabricated data.

const OperationsConsole = () => {
  const { user } = useAuth();
  // user.role is always the literal 'admin' app-section role, including for
  // scoped staff (see AdminAuth.jsx) — adminRole carries the real Admin
  // document role (accountant, operator_l1, etc.). Without this, every
  // operator tier saw the Owner's unscoped view (roles matrix, full
  // approvals access) regardless of their actual permissions.
  const effectiveRole = user?.adminRole ?? user?.role;
  const isOwner = effectiveRole === "admin" || effectiveRole === "superadmin";
  const can = useCallback((key) => isOwner || (user?.allowedPermissions || []).includes(key), [isOwner, user]);
  // Phase 8: marketing.reward_campaigns is the narrower "start/stop only"
  // grant; a broader "marketing" grant satisfies it too (mirrors the
  // backend's checkAnyAdminPermission on these same two routes).
  const canCampaigns = can("marketing") || can("marketing.reward_campaigns");

  const [unassigned, setUnassigned] = useState({ items: [], total: 0 });
  const [fleet, setFleet] = useState({ items: [], total: 0 });
  const [exceptions, setExceptions] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [ordersOverview, setOrdersOverview] = useState({ items: [], counts: {}, total: 0 });
  const {
    visible: visibleOpsColumns,
    shown: opsShown,
    toggle: opsToggle,
    showAll: opsShowAll,
    reset: opsReset,
  } = useVisibleColumns("zinto.ops.columns", OPS_COLUMNS);
  const [detailOrder, setDetailOrder] = useState(null);
  const [noteOrder, setNoteOrder] = useState(null);
  const [noteText, setNoteText] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  // Order tabs, like the operator-workspace reference: Details opens the order
  // beside the dashboard instead of navigating away, and several stay open.
  // Persisted in localStorage so a page refresh doesn't lose them.
  const [orderTabs, setOrderTabs] = useState(() => {
    try {
      return JSON.parse(window.localStorage.getItem("zinto.ops.orderTabs") || "[]");
    } catch {
      return [];
    }
  });
  const [activeTab, setActiveTab] = useState(() => window.localStorage.getItem("zinto.ops.activeTab") || "dash");
  useEffect(() => {
    window.localStorage.setItem("zinto.ops.orderTabs", JSON.stringify(orderTabs));
  }, [orderTabs]);
  useEffect(() => {
    window.localStorage.setItem("zinto.ops.activeTab", activeTab);
  }, [activeTab]);
  const openOrderTab = (o) => {
    const id = o.orderId;
    setOrderTabs((t) => (t.some((x) => x.orderId === id) ? t : [...t, { orderId: id, label: formatOrderId({ shortOrderId: o.shortOrderId, orderId: id }) }]));
    setActiveTab(id);
  };
  const closeOrderTab = (id) => {
    setOrderTabs((t) => t.filter((x) => x.orderId !== id));
    setActiveTab((a) => (a === id ? "dash" : a));
  };
  const [ordersTab, setOrdersTab] = useState("all");
  const [ordersMaximized, setOrdersMaximized] = useState(false);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersFilters, setOrdersFilters] = useState({});
  const [shops, setShops] = useState([]);
  const [ordersPageSize, setOrdersPageSize] = useState(25);
  const ordersTableRef = useRef(null);
  const handleKpiTabClick = (tab) => {
    setActiveTab("dash");
    setOrdersTab(tab);
    setOrdersPage(1);
    // Next frame: the table is still hidden if an order tab was open.
    requestAnimationFrame(() => ordersTableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [approvals, setApprovals] = useState({ items: [], total: 0 });
  const [auditLog, setAuditLog] = useState({ items: [] });
  const [roles, setRoles] = useState([]);
  const [myMoneyLimit, setMyMoneyLimit] = useState(undefined); // undefined = not loaded yet
  const [loading, setLoading] = useState(true);

  const [creditForm, setCreditForm] = useState({ orderId: "", amount: "", reason: "", type: "credit" });
  const [submittingCredit, setSubmittingCredit] = useState(false);

  // Basic daily-ops row actions (BRD OPR-12/13/44/45/51/64) — the same
  // call-logging and rider-assignment actions OrderDetail.jsx exposes, just
  // reachable from the row directly so an operator doesn't have to open
  // Details for the common case.
  const canIntervene = can("operations.intervene");
  const [availableRiders, setAvailableRiders] = useState([]);
  const [riderModalOrder, setRiderModalOrder] = useState(null);
  const [riderModalAddress, setRiderModalAddress] = useState(null); // masked/unmasked address of the order being booked
  const [selectedRiderId, setSelectedRiderId] = useState("");
  const [riderReason, setRiderReason] = useState("");
  const [bookingRider, setBookingRider] = useState(false);
  // "Enter manually" = guest courier (name/phone/email, task link sent on
  // WhatsApp/email) — for a rider who isn't a registered delivery partner.
  const [useGuestCourier, setUseGuestCourier] = useState(true); // manual entry is the default tab
  const [guestCourier, setGuestCourier] = useState({ name: "", phone: "", email: "" });
  const [revealingAddress, setRevealingAddress] = useState(false);

  useEffect(() => {
    if (!canIntervene) return;
    adminApi.getDeliveryPartners().then((res) => {
      const payload = res.data?.result || res.data?.data || res.data;
      setAvailableRiders(Array.isArray(payload?.items) ? payload.items : (Array.isArray(payload) ? payload : []));
    }).catch(() => setAvailableRiders([]));
  }, [canIntervene]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const [checklist, setChecklist] = useState({});
  useEffect(() => {
    adminApi.getChecklist(todayStr).then((res) => setChecklist(res.data?.result?.items || {})).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggleChecklistItem = (item, checked) => {
    setChecklist((prev) => ({ ...prev, [item]: checked }));
    adminApi.toggleChecklistItem({ date: todayStr, item, checked }).catch(() => toast.error("Failed to save checklist"));
  };

  const handleCall = async (order, party, callType = "confirmation") => {
    try {
      const initRes = await adminApi.initiateOrderCall(order.orderId, { party });
      const phone = initRes.data?.result?.phone;
      if (phone) window.location.href = `tel:${phone}`;
    } catch (error) {
      toast.error(error?.response?.data?.message || `Couldn't start the ${party} call`);
      return;
    }
    const connected = window.confirm(`Did the call to the ${party} connect?`);
    const note = window.prompt(
      callType === "completion"
        ? "Completion call notes (delivery confirmed with the customer):"
        : party === "seller"
          ? "What did the seller say? (e.g. available / partly / unavailable, and delivery mode)"
          : "Order confirmed? Address verified? Any notes:",
      "",
    );
    if (note === null) return;
    try {
      await adminApi.logOrderCall(order.orderId, { party, outcome: connected ? "connected" : "no_answer", callType, note: note.trim() });
      toast.success(callType === "completion" ? "Completion call logged" : "Call logged");
      fetchOrdersOverview(ordersTab, undefined, true);
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to log the call");
    }
  };

  const openRiderModal = async (order) => {
    setRiderModalOrder(order);
    setSelectedRiderId("");
    setRiderReason("");
    setRiderModalAddress(null);
    setUseGuestCourier(true);
    setGuestCourier({ name: "", phone: "", email: "" });
    try {
      const res = await adminApi.getOrderDetails(order.orderId);
      setRiderModalAddress(res.data?.result?.address || null);
    } catch {
      // address stays null — modal still works, it just won't show it
    }
  };

  // Phone lookup in the manual tab: registered delivery partners first, then
  // previously used guest couriers. Same { data: { result } } shape the lookup expects.
  const searchRidersByPhone = useCallback(async (phone, limit = 10) => {
    const digits = String(phone || "").replace(/\D/g, "");
    const registered = availableRiders
      .filter((r) => digits && String(r.phone || "").replace(/\D/g, "").includes(digits))
      .slice(0, limit)
      .map((r) => ({ _id: r._id || r.id, name: r.name, phone: r.phone, email: r.email || "", registered: true }));
    let saved = [];
    try {
      const res = await adminApi.searchGuestCourierDirectory(phone, limit);
      saved = (res.data?.result || []).filter((c) => !registered.some((r) => String(r.phone).replace(/\D/g, "") === String(c.phone).replace(/\D/g, "")));
    } catch {
      // directory search is best-effort; registered matches still show
    }
    return { data: { result: [...registered, ...saved] } };
  }, [availableRiders]);

  const handlePickRiderSuggestion = (c) => {
    if (c.registered) {
      // An existing delivery partner: assign them directly instead of as a guest.
      setSelectedRiderId(c._id);
      setUseGuestCourier(false);
      return;
    }
    setGuestCourier({ name: c.name || "", phone: c.phone || "", email: c.email || "" });
  };

  const handleRevealModalAddress = async () => {
    if (!riderModalOrder) return;
    setRevealingAddress(true);
    try {
      await adminApi.revealOrderAddress(riderModalOrder.orderId);
      const res = await adminApi.getOrderDetails(riderModalOrder.orderId);
      setRiderModalAddress(res.data?.result?.address || null);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to reveal address");
    } finally {
      setRevealingAddress(false);
    }
  };

  const handleBookRider = async () => {
    if (useGuestCourier) {
      if (!guestCourier.name.trim() || !guestCourier.phone.trim() || !guestCourier.email.trim()) {
        toast.error("Name, phone and email are all required for a manually entered rider");
        return;
      }
      if (!riderReason.trim()) {
        toast.error("A reason is required to assign a rider");
        return;
      }
      setBookingRider(true);
      try {
        const res = await adminApi.assignGuestCourier(riderModalOrder.orderId, {
          taskType: "forward_delivery",
          name: guestCourier.name.trim(),
          phone: guestCourier.phone.trim(),
          email: guestCourier.email.trim(),
          reason: riderReason.trim(),
        });
        toast.success(res.data?.message || "Rider assigned");
        setRiderModalOrder(null);
        fetchOrdersOverview(ordersTab, undefined, true);
      } catch (error) {
        toast.error(error.response?.data?.message || "Failed to assign the manually entered rider");
      } finally {
        setBookingRider(false);
      }
      return;
    }
    if (!selectedRiderId) {
      toast.error("Select a delivery partner");
      return;
    }
    if (!isOwner && !riderReason.trim()) {
      toast.error("A reason is required to assign a rider");
      return;
    }
    setBookingRider(true);
    try {
      await adminApi.assignOrderToRider(riderModalOrder.orderId, selectedRiderId, riderReason.trim());
      toast.success("Delivery partner assigned");
      setRiderModalOrder(null);
      fetchOrdersOverview(ordersTab, undefined, true);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to assign delivery partner");
    } finally {
      setBookingRider(false);
    }
  };

  const handleResendRiderDetails = async (order) => {
    try {
      await adminApi.resendRiderDetails(order.orderId);
      toast.success("Rider details sent to seller");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to send rider details");
    }
  };

  // Admin can only drive the legacy status forward one step at a time —
  // packed → handed_over_to_logistics → out_for_delivery is the
  // seller/rider's own physical handoff, never an admin action (server
  // rejects it), so there's deliberately no button for that step.
  const NEXT_STATUS_STEP = {
    pending: { next: "confirmed", label: "Order confirmed" },
    confirmed: { next: "packed", label: "Packed" },
    out_for_delivery: { next: "delivered", label: "Delivered" },
  };
  const handleAdvanceStatus = async (order) => {
    const step = NEXT_STATUS_STEP[order.status];
    if (!step) return;
    if (
      step.next === "delivered" &&
      !window.confirm(`Mark order #${formatOrderId({ shortOrderId: order.shortOrderId, orderId: order.orderId })} as delivered?`)
    ) {
      return;
    }
    try {
      await adminApi.updateOrderStatus(order.orderId, { status: step.next });
      toast.success(`Order marked ${step.label}`);
      fetchOrdersOverview(ordersTab, undefined, true);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to update status");
    }
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      // Confirmed decision: escalated requests route to Admin specifically,
      // not L3/L4 — this queue is now Admin-only server-side too (see
      // adminAuth.js's /operations/approvals routes).
      const wantsApprovals = isOwner;
      // allSettled, not all: a lower tier that's missing one permission (or a
      // single flaky call) must not blank the entire console for every other
      // panel it IS allowed to see — Promise.all previously meant one 403
      // (e.g. operator_l1 lacking a permission some panel needed) failed
      // everything.
      const [unassignedRes, fleetRes, auditRes, approvalsRes, exceptionsRes, campaignsRes] = await Promise.allSettled([
        adminApi.getUnassignedOrders({ limit: 10 }),
        adminApi.getActiveFleet({ limit: 10 }),
        adminApi.getOperationsAuditLog({ limit: 10 }),
        wantsApprovals ? adminApi.getOperationsApprovals({ status: "pending", limit: 10 }) : Promise.resolve(null),
        adminApi.getExceptionQueue(),
        canCampaigns ? adminApi.getRewardCampaigns({ brief: 1 }) : Promise.resolve(null),
      ]);

      if (unassignedRes.status === "fulfilled" && unassignedRes.value?.data?.success) {
        setUnassigned(unassignedRes.value.data.result || { items: [], total: 0 });
      }
      if (fleetRes.status === "fulfilled" && fleetRes.value?.data?.success) {
        setFleet(fleetRes.value.data.result || { items: [], total: 0 });
      }
      if (auditRes.status === "fulfilled" && auditRes.value?.data?.success) {
        setAuditLog(auditRes.value.data.result || { items: [] });
      }
      if (approvalsRes.status === "fulfilled" && approvalsRes.value?.data?.success) {
        setApprovals(approvalsRes.value.data.result || { items: [], total: 0 });
      }
      if (exceptionsRes.status === "fulfilled" && exceptionsRes.value?.data?.success) {
        setExceptions(exceptionsRes.value.data.result || []);
      }
      if (campaignsRes.status === "fulfilled" && campaignsRes.value?.data?.success) {
        setCampaigns(campaignsRes.value.data.result || []);
      }

      const failed = [unassignedRes, fleetRes, auditRes, approvalsRes, exceptionsRes, campaignsRes].find((r) => r.status === "rejected");
      if (failed) {
        toast.error(failed.reason?.response?.data?.message || "Some Operations Console panels failed to load");
      }

      if (isOwner) {
        const rolesRes = await adminApi.getAdminRoles();
        if (rolesRes?.data?.success) {
          const all = rolesRes.data.result || rolesRes.data.results || [];
          setRoles(all.filter((r) => OPERATOR_ROLE_NAMES.includes(r.name)));
        }
      } else {
        // /admin/profile is open to any admin-scoped token (see
        // allowRoles("admin") — custom staff roles included), unlike
        // /admin/roles which is superadmin-only, so this is how a non-owner
        // operator finds out their own tier's actual ₹ limit.
        const profileRes = await adminApi.getProfile();
        if (profileRes?.data?.success) {
          const limit = profileRes.data.result?.customRoleId?.moneyLimit;
          setMyMoneyLimit(limit === null || limit === undefined ? null : Number(limit));
        }
      }
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to load Operations Console");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner, canCampaigns]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Separate from fetchAll: its own loading state + refetches on tab click
  // alone, without re-triggering every other panel's network calls.
  // `p` defaults to the page being viewed, so a refresh after a row action
  // stays where the operator was instead of jumping back to page 1.
  const fetchOrdersOverview = useCallback(async (tab, p = ordersPage, silent = false) => {
    // silent: refresh after a row action — keep the rows on screen instead of blanking the table.
    if (!silent) setOrdersLoading(true);
    try {
      const res = await adminApi.getOperationsOrdersOverview({ ...ordersFilters, tab, page: p, limit: ordersPageSize });
      if (res?.data?.success) setOrdersOverview(res.data.result || { items: [], counts: {}, total: 0 });
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to load orders overview");
    } finally {
      setOrdersLoading(false);
    }
  }, [ordersPage, ordersPageSize, ordersFilters]);

  useEffect(() => {
    fetchOrdersOverview(ordersTab);
  }, [ordersTab, fetchOrdersOverview]);

  useEffect(() => {
    // Shop list for the filter dropdown. An operator tier without the
    // "sellers" permission just gets "Shop: all".
    adminApi
      .getSellers()
      .then((res) => {
        const list = res?.data?.results || res?.data?.result || [];
        setShops(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
  }, []);

  // Order-level acknowledge (BRD OPR-01/84) — distinct from the Action
  // Required panel's exception-claim acknowledge below; this is purely
  // informational ("who first reviewed this order"), never gates anything.
  const handleAcknowledgeOrder = async (orderId) => {
    try {
      await adminApi.acknowledgeOrderDashboard(orderId);
      fetchOrdersOverview(ordersTab, undefined, true);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to acknowledge order");
    }
  };

  const handleCreditSubmit = async (e) => {
    e.preventDefault();
    if (!creditForm.orderId.trim() || !(Number(creditForm.amount) > 0) || !creditForm.reason.trim()) {
      toast.error("Order ID, amount and a reason are all required");
      return;
    }
    setSubmittingCredit(true);
    try {
      const res = await adminApi.createOperationsCredit(creditForm);
      const result = res.data?.result;
      if (result?.executed) {
        toast.success(`Credit of ${formatMoney(result.amount)} issued`);
      } else {
        toast.success("Above your limit — sent for approval to the next tier");
      }
      setCreditForm({ orderId: "", amount: "", reason: "", type: "credit" });
      fetchAll();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to submit credit/refund");
    } finally {
      setSubmittingCredit(false);
    }
  };

  const handleReview = async (id, approve) => {
    try {
      if (approve) {
        await adminApi.approveOperationsApproval(id);
        toast.success("Approved — credit issued");
      } else {
        const note = window.prompt("Reason for rejecting this request?");
        if (!note || !note.trim()) {
          toast.error("A reason is required to reject");
          return;
        }
        await adminApi.rejectOperationsApproval(id, note);
        toast.success("Rejected");
      }
      fetchAll();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to review request");
    }
  };

  // BRD OPR-29: start/stop only — updateCampaignStatus only ever sets
  // `status`, never budget/terms (verified server-side in Phase 8), so this
  // is safe to expose to an operator holding only the narrow
  // marketing.reward_campaigns grant, not full "marketing".
  const handleToggleCampaign = async (campaign) => {
    const nextStatus = campaign.status === "active" ? "paused" : "active";
    try {
      await adminApi.updateRewardCampaignStatus(campaign._id, nextStatus);
      toast.success(nextStatus === "active" ? "Campaign started" : "Campaign paused");
      fetchAll();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to update campaign status");
    }
  };

  // "Acknowledge" (claim), scoped to exceptions: the automated pipeline
  // handles every routine order with no operator involved at all, so
  // there's nothing meaningful to acknowledge on those — this just lets one
  // operator claim a stuck order so the team doesn't duplicate effort.
  const handleAcknowledgeException = async (id) => {
    try {
      await adminApi.acknowledgeException(id);
      fetchAll();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to acknowledge exception");
    }
  };

  // Manual close for an exception the operator resolved out-of-band (a
  // phone call, not a system action) — see exceptionQueueService.js. Most
  // entries close themselves once the underlying stall clears; this is
  // only for the ones that need a human to say "handled".
  const handleResolveException = async (id) => {
    const note = window.prompt("How was this resolved? (required)");
    if (!note || !note.trim()) {
      toast.error("A reason is required to resolve an exception");
      return;
    }
    try {
      await adminApi.resolveException(id, note);
      toast.success("Exception resolved");
      fetchAll();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to resolve exception");
    }
  };

  const EXCEPTION_REASON_LABELS = {
    seller_timeout: "Seller not responding",
    otp_handoff_failed: "OTP handoff stuck",
    operator_escalation: "Escalated",
  };

  const moneyLimitLabel = useMemo(() => {
    if (isOwner) return "Unlimited";
    if (myMoneyLimit === undefined) return "Loading…";
    if (myMoneyLimit === null) return "Unlimited";
    if (myMoneyLimit === 0) return "No credit/refund access";
    return formatMoney(myMoneyLimit);
  }, [isOwner, myMoneyLimit]);

  // The operator's slice of the mock's filter bar: no settlement, business
  // mode, coupon or margin — none of those are an operator's job (and the
  // API rejects them for this endpoint anyway).
  const orderFilterSpec = useMemo(
    () => [
      { key: "sellerId", label: "Shop", type: "select", options: shops.map((sh) => ({ value: sh._id, label: sh.shopName })) },
      { key: "deliveryType", label: "Delivery type", type: "select", options: DELIVERY_TYPE_OPTIONS },
      { key: "complaint", label: "Complaint", type: "select", options: COMPLAINT_OPTIONS },
      { key: "city", label: "City", type: "text" },
      { key: "product", label: "Product", type: "text" },
      { key: "from", label: "From", type: "date" },
      { key: "to", label: "To", type: "date" },
      { key: "minAmount", label: "Min amount", type: "number" },
      { key: "maxAmount", label: "Max amount", type: "number" },
    ],
    [shops],
  );

  // How many of each order's notes this operator has seen (notes are never deleted).
  // shortcut: per browser, so another device shows them as new again; move server-side if that matters.
  const [seenNotes, setSeenNotes] = useState(() => {
    try {
      return JSON.parse(window.localStorage.getItem("zinto.ops.seenNotes")) || {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    window.localStorage.setItem("zinto.ops.seenNotes", JSON.stringify(seenNotes));
  }, [seenNotes]);
  const seenKey = (orderMongoId) => `${user?._id || user?.id}:${orderMongoId}`;
  const markNotesSeen = (orderMongoId, count) =>
    setSeenNotes((seen) => {
      const key = seenKey(orderMongoId);
      return (seen[key] || 0) >= count ? seen : { ...seen, [key]: count };
    });
  // An order's notes count as opened in the notes dialog or on its detail tab.
  useEffect(() => {
    for (const o of ordersOverview.items) {
      if (o.orderId === activeTab || o._id === noteOrder?._id) markNotesSeen(o._id, o.notes?.length || 0);
    }
  }, [activeTab, noteOrder, ordersOverview.items, user]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !unassigned.items.length && !fleet.items.length) {
    return <div className="p-6 text-sm text-slate-500">Loading Operations Console…</div>;
  }

  // An action refetches the list, so the panel reads the fresh row rather
  // than the snapshot captured when it was opened.
  const detailRow = detailOrder
    ? ordersOverview.items.find((i) => i._id === detailOrder._id) || detailOrder
    : null;

  const noteRow = noteOrder
    ? ordersOverview.items.find((i) => i._id === noteOrder._id) || noteOrder
    : null;
  const openNotes = (o) => {
    setNoteText("");
    setNoteOrder(o);
  };
  const handleSaveNote = async (e) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    setSavingNote(true);
    try {
      await adminApi.addOrderNote(noteRow.orderId, noteText.trim());
      markNotesSeen(noteRow._id, (noteRow.notes?.length || 0) + 1); // your own note isn't "new"
      toast.success("Note added");
      setNoteOrder(null);
      fetchOrdersOverview(ordersTab, undefined, true);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to add note");
    } finally {
      setSavingNote(false);
    }
  };

  // The same per-row actions under the table row and in the detail panel —
  // one definition so they can never drift apart. Listed in the order the
  // job runs: acknowledge, call, book a rider, confirm, advance.
  const hasUnseenNotes = (o) => (o.notes?.length || 0) > (seenNotes[seenKey(o._id)] || 0);

  const rowActions = (o, wrapClass) => (
    <div className={wrapClass}>
      <ActionButton
        enabled={!o.acknowledgedBy}
        disabledReason="Already acknowledged"
        onClick={() => handleAcknowledgeOrder(o._id)}
        className={ROW_BUTTON}
      >
        <HiOutlineCheckCircle className={ROW_ICON} />
        Acknowledge
      </ActionButton>
      <ActionButton
        enabled={can("operations.monitor")}
        disabledReason={NO_PERMISSION_REASON}
        onClick={() => handleCall(o, "seller")}
        className={ROW_BUTTON}
      >
        <HiOutlinePhone className={ROW_ICON} />
        Call seller
      </ActionButton>
      <ActionButton
        enabled={can("operations.monitor")}
        disabledReason={NO_PERMISSION_REASON}
        onClick={() => handleCall(o, "customer")}
        className={ROW_BUTTON}
      >
        <HiOutlinePhone className={ROW_ICON} />
        Call customer
      </ActionButton>
      <ActionButton
        enabled={
          canIntervene &&
          !o.hasRider &&
          (RIDER_BOOKABLE_STATUSES.includes(o.workflowStatus) ||
            (!o.workflowStatus && RIDER_BOOKABLE_LEGACY_STATUSES.includes(o.status)))
        }
        disabledReason={
          !canIntervene
            ? NO_PERMISSION_REASON
            : o.hasRider
              ? "A rider is already booked for this order"
              : ["DELIVERED", "CANCELLED", "DISPUTED"].includes(o.workflowStatus)
                ? "Cannot assign a rider to a completed or cancelled order"
                : "Only available once the order is confirmed"
        }
        onClick={() => openRiderModal(o)}
        className={ROW_BUTTON}
      >
        <HiOutlineTruck className={ROW_ICON} />
        Book rider
      </ActionButton>
      <ActionButton
        enabled={canIntervene && o.hasRider && !["DELIVERED", "CANCELLED"].includes(o.workflowStatus)}
        disabledReason={
          !canIntervene
            ? NO_PERMISSION_REASON
            : !o.hasRider
              ? "No rider assigned yet"
              : "This order is already completed"
        }
        onClick={() => handleResendRiderDetails(o)}
        className={ROW_BUTTON}
      >
        <HiOutlinePaperAirplane className={ROW_ICON} />
        Send rider details
      </ActionButton>
      <ActionButton
        enabled={can("operations.monitor") && o.workflowStatus === "OUT_FOR_DELIVERY"}
        disabledReason={!can("operations.monitor") ? NO_PERMISSION_REASON : "Only available once the order is out for delivery"}
        onClick={() => handleCall(o, "customer", "completion")}
        className={ROW_BUTTON}
      >
        <HiOutlinePhoneArrowUpRight className={ROW_ICON} />
        Completion call
      </ActionButton>
      {canIntervene && o.deliveryTimer?.limitHours && !["DELIVERED", "CANCELLED", "DISPUTED"].includes(o.workflowStatus) ? (
        <DeliveryTimerEditor
          order={o}
          variant="button"
          buttonClassName={ROW_BUTTON}
          onSubmit={async (payload) => {
            await adminApi.updateDeliveryTimer(o.orderId, payload);
            toast.success("Delivery time updated");
            fetchOrdersOverview(ordersTab, undefined, true);
          }}
        />
      ) : (
        <ActionButton
          enabled={false}
          disabledReason={!canIntervene ? NO_PERMISSION_REASON : "No active delivery timer for this order"}
          className={ROW_BUTTON}
        >
          <HiOutlineClock className={ROW_ICON} />
          Edit time
        </ActionButton>
      )}
      <ActionButton
        enabled={can("operations.monitor") && Boolean(NEXT_STATUS_STEP[o.status])}
        disabledReason={!can("operations.monitor") ? NO_PERMISSION_REASON : "No further status change available"}
        onClick={() => handleAdvanceStatus(o)}
        className={ROW_BUTTON}
      >
        <HiOutlineArrowRight className={ROW_ICON} />
        {NEXT_STATUS_STEP[o.status]?.label || "Next"}
      </ActionButton>
      <button
        type="button"
        onClick={() => openNotes(o)}
        className={cn(
          ROW_BUTTON,
          o.notes?.length && "!border-amber-300 !bg-amber-50 !text-amber-800",
          hasUnseenNotes(o) && "animate-pulse motion-reduce:animate-none !border-amber-500 !bg-amber-200",
        )}
      >
        <HiOutlineChatBubbleLeftEllipsis className={ROW_ICON} />
        {o.notes?.length ? `Notes (${o.notes.length})${hasUnseenNotes(o) ? " · New" : ""}` : "Add note"}
      </button>
      <button type="button" onClick={() => openOrderTab(o)} className={ROW_BUTTON}>
        <HiOutlineEye className={ROW_ICON} />
        Details
      </button>
    </div>
  );

  const orderTabBar = (
    <div className="flex gap-1 overflow-x-auto">
      <button
        type="button"
        onClick={() => setActiveTab("dash")}
        className={`shrink-0 px-3 py-2 text-sm border-b-[3px] transition-colors ${
          activeTab === "dash" ? "border-primary-600 text-primary-600 font-bold" : "border-transparent text-slate-500 hover:text-slate-700"
        }`}
      >
        <HiOutlineSquares2X2 className="inline w-4 h-4 mr-1.5 -mt-0.5" />
        Dashboard
      </button>
      {orderTabs.map((t) => (
        <button
          key={t.orderId}
          type="button"
          onClick={() => setActiveTab(t.orderId)}
          className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-sm border-b-[3px] transition-colors ${
            activeTab === t.orderId ? "border-primary-600 text-primary-600 font-bold" : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          #{t.label}
          <HiOutlineXMark
            className="w-4 h-4 opacity-60 hover:opacity-100"
            role="button"
            aria-label={`Close ${t.label}`}
            onClick={(e) => { e.stopPropagation(); closeOrderTab(t.orderId); }}
          />
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-3 pb-8">
      <PageHeader
        className="!mb-0"
        title="Operations Console"
        description="Live order-ops view scoped to your tier — monitor, intervene, approve."
        badge={<Badge variant="info">Operations</Badge>}
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 [&_.sc-label]:whitespace-normal xl:grid-cols-none xl:grid-flow-col xl:auto-cols-fr xl:gap-2 xl:[&>*]:grid xl:[&>*]:grid-cols-[auto_1fr] xl:[&>*]:content-between xl:[&>*]:items-center xl:[&>*]:gap-x-1.5 xl:[&>*]:px-2 xl:[&>*]:py-1.5 xl:[&>*>div]:contents xl:[&_.sc-label]:order-first xl:[&_.sc-label]:col-span-2 xl:[&_.sc-label]:leading-tight [&_.sc-label]:tracking-normal [&_.sc-label]:normal-case [&_.sc-label]:font-medium [&_.sc-value]:text-base [&_.sc-value]:font-semibold xl:max-2xl:[&>*>div>div]:hidden">
        <StatCard label="Seller Pending" value={ordersOverview.counts.seller_pending ?? "—"} icon={HiOutlineShoppingCart} color="text-amber-600" bg="bg-amber-50" onClick={() => handleKpiTabClick("seller_pending")} active={ordersTab === "seller_pending"} />
        <StatCard label="Not Acknowledged" value={ordersOverview.counts.not_acknowledged ?? "—"} icon={HiOutlineClipboardDocumentCheck} color="text-amber-600" bg="bg-amber-50" onClick={() => handleKpiTabClick("not_acknowledged")} active={ordersTab === "not_acknowledged"} />
        <StatCard label="In Fulfillment" value={ordersOverview.counts.in_fulfillment ?? "—"} icon={HiOutlineTruck} color="text-sky-600" bg="bg-sky-50" onClick={() => handleKpiTabClick("in_fulfillment")} active={ordersTab === "in_fulfillment"} />
        <StatCard label="Out for Delivery" value={ordersOverview.counts.out_for_delivery ?? "—"} icon={HiOutlineTruck} color="text-sky-600" bg="bg-sky-50" onClick={() => handleKpiTabClick("out_for_delivery")} active={ordersTab === "out_for_delivery"} />
        <StatCard label="Delayed" value={ordersOverview.counts.delayed ?? "—"} icon={HiOutlineExclamationTriangle} color="text-orange-600" bg="bg-orange-50" accent={(ordersOverview.counts.delayed || 0) > 0 ? "border-orange-400 animate-pulse" : "border-orange-200"} onClick={() => handleKpiTabClick("delayed")} active={ordersTab === "delayed"} />
        <StatCard label="Cancelled" value={ordersOverview.counts.cancelled ?? "—"} icon={HiOutlineClock} color="text-red-600" bg="bg-red-50" onClick={() => handleKpiTabClick("cancelled")} active={ordersTab === "cancelled"} />
        <StatCard label="Completed" value={ordersOverview.counts.completed ?? "—"} icon={HiOutlineClipboardDocumentCheck} color="text-emerald-600" bg="bg-emerald-50" onClick={() => handleKpiTabClick("completed")} active={ordersTab === "completed"} />
        <StatCard label="Active Shops" value={ordersOverview.counts.active_shops ?? "—"} icon={HiOutlineBanknotes} color="text-emerald-600" bg="bg-emerald-50" />
        {isOwner && (
          <StatCard label="Pending Approvals" value={approvals.total} icon={HiOutlineClipboardDocumentCheck} color="text-red-600" bg="bg-red-50" />
        )}
        <StatCard label="Your Credit Limit" value={moneyLimitLabel} className="xl:max-2xl:[&_.sc-value]:text-sm" icon={HiOutlineBanknotes} color="text-emerald-600" bg="bg-emerald-50" />
      </div>

      {!ordersMaximized && (
        <div className="sticky top-14 md:top-16 z-30 -mx-4 md:-mx-6 px-4 md:px-6 bg-white/95 backdrop-blur border-b border-slate-200">
          {orderTabBar}
        </div>
      )}

      {activeTab !== "dash" && (
        // Same element in both modes, so toggling full screen doesn't remount the order.
        <div className={ordersMaximized ? "fixed inset-0 z-[300] overflow-y-auto bg-white px-4 md:px-6 pb-6" : undefined} data-lenis-prevent={ordersMaximized || undefined}>
          {ordersMaximized && (
            <div className="sticky top-0 z-30 -mx-4 md:-mx-6 mb-4 px-4 md:px-6 flex items-center gap-2 bg-white border-b border-slate-200">
              <div className="min-w-0 flex-1">{orderTabBar}</div>
              <MaximizeToggle on={ordersMaximized} onToggle={setOrdersMaximized} />
            </div>
          )}
          <Suspense fallback={<div className="py-16 text-center text-slate-400 text-sm">Loading order…</div>}>
            <OrderDetail orderId={activeTab} onBack={() => closeOrderTab(activeTab)} onNoteAdded={() => fetchOrdersOverview(ordersTab, undefined, true)} />
          </Suspense>
        </div>
      )}

      {/* Kept mounted so switching back to the dashboard doesn't refetch it. */}
      <div className={activeTab === "dash" ? "space-y-3" : "hidden"}>

      <div ref={ordersTableRef}>
      <Card className={ordersMaximized ? "ztable-max" : "border-none shadow-sm"} contentClassName={`p-0 ${ordersMaximized ? "ztable-max-body" : ""}`}>
        {ordersMaximized && orderTabs.length > 0 && (
          <div className="shrink-0 px-4 border-b border-slate-200">{orderTabBar}</div>
        )}
        <div className="px-3 py-1.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-slate-800">Today's Operations</h3>
            <p className="text-xs text-slate-400">Basic daily actions are one click on each row. Open Details for everything else.</p>
          </div>
          {/* Filter panel and chips stay right-aligned under the search box. */}
          <div className="ml-auto max-w-full [&>div>div]:justify-end">
            <TableFilters
              spec={orderFilterSpec}
              values={ordersFilters}
              onChange={(next) => { setOrdersFilters(next); setOrdersPage(1); }}
              searchPlaceholder="Search, e.g. W9G4* or Indore"
            />
          </div>
        </div>
        <div className="px-3 pt-1.5 flex flex-wrap items-center gap-1">
          {ORDER_TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => { setOrdersTab(t.key); setOrdersPage(1); }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                ordersTab === t.key ? "bg-primary-600 border-primary-600 text-white" : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
              }`}
            >
              {t.label}{ordersOverview.counts[t.key] != null ? ` (${ordersOverview.counts[t.key]})` : ""}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-1.5">
            <ColumnPicker
              columns={OPS_COLUMNS}
              shown={opsShown}
              onToggle={opsToggle}
              onShowAll={opsShowAll}
              onReset={opsReset}
            />
            <MaximizeToggle on={ordersMaximized} onToggle={setOrdersMaximized} />
          </div>
        </div>
        <div className="mt-1.5 ztable-wrap" data-lenis-prevent onWheel={chainWheelToPage}>
          {ordersLoading ? (
            <p className="px-4 py-8 text-center text-sm text-slate-400">Loading…</p>
          ) : ordersOverview.items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-400">No orders in this view.</p>
          ) : (
            <table className="ztable">
              <thead>
                <tr>
                  {visibleOpsColumns.map((c) => (
                    <th key={c.key} className={c.m ? "n" : ""}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              {ordersOverview.items.map((o) => (
                  // Two rows per order in one tbody: the data, then its
                  // actions underneath, so they hover and stripe together.
                  <tbody key={o._id} className={o.delayed ? "zrow-alert" : ""}>
                  <tr className="zrow-data">
                    {visibleOpsColumns.map((c) => (
                      <td key={c.key} className={c.m ? "n" : ""}>
                        {c.key === "order" ? (
                          <button type="button" onClick={() => setDetailOrder(o)} className="zlink">
                            {renderOpsCell(c.key, o)}
                          </button>
                        ) : c.clamp ? (
                          // Addresses are long free text — clip to one line so
                          // the row stays readable; full value on hover.
                          <div className="max-w-72 truncate" title={o[c.key] || ""}>
                            {renderOpsCell(c.key, o)}
                          </div>
                        ) : (
                          renderOpsCell(c.key, o)
                        )}
                        {c.key === "workflowStatus" && o.delayed && (
                          <Badge className={cn(STATUS_TAG, "ml-2")} variant="error">
                            {EXCEPTION_REASON_LABELS[o.delayReason] || o.delayReason}
                          </Badge>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="zactions" colSpan={visibleOpsColumns.length}>
                      {rowActions(o, "flex flex-wrap gap-1.5")}
                      {o.notes?.length > 0 && (
                        <button
                          type="button"
                          onClick={() => openNotes(o)}
                          title={o.notes[0].text}
                          className="mt-1 block max-w-3xl truncate text-left text-xs text-amber-800 hover:underline"
                        >
                          <b>{o.notes[0].by}:</b> {o.notes[0].text}
                        </button>
                      )}
                    </td>
                  </tr>
                  </tbody>
                ))}
              <tfoot>
                <tr>
                  {visibleOpsColumns.map((c, i) => (
                    <td key={c.key} className={c.m ? "n" : ""}>
                      {c.m
                        ? formatMoney(ordersOverview.items.reduce((sum, o) => sum + Number(o[c.key] || 0), 0))
                        : i === 0
                          ? "Total (page)"
                          : ""}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          )}
        </div>
        {!ordersLoading && ordersOverview.items.length > 0 && (
          <div className="pt-3">
            <Pagination
              page={ordersOverview.page || ordersPage}
              totalPages={ordersOverview.totalPages || 1}
              total={ordersOverview.total || 0}
              pageSize={ordersPageSize}
              onPageChange={setOrdersPage}
              onPageSizeChange={(size) => { setOrdersPageSize(size); setOrdersPage(1); }}
            />
          </div>
        )}
      </Card>
      </div>

      {exceptions.length > 0 && (
        <Card className="border-none shadow-sm border-l-4 border-orange-400" contentClassName="p-0 sm:p-5">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">⚠️ Action Required</h3>
            <p className="text-xs text-slate-400 mt-1">
              Orders where the automated flow stalled waiting on a seller or a delivery handoff — step in manually, then resolve.
            </p>
          </div>
          <ul className="divide-y divide-gray-100">
            {exceptions.map((ex) => (
              <li key={ex._id} className="flex flex-wrap items-center justify-between px-4 py-3 text-sm gap-3 break-words">
                <div>
                  <Link to={`/admin/orders/view/${ex.orderCode || ex.orderId}`} className="font-bold text-slate-900 hover:text-primary-600 underline-offset-2 hover:underline">
                    #{formatOrderId({ shortOrderId: ex.shortOrderId, orderId: ex.orderCode || ex.orderId })}
                  </Link>
                  <span className="text-slate-400"> · {EXCEPTION_REASON_LABELS[ex.reason] || ex.reason}</span>
                  {ex.reason === "operator_escalation" && ex.note && (
                    <div className="text-slate-700 text-xs mt-0.5">"{ex.note}" — {ex.raisedByName || "an operator"}</div>
                  )}
                  <div className="text-slate-400 text-xs">
                    Since {formatTime(ex.enteredExceptionAt)}
                    {ex.acknowledgedBy && <> · Claimed by {ex.acknowledgedBy.name}</>}
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  {!ex.acknowledgedBy && (
                    <button onClick={() => handleAcknowledgeException(ex._id)} className="px-3 py-1.5 bg-slate-100 text-slate-600 rounded-lg text-xs font-medium whitespace-nowrap">
                      Acknowledge
                    </button>
                  )}
                  <button onClick={() => handleResolveException(ex._id)} className="px-3 py-1.5 bg-orange-50 text-orange-700 rounded-lg text-xs font-medium whitespace-nowrap">
                    Resolve
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="border-none shadow-sm" contentClassName="p-0 sm:p-5">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">🛒 Unassigned Orders</h3>
          </div>
          <ul className="divide-y divide-gray-100">
            {unassigned.items.length === 0 ? (
              <li className="px-4 py-6 text-center text-slate-400 text-sm">Nothing waiting for a rider.</li>
            ) : (
              unassigned.items.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between px-4 py-3 text-sm gap-3 break-words">
                  <div>
                    <Link to={`/admin/orders/view/${o.id}`} className="font-bold text-slate-900 hover:text-primary-600 underline-offset-2 hover:underline">#{formatOrderId({ shortOrderId: o.shortOrderId, orderId: o.id })}</Link>
                    <span className="text-slate-400"> · {o.seller?.name} · {o.customer?.name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant="warning">Waiting</Badge>
                    <span className="text-slate-400 whitespace-nowrap">{formatTime(o.createdAt)}</span>
                  </div>
                </li>
              ))
            )}
          </ul>
        </Card>

        <Card className="border-none shadow-sm" contentClassName="p-0 sm:p-5">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">🚚 Active Fleet</h3>
          </div>
          <ul className="divide-y divide-gray-100">
            {fleet.items.length === 0 ? (
              <li className="px-4 py-6 text-center text-slate-400 text-sm">No riders currently out on delivery.</li>
            ) : (
              fleet.items.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between px-4 py-3 text-sm gap-3 break-words">
                  <div>
                    <b>{f.deliveryBoy?.name}</b>
                    <span className="text-slate-400"> · </span>
                    <Link to={`/admin/orders/view/${f.id}`} className="font-bold text-slate-900 hover:text-primary-600 underline-offset-2 hover:underline">#{formatOrderId({ shortOrderId: f.shortOrderId, orderId: f.id })}</Link>
                    <span className="text-slate-400"> · {f.seller?.name}</span>
                  </div>
                  <Badge variant="info">{f.status}</Badge>
                </li>
              ))
            )}
          </ul>
        </Card>
      </div>

      {canCampaigns && (
        <Card className="border-none shadow-sm" contentClassName="p-0 sm:p-5">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">📣 Campaigns</h3>
            <p className="text-xs text-slate-400 mt-1">Start or stop pre-approved campaigns. Budget and terms aren't editable here.</p>
          </div>
          <ul className="divide-y divide-gray-100">
            {campaigns.length === 0 ? (
              <li className="px-4 py-6 text-center text-slate-400 text-sm">No campaigns yet.</li>
            ) : (
              campaigns.map((c) => (
                <li key={c._id} className="flex flex-wrap items-center justify-between px-4 py-3 text-sm gap-3 break-words">
                  <div>
                    <b>{c.name}</b>
                    <span className="text-slate-400"> · {c.campaignType}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant={c.status === "active" ? "success" : c.status === "paused" ? "warning" : "gray"}>{c.status}</Badge>
                    {(c.status === "active" || c.status === "paused") && (
                      <button onClick={() => handleToggleCampaign(c)} className="px-3 py-1.5 bg-slate-100 text-slate-600 rounded-lg text-xs font-medium whitespace-nowrap">
                        {c.status === "active" ? "Stop" : "Start"}
                      </button>
                    )}
                  </div>
                </li>
              ))
            )}
          </ul>
        </Card>
      )}

      {can("operations.intervene") && (
        <Card className="border-none shadow-sm" contentClassName="p-0 sm:p-5">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">💳 Issue Credit / Refund</h3>
          </div>
          <form onSubmit={handleCreditSubmit} className="p-4 flex flex-wrap gap-3 items-end">
            <input
              type="text" placeholder="Order ID" value={creditForm.orderId}
              onChange={(e) => setCreditForm((p) => ({ ...p, orderId: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-500/30 w-full sm:w-auto sm:min-w-[160px]"
            />
            <select
              value={creditForm.type}
              onChange={(e) => setCreditForm((p) => ({ ...p, type: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none w-full sm:w-auto"
            >
              <option value="credit">Credit</option>
              <option value="refund">Refund</option>
            </select>
            <input
              type="number" placeholder="Amount ₹" value={creditForm.amount}
              onChange={(e) => setCreditForm((p) => ({ ...p, amount: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none w-full sm:w-32"
            />
            <input
              type="text" placeholder="Reason (required)" value={creditForm.reason}
              onChange={(e) => setCreditForm((p) => ({ ...p, reason: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none w-full sm:w-auto sm:flex-1 sm:min-w-[200px]"
            />
            <button type="submit" disabled={submittingCredit} className="px-4 py-2 bg-brand-600 text-white rounded-xl text-sm font-medium disabled:opacity-50 w-full sm:w-auto">
              {submittingCredit ? "Submitting…" : "Submit"}
            </button>
          </form>
          <p className="px-4 pb-4 text-xs text-slate-500">Above your role's money limit, this is sent to the next tier for approval instead of executing.</p>
        </Card>
      )}

      {isOwner && (
        <Card className="border-none shadow-sm" contentClassName="p-0 sm:p-5">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">✅ Approval Queue</h3>
          </div>
          <ul className="divide-y divide-gray-100">
            {approvals.items.length === 0 ? (
              <li className="px-4 py-6 text-center text-slate-400 text-sm">Nothing pending.</li>
            ) : (
              approvals.items.map((a) => (
                <li key={a._id} className="flex flex-wrap items-center justify-between px-4 py-3 text-sm gap-3 break-words">
                  <div className="flex-1 min-w-[12rem]">
                    <b>{formatMoney(a.amount)}</b> {a.type} · #{formatOrderId(a.orderId)}
                    <div className="text-slate-400 text-xs">{a.reason} · requested by {a.requestedBy?.name}</div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => handleReview(a._id, true)} className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-medium">Approve</button>
                    <button onClick={() => handleReview(a._id, false)} className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs font-medium">Reject</button>
                  </div>
                </li>
              ))
            )}
          </ul>
        </Card>
      )}

      <Card className="border-none shadow-sm" contentClassName="p-0 sm:p-5">
        <div className="p-4 border-b border-gray-100">
          <h3 className="font-semibold text-slate-800">✅ Daily Checklist</h3>
        </div>
        <div className="p-4 space-y-4">
          {Object.entries(CHECKLIST_GROUPS).map(([group, items]) => (
            <div key={group}>
              <p className="text-xs font-semibold text-slate-500 mb-1.5">{group}</p>
              {items.map((item) => (
                <label key={item} className="flex items-center gap-2 py-1 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(checklist[item])}
                    onChange={(e) => toggleChecklistItem(item, e.target.checked)}
                  />
                  {item}
                </label>
              ))}
            </div>
          ))}
        </div>
      </Card>

      <Card className="border-none shadow-sm" contentClassName="p-0 sm:p-5">
        <div className="p-4 border-b border-gray-100">
          <h3 className="font-semibold text-slate-800">📝 {isOwner ? "Audit Log" : "Your Audit Log"}</h3>
        </div>
        <ul className="divide-y divide-gray-100">
          {auditLog.items.length === 0 ? (
            <li className="px-4 py-6 text-center text-slate-400 text-sm">No actions logged yet.</li>
          ) : (
            auditLog.items.map((log) => (
              <li key={log._id} className="flex flex-wrap items-center justify-between px-4 py-3 text-sm gap-3 break-words">
                <div>
                  <b>{log.actorId?.name || "Unknown"}</b>
                  <span className="text-slate-400"> · {log.action.replace(/_/g, " ")} {log.orderId ? `· #${formatOrderId(log.orderId)}` : ""}</span>
                  {log.reason && <div className="text-slate-400 text-xs">{log.reason}</div>}
                </div>
                <span className="text-slate-400 flex items-center gap-1 whitespace-nowrap"><HiOutlineClock className="w-3.5 h-3.5" />{formatTime(log.createdAt)}</span>
              </li>
            ))
          )}
        </ul>
      </Card>

      {isOwner && roles.length > 0 && (
        <Card className="border-none shadow-sm" contentClassName="p-0 sm:p-5">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">🔐 Operator Permission Matrix</h3>
            <p className="text-xs text-slate-400 mt-1">Read-only — edit under Staff &amp; Roles.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 border-b border-gray-100">
                  <th className="px-4 py-3">Capability</th>
                  {roles.map((r) => <th key={r._id} className="px-4 py-3">{r.label}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {CAPABILITY_ROWS.map((row) => (
                  <tr key={row.key}>
                    <td className="px-4 py-3">{row.label}</td>
                    {roles.map((r) => (
                      <td key={r._id} className="px-4 py-3 text-center">
                        {(r.permissions || []).includes(row.key) ? "●" : "○"}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td className="px-4 py-3">Money limit</td>
                  {roles.map((r) => (
                    <td key={r._id} className="px-4 py-3 text-center">
                      {r.moneyLimit === null || r.moneyLimit === undefined ? "Unlimited" : formatMoney(r.moneyLimit)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-4 py-3">2FA required</td>
                  {roles.map((r) => (
                    <td key={r._id} className="px-4 py-3 text-center">{r.requiresTwoFactor ? "●" : "○"}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      </div>

      <Modal
        isOpen={Boolean(riderModalOrder)}
        onClose={() => setRiderModalOrder(null)}
        title={`Book rider — #${riderModalOrder ? formatOrderId({ shortOrderId: riderModalOrder.shortOrderId, orderId: riderModalOrder.orderId }) : ""}`}
        footer={
          <>
            <button onClick={() => setRiderModalOrder(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-600">Cancel</button>
            <button onClick={handleBookRider} disabled={bookingRider} className="px-4 py-2 rounded-xl bg-primary-600 text-white text-sm font-medium disabled:opacity-50">
              {bookingRider ? "Assigning…" : "Assign rider"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-xs">
            <span className="text-slate-600">
              {riderModalAddress?.address && riderModalAddress.address !== "Area hidden"
                ? riderModalAddress.address
                : "Address hidden"}
            </span>
            {riderModalAddress?.address === "Area hidden" && (
              <button onClick={handleRevealModalAddress} disabled={revealingAddress} className="shrink-0 px-2.5 py-1 bg-primary-50 text-primary-700 rounded-lg font-medium disabled:opacity-50">
                {revealingAddress ? "Revealing…" : "Reveal"}
              </button>
            )}
          </div>
          <div className="flex gap-1.5 p-1 bg-slate-100 rounded-xl text-xs font-medium">
            <button
              type="button"
              onClick={() => setUseGuestCourier(false)}
              className={`flex-1 px-2.5 py-1.5 rounded-lg ${!useGuestCourier ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}
            >
              Registered partner
            </button>
            <button
              type="button"
              onClick={() => setUseGuestCourier(true)}
              className={`flex-1 px-2.5 py-1.5 rounded-lg ${useGuestCourier ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}
            >
              Enter manually (WhatsApp)
            </button>
          </div>
          {useGuestCourier ? (
            <div className="space-y-2">
              <input
                value={guestCourier.name}
                onChange={(e) => setGuestCourier((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Rider name"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
              />
              <GuestCourierPhoneLookup
                value={guestCourier.phone}
                onChange={(phone) => setGuestCourier((prev) => ({ ...prev, phone }))}
                onSelect={handlePickRiderSuggestion}
                searchCouriers={searchRidersByPhone}
                placeholder="Rider phone (WhatsApp number)"
              />
              <input
                value={guestCourier.email}
                onChange={(e) => setGuestCourier((prev) => ({ ...prev, email: e.target.value }))}
                placeholder="Rider email"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
              />
            </div>
          ) : (
            <select
              value={selectedRiderId}
              onChange={(e) => setSelectedRiderId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
            >
              <option value="">Choose a delivery partner…</option>
              {availableRiders.map((r) => (
                <option key={r._id || r.id} value={r._id || r.id}>
                  {r.name} ({r.phone || "No phone"}){r.isOnline ? " · Online" : ""}
                </option>
              ))}
            </select>
          )}
          <textarea
            value={riderReason}
            onChange={(e) => setRiderReason(e.target.value)}
            placeholder={useGuestCourier || !isOwner ? "Reason (required)" : "Reason (optional)"}
            rows={2}
            className="w-full text-sm border border-slate-200 rounded-xl p-3 outline-none"
          />
        </div>
      </Modal>

      {detailRow && (
        <OrderDetailDrawer
          title={`#${formatOrderId({ shortOrderId: detailRow.shortOrderId, orderId: detailRow.orderId })}`}
          subtitle={detailRow.products}
          orderId={detailRow.orderId}
          onClose={() => setDetailOrder(null)}
          // Every field of the row, not just the visible columns — masked
          // values stay masked, they come from the row as the server sent it.
          fields={OPS_COLUMNS.filter((c) => c.key !== "order" && c.key !== "products").map((c) => ({
            label: c.label,
            money: c.m,
            value: renderOpsCell(c.key, detailRow),
          }))}
          footer={rowActions(detailRow, "flex flex-wrap gap-1.5")}
        />
      )}

      <Modal isOpen={Boolean(noteRow)} onClose={() => setNoteOrder(null)} title={noteRow ? `Notes · #${formatOrderId({ shortOrderId: noteRow.shortOrderId, orderId: noteRow.orderId })}` : "Notes"}>
        {noteRow && (
          <div className="space-y-3">
            {noteRow.notes?.length ? (
              <ul className="max-h-64 overflow-y-auto divide-y divide-slate-100" data-lenis-prevent>
                {noteRow.notes.map((n, idx) => (
                  <li key={idx} className="py-2 text-sm text-slate-800">
                    <p className="whitespace-pre-wrap break-words">{n.text}</p>
                    <p className="text-xs text-slate-500">{n.by} · {formatDateTime(n.at)}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">No notes on this order yet.</p>
            )}
            {can("operations.monitor") && (
              <form onSubmit={handleSaveNote} className="space-y-2">
                <textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  aria-label="New note"
                  placeholder="Note for the next operator (never shown to the customer)"
                  rows={3}
                  maxLength={500}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500/30"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingNote || !noteText.trim()}
                    className="rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {savingNote ? "Saving…" : "Save note"}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default OperationsConsole;
