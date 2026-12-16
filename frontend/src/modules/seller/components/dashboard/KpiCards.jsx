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
import { inr, KpiGrid, KpiCell } from "@shared/components/dashboard/common";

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
    <KpiGrid className="grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
      {CARDS.map((card) => {
        const kpi = kpis[card.key] || {};
        const value = card.money ? inr(kpi.value) : Number(kpi.value || 0).toLocaleString("en-IN");
        const isWarning = card.warnWhenPositive && Number(kpi.value) > 0;
        return (
          <KpiCell
            key={card.key}
            icon={card.icon}
            label={card.label}
            value={value}
            trendPct={kpi.trendPct}
            footnote={card.footnote}
            warn={isWarning}
            onClick={() => navigate(card.path)}
          />
        );
      })}
    </KpiGrid>
  );
};

export default KpiCards;
