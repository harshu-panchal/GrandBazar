import React from "react";
import { DashCard as Card } from "@shared/components/dashboard/common";
import { inr } from "@shared/components/dashboard/common";

const TopCategories = ({ topCategories }) => {
  const list = topCategories || [];

  return (
    <Card title="Top Selling Categories" subtitle="This month" className="h-full">
      {list.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-4">No category data yet</p>
      ) : (
        <ul className="space-y-1">
          {list.map((cat, i) => (
            <li key={cat.id} className="flex items-center gap-3">
              <span className="h-7 w-7 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold flex items-center justify-center shrink-0">
                {i + 1}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">{cat.name}</p>
                <p className="text-xs text-slate-500">{cat.units} units sold</p>
              </div>
              <p className="text-sm font-semibold text-slate-900 shrink-0">{inr(cat.revenue)}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

export default TopCategories;
