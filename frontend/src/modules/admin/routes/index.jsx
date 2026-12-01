import React from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import DashboardLayout from "@shared/layout/DashboardLayout";
import ScrollToTop from "@shared/components/ScrollToTop";
import { useSupportUnread } from "@core/context/SupportUnreadContext";
import { useAuth } from "@core/context/AuthContext";
import { adminApi } from "../services/adminApi";
import { onOrderStatusUpdate } from "@core/services/orderSocket";
import {
  LayoutDashboard,
  Tag,
  Box,
  Building2,
  Truck,
  Wallet,
  Banknote,
  Receipt,
  CircleDollarSign,
  Users,
  HelpCircle,
  ClipboardList,
  RotateCcw,
  Settings,
  Terminal,
  Sparkles,
  User,
  Activity,
  Library,
  Calculator,
  Radio,
} from "lucide-react";

const Dashboard = React.lazy(() => import("../pages/Dashboard"));
const SessionMonitor = React.lazy(() => import("../pages/SessionMonitor"));
const HeaderCategories = React.lazy(
  () => import("../pages/categories/HeaderCategories"),
);
const Level2Categories = React.lazy(
  () => import("../pages/categories/Level2Categories"),
);
const SubCategories = React.lazy(
  () => import("../pages/categories/SubCategories"),
);
const CategoryHierarchy = React.lazy(
  () => import("../pages/categories/CategoryHierarchy"),
);
const ProductManagement = React.lazy(
  () => import("../pages/ProductManagement"),
);
const CatalogManagement = React.lazy(
  () => import("../pages/CatalogManagement"),
);
const CatalogBundleManagement = React.lazy(
  () => import("../pages/CatalogBundleManagement"),
);
const ActiveSellers = React.lazy(() => import("../pages/ActiveSellers"));
const PendingSellers = React.lazy(() => import("../pages/PendingSellers"));
const SellerAdminRequests = React.lazy(() => import("../pages/SellerAdminRequests"));
const SellerLocations = React.lazy(() => import("../pages/SellerLocations"));
const ActiveDeliveryBoys = React.lazy(
  () => import("../pages/ActiveDeliveryBoys"),
);
const PendingDeliveryBoys = React.lazy(
  () => import("../pages/PendingDeliveryBoys"),
);
const DeliveryFunds = React.lazy(() => import("../pages/DeliveryFunds"));
const AdminWallet = React.lazy(() => import("../pages/AdminWallet"));
const AccountantHome = React.lazy(() => import("../pages/AccountantHome"));
const OrdersGmv = React.lazy(() => import("../pages/OrdersGmv"));
const AccountantSettlement = React.lazy(() => import("../pages/AccountantSettlement"));
const CommissionSubscription = React.lazy(() => import("../pages/CommissionSubscription"));
const Expenses = React.lazy(() => import("../pages/Expenses"));
const GstTcs = React.lazy(() => import("../pages/GstTcs"));
const AuditPack = React.lazy(() => import("../pages/AuditPack"));
const OperationsConsole = React.lazy(() => import("../pages/OperationsConsole"));
const OperatorScorecard = React.lazy(() => import("../pages/OperatorScorecard"));
const BulkSettlements = React.lazy(() => import("../pages/BulkSettlements"));
const WithdrawalRequests = React.lazy(
  () => import("../pages/WithdrawalRequests"),
);
const SellerTransactions = React.lazy(
  () => import("../pages/SellerTransactions"),
);
const CashCollection = React.lazy(() => import("../pages/CashCollection"));
const CustomerManagement = React.lazy(
  () => import("../pages/CustomerManagement"),
);
const CustomerDetail = React.lazy(() => import("../pages/CustomerDetail"));
const UserManagement = React.lazy(() => import("../pages/UserManagement"));
const Profile = React.lazy(() => import("@/pages/Profile"));
const FAQManagement = React.lazy(() => import("../pages/FAQManagement"));
const OrdersList = React.lazy(() => import("../pages/OrdersList"));
const OrderDetail = React.lazy(() => import("../pages/OrderDetail"));
const CreatePhoneOrder = React.lazy(() => import("../pages/CreatePhoneOrder"));
const ComplaintConsolePage = React.lazy(() => import("../pages/ComplaintConsolePage"));
const SellerSettlementConsole = React.lazy(() => import("../pages/SellerSettlementConsole"));
const AdminBulkSettlement = React.lazy(() => import("../pages/AdminBulkSettlement"));
const Returns = React.lazy(() => import("../pages/Returns"));
const Refunds = React.lazy(() => import("../pages/Refunds"));
const SellerDetail = React.lazy(() => import("../pages/SellerDetail"));
const SubscriptionManagement = React.lazy(() => import("../pages/SubscriptionManagement"));
const SupportTickets = React.lazy(() => import("../pages/SupportTickets"));
const ReviewModeration = React.lazy(() => import("../pages/ReviewModeration"));
const FleetTracking = React.lazy(() => import("../pages/FleetTracking"));
const CouponManagement = React.lazy(() => import("../pages/CouponManagement"));
const RewardCampaigns = React.lazy(() => import("../pages/RewardCampaigns"));
const RewardAnalytics = React.lazy(() => import("../pages/RewardAnalytics"));
const AdvanceBookingCampaigns = React.lazy(() => import("../pages/AdvanceBookingCampaigns"));
const ContentManager = React.lazy(() => import("../pages/ContentManager"));
const HeroCategoriesPerPage = React.lazy(() => import("../pages/HeroCategoriesPerPage"));
const NotificationComposer = React.lazy(
  () => import("../pages/NotificationComposer"),
);
const OffersManagement = React.lazy(
  () => import("../pages/OffersManagement"),
);
const OfferSectionsManagement = React.lazy(
  () => import("../pages/OfferSectionsManagement"),
);
const ShopByStoreManagement = React.lazy(
  () => import("../pages/ShopByStoreManagement"),
);
const AdminSettings = React.lazy(() => import("../pages/AdminSettings"));
const EnvSettings = React.lazy(() => import("../pages/EnvSettings"));
const AdminProfile = React.lazy(() => import("../pages/AdminProfile"));

