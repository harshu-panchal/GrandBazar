import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { DashCard as Card } from "@shared/components/dashboard/common";
import { formatInr } from "@/shared/utils/sellerOrderMoney";
import { inr, RangeSelect } from "@shared/components/dashboard/common";

const RevenueVsProfitChart = ({ revenueVsProfit, range, onRangeChange }) => {
  const data = revenueVsProfit?.data || [];

  return (
    <Card
      title="Revenue vs Profit"
      headerAction={
        <RangeSelect
          value={range}
          onChange={onRangeChange}
          options={[
            { value: "month", label: "This Month" },
            { value: "week", label: "This Week" },
          ]}
        />
      }
     
    >
      <div className="flex gap-6">
        <div>
          <p className="text-xs text-slate-500">Total Revenue</p>
          <p className="text-lg font-semibold tabular-nums text-slate-900">{inr(revenueVsProfit?.totalRevenue)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Total Profit</p>
          <p className="text-lg font-semibold tabular-nums text-emerald-600">{inr(revenueVsProfit?.totalProfit)}</p>
        </div>
      </div>
      <div className="relative min-h-44 w-full flex-1">
        <div className="absolute inset-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={1}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis
                dataKey="name"
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
                tick={{ fill: "#64748b", fontSize: 10, fontWeight: 600 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={52}
                tick={{ fill: "#64748b", fontSize: 11, fontWeight: 600 }}
                tickFormatter={(v) =>
                  v >= 1000 ? `₹${(v / 1000).toFixed(1).replace(/\.0$/, "")}K` : `₹${v}`
                }
              />
              <Tooltip
                formatter={(value, name) => [`₹${formatInr(value)}`, name === "revenue" ? "Revenue" : "Profit"]}
                contentStyle={{
                  backgroundColor: "white",
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <Legend
                formatter={(value) => (
                  <span className="text-xs font-semibold text-slate-600">
                    {value === "revenue" ? "Revenue" : "Profit"}
                  </span>
                )}
                iconType="circle"
                iconSize={8}
              />
              <Bar dataKey="revenue" fill="#cbd5e1" radius={[3, 3, 0, 0]} maxBarSize={14} />
              <Bar dataKey="profit" fill="#10b981" radius={[3, 3, 0, 0]} maxBarSize={14} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </Card>
  );
};

export default RevenueVsProfitChart;
