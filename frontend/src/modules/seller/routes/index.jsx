import React, { Suspense } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import DashboardLayout from "@shared/layout/DashboardLayout";
import ScrollToTop from "@shared/components/ScrollToTop";
import { StoreProvider } from "../context/StoreContext";
import QuickControlsFab from "../components/QuickControlsFab";
import { useAuth } from "@core/context/AuthContext";
import { hasSellerModuleAccess } from "../constants/sellerPermissions";
import { sellerApi } from "../services/sellerApi";
import {
  HiOutlineSquares2X2,
  HiOutlineCube,
  HiOutlineCurrencyDollar,
  HiOutlineUser,
  HiOutlineTruck,
  HiOutlineArchiveBox,
  HiOutlineChartBarSquare,
  HiOutlineCreditCard,
  HiOutlineMapPin,
  HiOutlinePhoto,
  HiOutlineTag,
  HiOutlineUserGroup,
  HiOutlineInboxStack,
  HiOutlineMegaphone,
  HiOutlineGift,
  HiOutlineSquare3Stack3D,
  HiOutlineChatBubbleLeftRight,
  HiOutlinePhone,
  HiOutlineStar,
} from "react-icons/hi2";

const Dashboard = React.lazy(() => import("../pages/Dashboard"));
const Orders = React.lazy(() => import("../pages/Orders"));
const CreatePhoneOrder = React.lazy(() => import("../pages/CreatePhoneOrder"));
const ProductManagement = React.lazy(
  () => import("../pages/ProductManagement"),
);
const BrowseCatalog = React.lazy(() => import("../pages/BrowseCatalog"));
const CatalogPricingWizard = React.lazy(() => import("../pages/CatalogPricingWizard"));
const StockManagement = React.lazy(() => import("../pages/StockManagement"));
const AddProduct = React.lazy(() => import("../pages/AddProduct"));
const Returns = React.lazy(() => import("../pages/Returns"));
const SellerComplaints = React.lazy(() => import("../pages/SellerComplaints"));
const SellerSettlementsView = React.lazy(() => import("../pages/SellerSettlementsView"));
const Earnings = React.lazy(() => import("../pages/Earnings"));
const BulkSettlements = React.lazy(() => import("../pages/BulkSettlements"));
const Invoices = React.lazy(() => import("../pages/Invoices"));
const CodCommissionPaymentStatus = React.lazy(() => import("../pages/CodCommissionPaymentStatus"));
const Analytics = React.lazy(() => import("../pages/Analytics"));
const Transactions = React.lazy(() => import("../pages/Transactions"));
const DeliveryTracking = React.lazy(() => import("../pages/DeliveryTracking"));
const Profile = React.lazy(() => import("../pages/Profile"));
const Notifications = React.lazy(() => import("../pages/Notifications"));
const AdminMessages = React.lazy(() => import("../pages/AdminMessages"));
const Withdrawals = React.lazy(() => import("../pages/Withdrawals"));
const Storefront = React.lazy(() => import("../pages/Storefront"));
const SellerCoupons = React.lazy(() => import("../pages/SellerCoupons"));
const StaffManagement = React.lazy(() => import("../pages/StaffManagement"));
const MyStores = React.lazy(() => import("../pages/MyStores"));
const SellerSubscription = React.lazy(() => import("../pages/SellerSubscription"));
const SellerSubscriptionPaymentStatus = React.lazy(() => import("../pages/SellerSubscriptionPaymentStatus"));
const DeliveryPolicyPage = React.lazy(() => import("../pages/DeliveryPolicyPage"));
const PreOrderCampaigns = React.lazy(() => import("../pages/PreOrderCampaigns"));
const SellerRewardCampaigns = React.lazy(() => import("../pages/SellerRewardCampaigns"));
const SellerRewards = React.lazy(() => import("../pages/SellerRewards"));
const Reviews = React.lazy(() => import("../pages/Reviews"));

