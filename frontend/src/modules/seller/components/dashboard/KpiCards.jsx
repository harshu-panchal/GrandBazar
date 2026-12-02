import React from "react";
import { useNavigate } from "react-router-dom";
import {
  BadgeIndianRupee,
  ShoppingBag,
  BarChart3,
  TrendingUp,
  ShoppingCart,
  Wallet,
} from "lucide-react";
import Card from "@shared/components/ui/Card";
import { cn } from "@/lib/utils";
import { inr, TrendChip, IconChip } from "@shared/components/dashboard/common";

const CARDS = [
  {
    key: "todaySales",
    label: "Today's Sales",
    money: true,
    icon: BadgeIndianRupee,
    path: "/seller/earnings",
    footnote: "vs yesterday",
  },
  {
    key: "todayOrders",
    label: "Total Orders",
    money: false,
    icon: ShoppingBag,
    path: "/seller/orders",
    footnote: "vs yesterday",
  },
  {
    key: "avgOrderValue",
    label: "Avg. Order Value",
    money: true,
    icon: BarChart3,
    path: "/seller/analytics",
    footnote: "vs yesterday",
  },
  {
    key: "netProfit",
    label: "Net Profit",
    money: true,
    icon: TrendingUp,
    path: "/seller/earnings",
    footnote: "vs yesterday",
  },
  {
    key: "pendingOrders",
    label: "Pending Orders",
    money: false,
    icon: ShoppingCart,
    path: "/seller/orders",
    footnote: "need attention",
    warnWhenPositive: true,
  },
  {
    key: "walletBalance",
    label: "Wallet Balance",
    money: true,
    icon: Wallet,
    path: "/seller/withdrawals",
    footnote: "Available Balance",
  },
];

const KpiCards = ({ kpis }) => {
  const navigate = useNavigate();
  if (!kpis) return null;

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
      {CARDS.map((card) => {
        const kpi = kpis[card.key] || {};
        const value = card.money ? inr(kpi.value) : Number(kpi.value || 0).toLocaleString("en-IN");
        const isWarning = card.warnWhenPositive && Number(kpi.value) > 0;
        return (
          <Card
            key={card.key}
            role="button"
            tabIndex={0}
            onClick={() => navigate(card.path)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                navigate(card.path);
              }
            }}
            contentClassName="p-3 min-w-0"
            className={cn(
              "border cursor-pointer hover:border-slate-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 min-w-0",
              isWarning ? "border-amber-200" : "border-slate-200",
            )}
          >
            <IconChip icon={card.icon} className={cn(isWarning ? "bg-amber-50 text-amber-600" : "bg-slate-100 text-slate-500", "h-7 w-7")} />
            <p className="text-[10px] font-semibold text-slate-400 mt-2 truncate">{card.label}</p>
            <p className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5 truncate" title={value}>{value}</p>
            <div className="flex items-center gap-1.5 mt-1 min-h-4 flex-wrap">
              <TrendChip pct={kpi.trendPct} />
              <span className={cn("text-[11px] text-slate-500", isWarning && "text-amber-600 font-medium")}>
                {card.footnote}
              </span>
            </div>
          </Card>
        );
      })}
    </div>
  );
};

export default KpiCards;