const navItems = [
  {
    label: "Dashboard",
    path: "/admin",
    icon: LayoutDashboard,
    color: "indigo",
    end: true,
    permission: "dashboard",
  },
  {
    label: "Accountant",
    icon: Calculator,
    color: "emerald",
    permission: "accountant",
    children: [
      { label: "Home", path: "/admin/accountant", permission: "accountant" },
      { label: "Orders / GMV", path: "/admin/accountant/orders-gmv", permission: "accountant" },
      { label: "Settlement", path: "/admin/accountant/settlement", permission: "accountant" },
      { label: "Commission & Subscription", path: "/admin/accountant/commission-subscription", permission: "accountant" },
      { label: "Expenses", path: "/admin/accountant/expenses", permission: "accountant.expenses" },
      { label: "GST / TCS", path: "/admin/accountant/gst-tcs", permission: "accountant.gst_tcs" },
      { label: "Audit Pack", path: "/admin/accountant/audit-pack", permission: "accountant.audit_pack" },
    ],
  },
  {
    label: "Operations Console",
    path: "/admin/operations",
    icon: Radio,
    color: "cyan",
    permission: "operations.monitor",
  },
  {
    label: "Operator Scorecard",
    path: "/admin/operator-scorecard",
    icon: Activity,
    color: "cyan",
    // "staff" isn't a grantable key in PERMISSION_TREE (same sentinel
    // UserManagement uses) — effectively Admin/superadmin-only, matching
    // the backend route's allowSuperAdminOnly gate.
    permission: "staff",
  },
  {
    label: "Categories",
    icon: Tag,
    color: "rose",
    permission: "categories",
    children: [
      { label: "All Categories", path: "/admin/categories/hierarchy", permission: "categories.all" },
      { label: "Header Categories", path: "/admin/categories/header", permission: "categories.header" },
      { label: "Main Categories", path: "/admin/categories/level2", permission: "categories.level2" },
      { label: "Sub-Categories", path: "/admin/categories/sub", permission: "categories.sub" },
    ],
  },
  {
    label: "Products",
    path: "/admin/products",
    icon: Box,
    color: "amber",
    permission: "products.list",
  },
  {
    label: "Master Catalog",
    path: "/admin/catalog",
    end: true,
    icon: Library,
    color: "violet",
    permission: "products.catalog",
  },
  {
    label: "Catalog Bundles",
    path: "/admin/catalog/bundles",
    icon: Library,
    color: "violet",
    permission: "products.bundles",
  },
  {
    label: "Marketing Tools",
    icon: Sparkles,
    color: "amber",
    permission: "marketing",
    children: [
      { label: "Create Sections", path: "/admin/experience-studio", permission: "marketing.sections" },
      { label: "Hero & categories per page", path: "/admin/hero-categories", permission: "marketing.hero" },
      { label: "Send Notifications", path: "/admin/notifications", permission: "marketing.notifications" },
      { label: "Coupons & Promos", path: "/admin/coupons", permission: "marketing.coupons" },
      { label: "Reward Campaigns", path: "/admin/reward-campaigns", permission: "marketing.reward_campaigns" },
      { label: "Advance Booking", path: "/admin/advance-bookings", permission: "marketing.advance_booking" },
      { label: "Reward Analytics", path: "/admin/reward-analytics", permission: "marketing.reward_analytics" },
      { label: "Offer Sections", path: "/admin/offer-sections", permission: "marketing.offer_sections" },
      { label: "Shop by Store", path: "/admin/shop-by-store", permission: "marketing.shop_by_store" },
    ],
  },
  {
    label: "Customer Support",
    icon: Receipt,
    color: "emerald",
    permission: "support",
    children: [
      { label: "Help Tickets", path: "/admin/support-tickets", permission: "support.tickets" },
      { label: "Complaints", path: "/admin/complaints", permission: "orders" },
      { label: "Review Content", path: "/admin/moderation", permission: "support.moderation" },
    ],
  },
  {
    label: "Sellers",
    icon: Building2,
    color: "blue",
    permission: "sellers",
    children: [
      { label: "Active Sellers", path: "/admin/sellers/active", permission: "sellers.active" },
      { label: "Seller Admin Requests", path: "/admin/sellers/admin-requests", permission: "sellers.admin_requests" },
      { label: "Seller Applications", path: "/admin/sellers/pending", permission: "sellers.pending" },
      { label: "Subscriptions", path: "/admin/subscriptions", permission: "sellers.subscriptions" },
      { label: "Seller Locations", path: "/admin/seller-locations", permission: "sellers.locations" },
    ],
  },
  {
    label: "Delivery Drivers",
    icon: Truck,
    color: "emerald",
    permission: "delivery",
    children: [
      { label: "Active Drivers", path: "/admin/delivery-boys/active", permission: "delivery.active" },
      { label: "Waiting for Review", path: "/admin/delivery-boys/pending", permission: "delivery.pending" },
      { label: "Track Drivers", path: "/admin/tracking", permission: "delivery.tracking" },
      { label: "Send Money", path: "/admin/delivery-funds", permission: "delivery.funds" },
    ],
  },
  { 
    label: "Wallet", 
    path: "/admin/wallet", 
    icon: Wallet, 
    color: "violet",
    permission: "wallet",
  },
  {
    label: "Money Requests",
    path: "/admin/withdrawals",
    icon: Banknote,
    color: "cyan",
    permission: "withdrawals",
  },
  {
    label: "Seller Payments",
    path: "/admin/seller-transactions",
    icon: Receipt,
    color: "orange",
    permission: "seller_payments",
  },
  {
    label: "Seller Settlements",
    path: "/admin/settlements",
    icon: Banknote,
    color: "emerald",
    permission: "seller_payments",
  },
  {
    label: "Bulk Settlements",
    path: "/admin/bulk-settlements",
    icon: Library,
    color: "amber",
    permission: "bulk_settlements",
  },
  {
    label: "Collect Cash",
    path: "/admin/cash-collection",
    icon: CircleDollarSign,
    color: "green",
    permission: "cash_collection",
  },
  { 
    label: "Customers", 
    path: "/admin/customers", 
    icon: Users, 
    color: "sky",
    permission: "customers",
  },
  { 
    label: "FAQs", 
    path: "/admin/faqs", 
    icon: HelpCircle, 
    color: "pink",
    permission: "faqs",
  },
  {
    label: "Orders",
    icon: ClipboardList,
    color: "fuchsia",
    permission: "orders",
    children: [
      { label: "All Orders", path: "/admin/orders/all", permission: "orders.all" },
      { label: "New Orders", path: "/admin/orders/pending", permission: "orders.pending" },
      { label: "Being Prepared", path: "/admin/orders/processed", permission: "orders.processed" },
      { label: "On the Way", path: "/admin/orders/out-for-delivery", permission: "orders.out_for_delivery" },
      { label: "Delivered", path: "/admin/orders/delivered", permission: "orders.delivered" },
      { label: "Cancelled", path: "/admin/orders/cancelled", permission: "orders.cancelled" },
      { label: "Returned", path: "/admin/orders/returned", permission: "orders.returned" },
      { label: "Return Requests", path: "/admin/returns", permission: "orders.returns" },
      { label: "Refund Ledger", path: "/admin/refunds", permission: "orders.refunds" },
    ],
  },
  {
    label: "Fees & Charges",
    path: "/admin/billing",
    icon: RotateCcw,
    color: "red",
    permission: "billing.fees",
  },
  {
    label: "City Commissions",
    path: "/admin/city-commissions",
    icon: RotateCcw,
    color: "red",
    permission: "billing.city_commissions",
  },
  {
    label: "Settings",
    path: "/admin/settings",
    icon: Settings,
    color: "slate",
    permission: "settings",
  },
  {
    label: "Staff Management",
    path: "/admin/users",
    icon: Users,
    color: "indigo",
    permission: "staff",
  },
  {
    label: "Active Sessions",
    path: "/admin/sessions",
    icon: Activity,
    color: "violet",
    permission: "staff",
  },
  { 
    label: "My Profile", 
    path: "/admin/profile", 
    icon: User, 
    color: "indigo" 
  },
  { 
    label: "System Settings", 
    path: "/admin/env", 
    icon: Terminal, 
    color: "dark",
    permission: "system",
  },
];

