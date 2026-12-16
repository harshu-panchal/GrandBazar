import React from "react";
import { useNavigate } from "react-router-dom";
import { UserPlus, Users, Repeat, ShoppingBasket, Crown } from "lucide-react";
import { DashCard as Card } from "@shared/components/dashboard/common";
import { inr, TrendChip, IconChip, ViewAllLink } from "@shared/components/dashboard/common";

const Row = ({ icon, chip, label, value, trendPct }) => (
  <div className="flex items-center gap-3">
    <IconChip icon={icon} className={chip} />
    <span className="text-xs text-slate-600 flex-1 min-w-0 truncate">{label}</span>
    <span className="text-sm font-semibold text-slate-900">{value}</span>
    <span className="w-14 text-right">
      <TrendChip pct={trendPct} />
    </span>
  </div>
);

const CustomerOverview = ({ customerOverview }) => {
  const navigate = useNavigate();
  if (!customerOverview) return null;
  const c = customerOverview;

  return (
    <Card
      title="Customer Overview"
      subtitle="This Month"
      headerAction={<ViewAllLink onClick={() => navigate("/seller/orders")} />}
     
    >
      <div className="space-y-1">
        <Row
          icon={UserPlus}
          chip="bg-slate-100 text-slate-500"
          label="New Customers"
          value={c.newCustomers?.value ?? 0}
          trendPct={c.newCustomers?.trendPct}
        />
        <Row
          icon={Users}
          chip="bg-slate-100 text-slate-500"
          label="Repeat Customers"
          value={c.repeatCustomers?.value ?? 0}
          trendPct={c.repeatCustomers?.trendPct}
        />
        <Row
          icon={Repeat}
          chip="bg-slate-100 text-slate-500"
          label="Returning %"
          value={c.returningPct?.value === null || c.returningPct?.value === undefined ? "—" : `${c.returningPct.value}%`}
        />
        <Row
          icon={ShoppingBasket}
          chip="bg-slate-100 text-slate-500"
          label="Avg. Basket Size"
          value={inr(c.avgBasketSize?.value)}
        />
      </div>

      {c.topCustomer && (
        <div className="flex items-center gap-3 mt-2 pt-2 border-t border-slate-100">
          <IconChip icon={Crown} className="bg-primary/10 text-primary" />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-slate-500">Highest Spending Customer</p>
            <p className="text-xs font-semibold text-slate-900 truncate">{c.topCustomer.name}</p>
          </div>
          <span className="text-sm font-semibold text-slate-900">{inr(c.topCustomer.spend)}</span>
        </div>
      )}
    </Card>
  );
};

export default CustomerOverview;
