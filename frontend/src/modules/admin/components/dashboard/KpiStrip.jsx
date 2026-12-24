import React from "react";
import { useNavigate } from "react-router-dom";
import {
  BadgeIndianRupee,
  TrendingUp,
  ShoppingBag,
  Users,
  Store,
  UserPlus,
  Bike,
  ClipboardCheck,
  AlertTriangle,
  HeartPulse,
} from "lucide-react";
import { inr, KpiGrid, KpiCell } from "@shared/components/dashboard/common";
import { useAuth } from "@core/context/AuthContext";
import { pendingTarget } from "./pendingTarget";

// Labels/footnotes for the period-sensitive cards flip between these —
// "Today"/"vs yesterday" for the default daily view, "This Week"/"vs last
// week" etc. once the Daily/Weekly/Monthly dropdown changes the underlying
// window the backend aggregates over.
const PERIOD_SUFFIX = { daily: "Today", weekly: "This Week", monthly: "This Month" };
const PERIOD_COMPARE = { daily: "vs yesterday", weekly: "vs last week", monthly: "vs last month" };

const CARDS = [
  {
    key: "gmvToday",
    label: (period) => `GMV (${PERIOD_SUFFIX[period] || "Today"})`,
    money: true,
    icon: BadgeIndianRupee,
    path: "/admin/accountant/orders-gmv",
    permission: "accountant",
    footnote: (period) => PERIOD_COMPARE[period] || "vs yesterday",
  },
  {
    key: "revenueToday",
    label: "Platform Revenue",
    money: true,
    icon: TrendingUp,
    path: "/admin/wallet",
    permission: "wallet",
    footnote: (period) => PERIOD_COMPARE[period] || "vs yesterday",
  },
  {
    key: "ordersToday",
    label: (period) => `Total Orders (${PERIOD_SUFFIX[period] || "Today"})`,
    money: false,
    icon: ShoppingBag,
    path: "/admin/orders/all",
    permission: "orders",
    footnote: (period) => PERIOD_COMPARE[period] || "vs yesterday",
  },
  {
    key: "activeSellers",
    label: "Active Sellers",
    money: false,
    icon: Users,
    path: "/admin/sellers/active",
    permission: "sellers",
    footnote: "approved & active",
  },
  {
    key: "activeShops",
    label: "Active Shops",
    money: false,
    icon: Store,
    path: "/admin/sellers/active",
    permission: "sellers",
    footnote: "verified & open",
  },
  {
    key: "newCustomersToday",
    label: "New Customers",
    money: false,
    icon: UserPlus,
    path: "/admin/customers",
    permission: "customers",
    footnote: (period) => PERIOD_COMPARE[period] || "vs yesterday",
  },
  {
    key: "deliveryPartners",
    label: "Delivery Partners",
    money: false,
    icon: Bike,
    path: "/admin/delivery-boys/active",
    permission: "delivery",
    footnote: "", // dynamic: online count
  },
  {
    key: "pendingApprovals",
    label: "Pending Approvals",
    money: false,
    icon: ClipboardCheck,
    path: "/admin/sellers/pending",
    permission: "sellers",
    footnote: "need attention",
    warnWhenPositive: true,
  },
  {
    key: "openDisputes",
    label: "Open Disputes",
    money: false,
    icon: AlertTriangle,
    path: "/admin/disputes",
    permission: "orders",
    footnote: "need resolution",
    warnWhenPositive: true,
  },
  {
    key: "businessHealth",
    label: "Business Health",
    money: false,
    icon: HeartPulse,
    path: null,
    footnote: "", // dynamic: label
  },
];

const KpiStrip = ({ kpis, approvalCenter, period = "daily" }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  if (!kpis) return null;

  // user.role is always the literal 'admin' app-section role, including for
  // scoped staff (see AdminAuth.jsx) — adminRole carries the real Admin
  // document role (accountant, operator_l1, etc.).
  const effectiveRole = user?.adminRole ?? user?.role;
  const isSuperAdminOrAdmin = effectiveRole === "superadmin" || effectiveRole === "admin" || !effectiveRole;
  const canAccess = (perm) => {
    if (!perm) return true;
    if (isSuperAdminOrAdmin) return true;
    return user?.allowedPermissions?.includes(perm);
  };

  const pending = pendingTarget(approvalCenter, canAccess);

  return (
    <KpiGrid className="grid-cols-2 lg:grid-cols-5">
      {CARDS.map((card) => {
        const kpi = kpis[card.key] || {};
        let value;
        if (card.key === "businessHealth") {
          value = kpi.value === null || kpi.value === undefined ? "—" : `${kpi.value}%`;
        } else if (card.money) {
          value = inr(kpi.value);
        } else {
          value = Number(kpi.value || 0).toLocaleString("en-IN");
        }

        const label = typeof card.label === "function" ? card.label(period) : card.label;
        let footnote = typeof card.footnote === "function" ? card.footnote(period) : card.footnote;
        if (card.key === "deliveryPartners") {
          footnote = `${Number(kpi.online || 0).toLocaleString("en-IN")} online now`;
        }
        if (card.key === "businessHealth") {
          footnote = kpi.label || "";
        }

        const target = card.key === "pendingApprovals" && pending ? pending.link : null;
        const allowed = Boolean(target || (card.path && canAccess(card.permission)));
        const isWarning = card.warnWhenPositive && Number(kpi.value) > 0;

        return (
          <KpiCell
            key={card.key}
            icon={card.icon}
            label={label}
            value={value}
            trendPct={kpi.trendPct}
            footnote={footnote}
            warn={isWarning}
            onClick={allowed ? () => navigate(target || card.path) : undefined}
          />
        );
      })}
    </KpiGrid>
  );
};

export default KpiStrip;