const navItems = [
  { label: "Dashboard", path: "/seller", icon: HiOutlineSquares2X2, end: true },
  { label: "Messages from Admin", path: "/seller/admin-messages", icon: HiOutlineChatBubbleLeftRight },
  { label: "Store Design", path: "/seller/storefront", icon: HiOutlinePhoto, permission: "storefront" },
  { label: "Products", path: "/seller/products", icon: HiOutlineCube, permission: "products", end: true },
  { label: "Customer Reviews", path: "/seller/reviews", icon: HiOutlineStar, permission: "products" },
  { label: "Browse Catalog", path: "/seller/products/catalog", icon: HiOutlineInboxStack, permission: "products" },
  { label: "Stock", path: "/seller/inventory", icon: HiOutlineArchiveBox, permission: "inventory" },
  { label: "Orders", path: "/seller/orders", icon: HiOutlineTruck, permission: "orders" },
  { label: "Create Phone Order", path: "/seller/orders/phone", icon: HiOutlinePhone, permission: "orders" },
  { label: "Delivery Policy", path: "/seller/scheduling", icon: HiOutlineMapPin, permission: "scheduling" },
  { label: "Pre-Order Campaigns", path: "/seller/campaigns", icon: HiOutlineMegaphone, permission: "campaigns" },
  { label: "Returns", path: "/seller/returns", icon: HiOutlineArchiveBox, permission: "returns" },
  { label: "Complaints", path: "/seller/complaints", icon: HiOutlineChatBubbleLeftRight, permission: "orders" },
  { label: "Track Orders", path: "/seller/tracking", icon: HiOutlineMapPin, permission: "tracking" },
  { label: "Offers & Coupons", path: "/seller/coupons", icon: HiOutlineTag, permission: "coupons" },
  { label: "Reward Campaigns", path: "/seller/reward-campaigns", icon: HiOutlineGift, permission: "rewards" },
  { label: "Rewards Dashboard", path: "/seller/rewards", icon: HiOutlineChartBarSquare, permission: "rewards" },
  {
    label: "Sales Reports",
    path: "/seller/analytics",
    icon: HiOutlineChartBarSquare,
    permission: "analytics",
  },
  {
    label: "Money Request",
    path: "/seller/withdrawals",
    icon: HiOutlineCurrencyDollar,
    permission: "withdrawals",
  },
  {
    label: "Payment History",
    path: "/seller/transactions",
    icon: HiOutlineCreditCard,
    permission: "withdrawals",
  },
  {
    label: "Earnings",
    path: "/seller/earnings",
    icon: HiOutlineCurrencyDollar,
    permission: "withdrawals",
  },
  {
    label: "Settlements",
    path: "/seller/settlements",
    icon: HiOutlineCreditCard,
    permission: "withdrawals",
  },
  {
    label: "Bulk Settlements",
    path: "/seller/bulk-settlements",
    icon: HiOutlineSquare3Stack3D,
    permission: "withdrawals",
  },
  {
    label: "GST Invoices",
    path: "/seller/invoices",
    icon: HiOutlineCreditCard,
    permission: "withdrawals",
  },
  {
    label: "Team & Access",
    path: "/seller/staff",
    icon: HiOutlineUserGroup,
    permission: "staff",
  },
  {
    label: "My Stores",
    path: "/seller/stores",
    icon: HiOutlineInboxStack,
    ownerOnly: true,
  },
  {
    label: "Subscription",
    path: "/seller/subscription",
    icon: HiOutlineCreditCard,
    ownerOnly: true,
  },
  { label: "Profile", path: "/seller/profile", icon: HiOutlineUser },
];

