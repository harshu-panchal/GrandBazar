import React from "react";
import {
  Users,
  Store,
  CheckCircle2,
  XCircle,
  Clock,
  Ban,
  FileWarning,
  CalendarClock,
} from "lucide-react";
import { DashCard as Card } from "@shared/components/dashboard/common";
import { IconChip } from "@shared/components/dashboard/common";

const Row = ({ icon: Icon, chip, label, value, accent }) => (
  <div className="flex items-center gap-3">
    <IconChip icon={Icon} className={chip} />
    <span className="text-xs text-slate-600 flex-1">{label}</span>
    <span className={`text-sm font-semibold ${accent || "text-slate-900"}`}>
      {Number(value || 0).toLocaleString("en-IN")}
    </span>
  </div>
);

const SellerShopOverview = ({ sellerShopOverview }) => {
  if (!sellerShopOverview) return null;
  const s = sellerShopOverview;

  return (
    <Card title="Seller & Shop Overview" className="h-full">
      <div className="space-y-1">
        <Row icon={Users} chip="bg-slate-100 text-slate-500" label="Total Sellers" value={s.totalSellers} />
        <Row icon={CheckCircle2} chip="bg-emerald-50 text-emerald-600" label="Approved Sellers" value={s.approvedSellers} accent="text-emerald-600" />
        <Row icon={XCircle} chip="bg-red-50 text-red-500" label="Rejected Sellers" value={s.rejectedSellers} accent="text-red-500" />
        <Row icon={FileWarning} chip="bg-amber-50 text-amber-600" label="KYC Pending" value={s.kycPending} accent="text-amber-600" />
        <Row icon={Clock} chip="bg-amber-50 text-amber-600" label="Shops Pending Approval" value={s.shopsPendingApproval} />
        <Row icon={Store} chip="bg-slate-100 text-slate-500" label="Active Shops" value={s.activeShops} />
        <Row icon={Ban} chip="bg-slate-100 text-slate-500" label="Suspended Shops" value={s.suspendedShops} />
        <Row icon={CalendarClock} chip="bg-slate-100 text-slate-500" label="Expiring Subscriptions (30d)" value={s.expiringSubscriptions} />
      </div>
    </Card>
  );
};

export default SellerShopOverview;
