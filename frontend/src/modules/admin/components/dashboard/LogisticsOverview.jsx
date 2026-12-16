import React from "react";
import { Link } from "react-router-dom";
import { Truck, Package, MapPin } from "lucide-react";
import { DashCard as Card } from "@shared/components/dashboard/common";
import { IconChip } from "@shared/components/dashboard/common";

const MethodChip = ({ label, count, sharePct, icon: Icon, chip }) => (
  <div className="flex items-center gap-2 py-2">
    <IconChip icon={Icon} className={chip} />
    <span className="flex-1 min-w-0 truncate text-xs text-slate-600">{label}</span>
      <p className="text-sm font-semibold text-slate-900">
        {count} <span className="text-xs font-semibold text-slate-400">({sharePct}%)</span>
      </p>
  </div>
);

const LogisticsOverview = ({ logistics }) => {
  if (!logistics) return null;
  const m = logistics.methods || {};

  return (
    <Card
      title="Logistics Overview"
      subtitle="This month · delayed = delivery > 60 min (heuristic)"
     
      className="h-full"
    >
      <div className="divide-y divide-slate-100">
        <MethodChip
          label="Platform Logistics"
          count={m.platformLogistics?.count ?? 0}
          sharePct={m.platformLogistics?.sharePct ?? 0}
          icon={Truck}
          chip="bg-slate-100 text-slate-500"
        />
        <MethodChip
          label="Seller Self Delivery"
          count={m.sellerDelivery?.count ?? 0}
          sharePct={m.sellerDelivery?.sharePct ?? 0}
          icon={Package}
          chip="bg-slate-100 text-slate-500"
        />
        <MethodChip
          label="Customer Pickup"
          count={m.customerPickup?.count ?? 0}
          sharePct={m.customerPickup?.sharePct ?? 0}
          icon={MapPin}
          chip="bg-slate-100 text-slate-500"
        />
      </div>
      <div className="grid grid-cols-3 gap-2 mt-2 pt-2 border-t border-slate-100">
        <div>
          <p className="text-[10px] text-slate-500 font-semibold">Success rate</p>
          <p className="text-lg font-semibold text-emerald-600">
            {logistics.successRatePct != null ? `${logistics.successRatePct}%` : "—"}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-slate-500 font-semibold">Avg time</p>
          <p className="text-lg font-semibold text-slate-900">
            {logistics.avgDeliveryMinutes != null ? `${logistics.avgDeliveryMinutes}m` : "—"}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-slate-500 font-semibold">Delayed</p>
          <p className="text-lg font-semibold text-red-500">{logistics.delayedDeliveries ?? 0}</p>
        </div>
      </div>
      <Link
        to="/admin/tracking"
        className="mt-2 block text-center text-xs font-semibold text-primary hover:text-primary/80"
      >
        Live Logistics Map →
      </Link>
    </Card>
  );
};

export default LogisticsOverview;