const SellerRoutes = () => {
  const { user } = useAuth();
  const location = useLocation();
  const [openComplaintCount, setOpenComplaintCount] = React.useState(0);
  const complaintSeenKey = React.useMemo(
    () => `seller_complaints_seen_${user?.activeStoreId || user?._id || user?.id || "current"}`,
    [user?.activeStoreId, user?._id, user?.id],
  );

  const isOwner = React.useMemo(() => {
    return Boolean(user && !user?.subSellerId);
  }, [user]);

  // Persistent guard: a seller (or their store) can be rejected by admin
  // *while* they still hold a valid session/token — the login-moment
  // redirect in Auth.jsx only fires once, at login. Without this, a
  // rejected owner whose account already had an approved store (or a
  // staff member whose store gets rejected mid-session) keeps the full
  // dashboard shell with no further gate, since the backend's per-store
  // approval check doesn't re-validate the owner account status either.
  const isRejected = isOwner
    ? user?.accountApplicationStatus === "rejected"
    : user?.applicationStatus === "rejected";
  const hasPermission = React.useCallback((permissionKey, level = "read") => {
    if (isOwner) return true;
    return hasSellerModuleAccess(user?.allowedPermissions || [], permissionKey, level);
  }, [isOwner, user]);

  React.useEffect(() => {
    if (location.pathname !== "/seller/complaints") return undefined;
    localStorage.setItem(complaintSeenKey, new Date().toISOString());
    setOpenComplaintCount(0);
    return () => {
      localStorage.setItem(complaintSeenKey, new Date().toISOString());
    };
  }, [location.pathname, complaintSeenKey]);

  // Primitives, not hasPermission/pathname: those change identity on every profile refresh/navigation and refired the fetch.
  const canSeeComplaints = !isRejected && hasPermission("orders");
  const onComplaintsPage = location.pathname === "/seller/complaints";
  React.useEffect(() => {
    if (!canSeeComplaints) return undefined;
    let cancelled = false;
    const fetchOpenComplaintCount = async () => {
      if (onComplaintsPage) {
        if (!cancelled) setOpenComplaintCount(0);
        return;
      }
      try {
        const createdAfter = localStorage.getItem(complaintSeenKey) || undefined;
        const res = await sellerApi.listComplaints({ open: true, createdAfter, page: 1, limit: 1 });
        const total = Number(res?.data?.result?.total ?? 0);
        if (!cancelled) setOpenComplaintCount(Number.isFinite(total) ? total : 0);
      } catch {
        // Non-fatal — complaint navigation remains available without a count.
      }
    };
    fetchOpenComplaintCount();
    const poll = setInterval(fetchOpenComplaintCount, 20000);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [canSeeComplaints, onComplaintsPage, complaintSeenKey]);

  const filteredNavItems = React.useMemo(() => {
    return navItems.filter((item) => {
      if (item.path === "/seller") return isOwner || hasSellerModuleAccess(user?.allowedPermissions || [], "analytics", "read");
      if (item.path === "/seller/profile" || item.path === "/seller/admin-messages") return true;
      if (item.ownerOnly) return isOwner;
      if (item.permission === "staff") return isOwner;
      if (isOwner) return true;
      return hasSellerModuleAccess(user?.allowedPermissions || [], item.permission, "read");
    }).map((item) =>
      item.path === "/seller/complaints" && openComplaintCount > 0
        ? { ...item, badgeCount: openComplaintCount }
        : item
    );
  }, [user, isOwner, openComplaintCount]);

  // Redirect only after all hooks have run, to keep hook order stable.
  if (user && isRejected) {
    return <Navigate to="/seller/pending-approval" replace />;
  }

  return (
    <StoreProvider>
    <DashboardLayout navItems={filteredNavItems} title="Seller Panel">
      <ScrollToTop />
      <Suspense
        fallback={
          <div className="flex min-h-[50vh] items-center justify-center">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary-500 border-t-transparent" />
          </div>
        }
      >
      <Routes>
        <Route
          index
          element={
            isOwner || hasPermission("analytics")
              ? <Dashboard />
              : <Navigate to={filteredNavItems[0]?.path || "/seller/profile"} replace />
          }
        />
        <Route path="stores" element={<MyStores />} />
        {isOwner && <Route path="subscription" element={<SellerSubscription />} />}
        {isOwner && <Route path="subscription/payment-status" element={<SellerSubscriptionPaymentStatus />} />}
        {hasPermission("storefront") && <Route path="storefront" element={<Storefront />} />}
        {hasPermission("products") && (
          <>
            <Route path="products" element={<ProductManagement />} />
            <Route path="products/catalog" element={<BrowseCatalog />} />
            <Route path="products/pricing" element={<CatalogPricingWizard />} />
            <Route path="products/add" element={<AddProduct />} />
            <Route path="reviews" element={<Reviews />} />
          </>
        )}
        {hasPermission("inventory") && <Route path="inventory" element={<StockManagement />} />}
        {hasPermission("orders") && <Route path="orders" element={<Orders />} />}
        {hasPermission("orders", "write") && (
          <Route path="orders/phone" element={<CreatePhoneOrder />} />
        )}
        {hasPermission("scheduling") && <Route path="scheduling" element={<DeliveryPolicyPage />} />}
        {hasPermission("campaigns") && <Route path="campaigns" element={<PreOrderCampaigns />} />}
        {hasPermission("returns") && <Route path="returns" element={<Returns />} />}
        {hasPermission("orders") && <Route path="complaints" element={<SellerComplaints />} />}
        {hasPermission("tracking") && <Route path="tracking" element={<DeliveryTracking />} />}
        {hasPermission("coupons") && <Route path="coupons" element={<SellerCoupons />} />}
        {hasPermission("rewards") && <Route path="reward-campaigns" element={<SellerRewardCampaigns />} />}
        {hasPermission("rewards") && <Route path="rewards" element={<SellerRewards />} />}
        {hasPermission("analytics") && <Route path="analytics" element={<Analytics />} />}
        {hasPermission("withdrawals") && (
          <>
            <Route path="withdrawals" element={<Withdrawals />} />
            <Route path="transactions" element={<Transactions />} />
            <Route path="earnings" element={<Earnings />} />
            <Route path="settlements" element={<SellerSettlementsView />} />
            <Route path="bulk-settlements" element={<BulkSettlements />} />
            <Route path="invoices" element={<Invoices />} />
            <Route path="cod-commission-status" element={<CodCommissionPaymentStatus />} />
          </>
        )}
        <Route path="profile" element={<Profile />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="admin-messages" element={<AdminMessages />} />
        {isOwner && <Route path="staff" element={<StaffManagement />} />}
        <Route path="*" element={<Navigate to="/seller" replace />} />
      </Routes>
      </Suspense>
      <QuickControlsFab />
    </DashboardLayout>
    </StoreProvider>
  );
};

export default SellerRoutes;