const BillingCharges = React.lazy(() => import("../pages/BillingCharges"));
const CityCommissions = React.lazy(() => import("../pages/CityCommissions"));

const AdminRoutes = () => {
  const { totalUnread } = useSupportUnread();
  const { user } = useAuth();
  const location = useLocation();
  const [pendingDeliveryCount, setPendingDeliveryCount] = React.useState(0);
  const [pendingSellerAdminCount, setPendingSellerAdminCount] = React.useState(0);
  const [pendingSellerShopCount, setPendingSellerShopCount] = React.useState(0);
  const [pendingReturnCount, setPendingReturnCount] = React.useState(0);
  const [openComplaintCount, setOpenComplaintCount] = React.useState(0);
  const complaintSeenKey = React.useMemo(
    () => `admin_complaints_seen_${user?._id || user?.id || "current"}`,
    [user?._id, user?.id],
  );

  const isSuperAdminOrAdmin = React.useMemo(() => {
    // `user.role` is the top-level app-section role (always 'admin' here,
    // including for scoped staff — see AdminAuth.jsx) and can't be used to
    // tell a root admin from an Accountant/Operator/etc. `adminRole` carries
    // the Admin document's real role; fall back to `role` for sessions
    // logged in before this field existed (re-login refreshes it).
    const r = user?.adminRole ?? user?.role;
    return r === "superadmin" || r === "admin" || !r;
  }, [user]);

  const hasPermission = React.useCallback((permissionKey) => {
    if (isSuperAdminOrAdmin) return true;
    if (!permissionKey) return true;
    const allowed = user?.allowedPermissions || [];
    if (allowed.includes(permissionKey)) return true;
    // A child key implicitly matches a parent grant — if the admin granted
    // the whole module (e.g. "orders") the staff gets every sub-page too.
    const parent = permissionKey.includes('.') ? permissionKey.split('.')[0] : null;
    if (parent && allowed.includes(parent)) return true;
    return false;
  }, [isSuperAdminOrAdmin, user]);

  // An operator (any operations.* tier, including a custom role built on
  // top of it — BRD OPR-37) lands on the Operations Console, not the
  // platform-wide Dashboard: most of that page's widgets assume Owner-level
  // access and 403 for them (e.g. NewSellerRequests needing "sellers"), and
  // their own live-ops view is Operations Console anyway. This wins even
  // when the operator also happens to hold "dashboard" (seeded that way on
  // operator_l1..l4 today) — being an operator takes priority over that.
  const isOperatorRole = !isSuperAdminOrAdmin && hasPermission("operations.monitor");

  React.useEffect(() => {
    if (location.pathname !== "/admin/complaints") return undefined;
    localStorage.setItem(complaintSeenKey, new Date().toISOString());
    setOpenComplaintCount(0);
    return () => {
      localStorage.setItem(complaintSeenKey, new Date().toISOString());
    };
  }, [location.pathname, complaintSeenKey]);

  React.useEffect(() => {
    if (!hasPermission("orders")) return undefined;
    let cancelled = false;
    const fetchOpenComplaintCount = async () => {
      if (location.pathname === "/admin/complaints") {
        if (!cancelled) setOpenComplaintCount(0);
        return;
      }
      try {
        const createdAfter = localStorage.getItem(complaintSeenKey) || undefined;
        const res = await adminApi.listComplaints({ open: true, createdAfter, page: 1, limit: 1 });
        const total = Number(res?.data?.result?.total ?? 0);
        if (!cancelled) setOpenComplaintCount(Number.isFinite(total) ? total : 0);
      } catch {
        // Non-fatal — the sidebar remains usable if the counter request fails.
      }
    };
    fetchOpenComplaintCount();
    const poll = setInterval(fetchOpenComplaintCount, 20000);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [hasPermission, location.pathname, complaintSeenKey]);

  React.useEffect(() => {
    if (!hasPermission("delivery")) return undefined;
    let cancelled = false;
    const fetchPendingCount = async () => {
      try {
        const res = await adminApi.getDeliveryPartners({ verified: "false", limit: 1 });
        const total = Number(res?.data?.result?.total ?? 0);
        if (!cancelled) setPendingDeliveryCount(Number.isFinite(total) ? total : 0);
      } catch {
        // Non-fatal — badge just stays at its last known value.
      }
    };
    fetchPendingCount();
    const poll = setInterval(fetchPendingCount, 60000);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdminOrAdmin]);

  React.useEffect(() => {
    if (!hasPermission("sellers")) return undefined;
    let cancelled = false;
    // Counted per type, because the two now live on separate screens: a
    // single combined total would badge one list with the other's backlog.
    const fetchPendingSellerCount = async () => {
      try {
        const [adminRes, shopRes] = await Promise.all([
          adminApi.getPendingSellers({ limit: 1, applicationType: "seller_admin" }),
          adminApi.getPendingSellers({ limit: 1, applicationType: "store" }),
        ]);
        const toCount = (res) => {
          const total = Number(res?.data?.result?.total ?? 0);
          return Number.isFinite(total) ? total : 0;
        };
        if (!cancelled) {
          setPendingSellerAdminCount(toCount(adminRes));
          setPendingSellerShopCount(toCount(shopRes));
        }
      } catch {
        // Non-fatal — badge just stays at its last known value.
      }
    };
    fetchPendingSellerCount();
    const poll = setInterval(fetchPendingSellerCount, 60000);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdminOrAdmin]);

  React.useEffect(() => {
    if (!hasPermission("orders")) return undefined;
    let cancelled = false;
    const fetchPendingReturnCount = async () => {
      try {
        const res = await adminApi.getReturns();
        const payload = res?.data?.result || {};
        const items = Array.isArray(payload.items)
          ? payload.items
          : res?.data?.results || [];
        const count = items.filter(
          (r) => r.returnStatus === "return_requested" || r.returnStatus === "returned"
        ).length;
        if (!cancelled) setPendingReturnCount(count);
      } catch {
        // Non-fatal — badge just stays at its last known value.
      }
    };
    fetchPendingReturnCount();
    const poll = setInterval(fetchPendingReturnCount, 60000);
    const getToken = () => localStorage.getItem("auth_admin");
    let refreshTimer = null;
    const unsubscribe = onOrderStatusUpdate(getToken, (payload) => {
      if (!payload?.returnStatus) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(fetchPendingReturnCount, 250);
    });
    return () => {
      cancelled = true;
      clearInterval(poll);
      clearTimeout(refreshTimer);
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdminOrAdmin]);

  const navItemsWithBadges = React.useMemo(() => {
    const allowed = user?.allowedPermissions || [];
    const permitted = (key) => {
      if (!key) return true;
      if (allowed.includes(key)) return true;
      const parent = key.includes('.') ? key.split('.')[0] : null;
      return !!(parent && allowed.includes(parent));
    };

    const filteredItems = navItems
      .filter((item) => {
        if (item.label === "My Profile") return true;
        // Operators land on Operations Console, not this page (see
        // defaultAdminPath above) — the sidebar shouldn't offer a link to
        // somewhere they're immediately redirected away from.
        if (item.label === "Dashboard" && isOperatorRole) return false;
        if (item.permission === "staff") return isSuperAdminOrAdmin;
        if (isSuperAdminOrAdmin) return true;
        return permitted(item.permission);
      })
      .map((item) => {
        // Hide sidebar children the staff isn't allowed to see so the group
        // doesn't advertise sections they can't open.
        if (!isSuperAdminOrAdmin && Array.isArray(item.children)) {
          const visibleChildren = item.children.filter((c) => permitted(c.permission));
          if (visibleChildren.length === 0) return null;
          return { ...item, children: visibleChildren };
        }
        return item;
      })
      .filter(Boolean);

    const supportCount = Number.isFinite(totalUnread) ? totalUnread : 0;
    const deliveryCount = Number.isFinite(pendingDeliveryCount) ? pendingDeliveryCount : 0;
    const sellerAdminCount = Number.isFinite(pendingSellerAdminCount) ? pendingSellerAdminCount : 0;
    const sellerShopCount = Number.isFinite(pendingSellerShopCount) ? pendingSellerShopCount : 0;
    const sellerCount = sellerAdminCount + sellerShopCount;
    const returnCount = Number.isFinite(pendingReturnCount) ? pendingReturnCount : 0;
    const complaintCount = Number.isFinite(openComplaintCount) ? openComplaintCount : 0;

    return filteredItems.map((item) => {
      if (item?.label === "Customer Support" && supportCount + complaintCount > 0) {
        return {
          ...item,
          badgeCount: supportCount + complaintCount,
          badgePath: complaintCount > 0 ? "/admin/complaints" : "/admin/support-tickets",
          children: item.children?.map((child) => {
            if (child.path === "/admin/complaints") return { ...child, badgeCount: complaintCount };
            if (child.path === "/admin/support-tickets") return { ...child, badgeCount: supportCount };
            return child;
          }),
        };
      }
      if (item?.label === "Delivery Drivers" && deliveryCount > 0) {
        return { ...item, badgeCount: deliveryCount, badgePath: "/admin/delivery-boys/pending" };
      }
      if (item?.label === "Sellers" && sellerCount > 0) {
        return {
          ...item,
          badgeCount: sellerCount,
          // Points at whichever list actually has work, so clicking the badge
          // never lands on an empty screen.
          badgePath: sellerAdminCount > 0
            ? "/admin/sellers/admin-requests"
            : "/admin/sellers/pending",
          children: item.children?.map((child) => {
            if (child.path === "/admin/sellers/admin-requests") {
              return { ...child, badgeCount: sellerAdminCount };
            }
            if (child.path === "/admin/sellers/pending") {
              return { ...child, badgeCount: sellerShopCount };
            }
            return child;
          }),
        };
      }
      if (item?.label === "Orders" && returnCount > 0) {
        return {
          ...item,
          badgeCount: returnCount,
          badgePath: "/admin/returns",
          children: item.children?.map((child) =>
            child.label === "Return Requests"
              ? { ...child, badgeCount: returnCount }
              : child
          ),
        };
      }
      return item;
    });
  }, [totalUnread, pendingDeliveryCount, pendingSellerAdminCount, pendingSellerShopCount, pendingReturnCount, openComplaintCount, user, isSuperAdminOrAdmin, isOperatorRole]);

  // An operator (any operations.* tier, including a custom role built on
  // top of it — BRD OPR-37) lands on the Operations Console, not the
  // platform-wide Dashboard: most of that page's widgets assume Owner-level
  // access and 403 for them (e.g. NewSellerRequests needing "sellers"), and
  // Scoped staff may not have dashboard access. In that case /admin (the
  // post-login destination) must land on their first visible section instead
  // of briefly rendering a dashboard they cannot use.
  const defaultAdminPath = React.useMemo(() => {
    if (isOperatorRole) return "/admin/operations";
    if (hasPermission("dashboard")) return "/admin";
    for (const item of navItemsWithBadges) {
      if (item.path && item.path !== "/admin") return item.path;
      const firstChild = item.children?.find((child) => child.path);
      if (firstChild?.path) return firstChild.path;
    }
    return "/admin/profile";
  }, [isOperatorRole, hasPermission, navItemsWithBadges]);

  return (
    <DashboardLayout navItems={navItemsWithBadges} title="Admin Center">
      <ScrollToTop />
      <Routes>
        <Route
          path="/"
          element={!isOperatorRole && hasPermission("dashboard")
            ? <Dashboard />
            : <Navigate to={defaultAdminPath} replace />}
        />
        {hasPermission("staff") && <Route path="/users" element={<UserManagement />} />}
        {hasPermission("staff") && <Route path="/sessions" element={<SessionMonitor />} />}
        <Route path="/profile" element={<AdminProfile />} />
        
        {hasPermission("categories") && (
          <>
            <Route
              path="/categories"
              element={<Navigate to="/admin/categories/header" replace />}
            />
            <Route path="/categories/header" element={<HeaderCategories />} />
            <Route path="/categories/level2" element={<Level2Categories />} />
            <Route path="/categories/sub" element={<SubCategories />} />
            <Route path="/categories/hierarchy" element={<CategoryHierarchy />} />
          </>
        )}
        
        {hasPermission("products") && <Route path="/products" element={<ProductManagement />} />}
        {hasPermission("products") && <Route path="/catalog/bundles" element={<CatalogBundleManagement />} />}
        {hasPermission("products") && <Route path="/catalog" element={<CatalogManagement />} />}
        {hasPermission("sellers") && (
          <>
            <Route path="/sellers/active" element={<ActiveSellers />} />
            <Route path="/sellers/active/:id" element={<SellerDetail />} />
            {/* Shop applications only — owner-account registrations have their
                own screen at /sellers/admin-requests, so a request shows up in
                exactly one of the two lists. */}
            <Route
              path="/sellers/pending"
              element={(
                <PendingSellers
                  applicationType="store"
                  description="Shop applications from sellers opening another store. New seller sign-ups are under Seller Admin Requests."
                  rejectedDescription="Shops you rejected or deactivated. Reactivate one to put it back online."
                />
              )}
            />
            <Route path="/sellers/admin-requests" element={<SellerAdminRequests />} />
            <Route path="/subscriptions" element={<SubscriptionManagement />} />
            <Route path="/seller-locations" element={<SellerLocations />} />
          </>
        )}
        
        {hasPermission("support") && (
          <>
            <Route path="/support-tickets" element={<SupportTickets />} />
            <Route path="/moderation" element={<ReviewModeration />} />
          </>
        )}
        
        {hasPermission("marketing") && (
          <>
            <Route path="/experience-studio" element={<ContentManager />} />
            <Route path="/hero-categories" element={<HeroCategoriesPerPage />} />
            <Route path="/notifications" element={<NotificationComposer />} />
            <Route path="/offers" element={<OffersManagement />} />
            <Route path="/offer-sections" element={<OfferSectionsManagement />} />
            <Route path="/shop-by-store" element={<ShopByStoreManagement />} />
            <Route path="/coupons" element={<CouponManagement />} />
            <Route path="/advance-bookings" element={<AdvanceBookingCampaigns />} />
            <Route path="/reward-analytics" element={<RewardAnalytics />} />
          </>
        )}
        {/* BRD OPR-29: pulled out of the "marketing" block above so an
            operator granted only the narrower marketing.reward_campaigns
            key (start/stop, no budget edit — see reward.routes.js) can
            reach this page; hasPermission already treats the broader
            "marketing" grant as satisfying this child key too. */}
        {hasPermission("marketing.reward_campaigns") && (
          <Route path="/reward-campaigns" element={<RewardCampaigns />} />
        )}
        
        {hasPermission("delivery") && (
          <>
            <Route path="/delivery-boys/active" element={<ActiveDeliveryBoys />} />
            <Route path="/delivery-boys/pending" element={<PendingDeliveryBoys />} />
            <Route path="/tracking" element={<FleetTracking />} />
            <Route path="/delivery-funds" element={<DeliveryFunds />} />
          </>
        )}
        
        {hasPermission("wallet") && <Route path="/wallet" element={<AdminWallet />} />}
        {hasPermission("accountant") && <Route path="/accountant" element={<AccountantHome />} />}
        {hasPermission("accountant") && <Route path="/accountant/orders-gmv" element={<OrdersGmv />} />}
        {hasPermission("accountant") && <Route path="/accountant/settlement" element={<AccountantSettlement />} />}
        {hasPermission("accountant") && <Route path="/accountant/commission-subscription" element={<CommissionSubscription />} />}
        {hasPermission("accountant.expenses") && <Route path="/accountant/expenses" element={<Expenses />} />}
        {hasPermission("accountant.gst_tcs") && <Route path="/accountant/gst-tcs" element={<GstTcs />} />}
        {hasPermission("accountant.audit_pack") && <Route path="/accountant/audit-pack" element={<AuditPack />} />}
        {hasPermission("operations.monitor") && <Route path="/operations" element={<OperationsConsole />} />}
        {hasPermission("staff") && <Route path="/operator-scorecard" element={<OperatorScorecard />} />}
        {hasPermission("withdrawals") && <Route path="/withdrawals" element={<WithdrawalRequests />} />}
        {hasPermission("seller_payments") && <Route path="/seller-transactions" element={<SellerTransactions />} />}
        {hasPermission("seller_payments") && <Route path="/settlements" element={<SellerSettlementConsole />} />}
        {hasPermission("seller_payments") && <Route path="/settlements/bulk" element={<AdminBulkSettlement />} />}
        {hasPermission("bulk_settlements") && <Route path="/bulk-settlements" element={<BulkSettlements />} />}
        {hasPermission("cash_collection") && <Route path="/cash-collection" element={<CashCollection />} />}
        {hasPermission("customers") && (
          <>
            <Route path="/customers" element={<CustomerManagement />} />
            <Route path="/customers/:id" element={<CustomerDetail />} />
          </>
        )}
        
        {hasPermission("faqs") && <Route path="/faqs" element={<FAQManagement />} />}
        
        {hasPermission("orders") && (
          <>
            <Route path="/orders/:status" element={<OrdersList />} />
            <Route path="/orders/view/:orderId" element={<OrderDetail />} />
            {/* Disputes retired — the Complaint Window replaces them (Phase 8). */}
            <Route path="/disputes" element={<Navigate to="/admin/complaints" replace />} />
            <Route path="/complaints" element={<ComplaintConsolePage />} />
            <Route path="/returns" element={<Returns />} />
            <Route path="/refunds" element={<Refunds />} />
          </>
        )}
        {hasPermission("orders.create_phone_order") && (
          <Route path="/orders/create-phone-order" element={<CreatePhoneOrder />} />
        )}

        {hasPermission("billing") && <Route path="/billing" element={<BillingCharges />} />}
        {hasPermission("billing") && <Route path="/city-commissions" element={<CityCommissions />} />}
        {hasPermission("settings") && <Route path="/settings" element={<AdminSettings />} />}
        {hasPermission("system") && <Route path="/env" element={<EnvSettings />} />}
        
        <Route path="*" element={<Navigate to={defaultAdminPath} replace />} />
      </Routes>
    </DashboardLayout>
  );
};

export default AdminRoutes;
