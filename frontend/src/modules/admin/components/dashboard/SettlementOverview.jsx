import React from "react";
import { DashCard as Card } from "@shared/components/dashboard/common";
import { inr } from "@shared/components/dashboard/common";

const SettlementOverview = ({ settlements }) => {
  if (!settlements) return null;
  const pct = settlements.completedPct ?? 0;
  const counts = settlements.counts || {};

  return (
    <Card
      title="Settlement Overview"
      subtitle="Payouts (no invoice model — counts shown)"
     
      className="h-full"
    >
      <div className="space-y-1">
        <div>
          <p className="text-xs text-slate-500">Total Settlement Amount</p>
          <p className="text-2xl font-semibold text-slate-900 mt-0.5">{inr(settlements.totalAmount)}</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-[10px] font-semibold text-emerald-700">Completed</p>
            <p className="text-lg font-semibold text-emerald-700">{inr(settlements.completedAmount)}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-amber-700">Pending</p>
            <p className="text-lg font-semibold text-amber-700">{inr(settlements.pendingAmount)}</p>
          </div>
        </div>
        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="text-slate-500">Completion</span>
            <span className="font-semibold text-slate-700">{pct}%</span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center">
          <div>
            <p className="text-[10px] text-slate-400 font-semibold">Total</p>
            <p className="text-sm font-semibold text-slate-800">{counts.total ?? 0}</p>
          </div>
          <div>
            <p className="text-[10px] text-slate-400 font-semibold">Paid</p>
            <p className="text-sm font-semibold text-emerald-600">{counts.completed ?? 0}</p>
          </div>
          <div>
            <p className="text-[10px] text-slate-400 font-semibold">Pending</p>
            <p className="text-sm font-semibold text-amber-600">{counts.pending ?? 0}</p>
          </div>
        </div>
      </div>
    </Card>
  );
};

export default SettlementOverview;
