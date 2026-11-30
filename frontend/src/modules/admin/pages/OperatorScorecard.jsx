import React, { useEffect, useState, useCallback } from "react";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import PageHeader from "@shared/components/ui/PageHeader";
import { toast } from "sonner";
import { adminApi } from "../services/adminApi";

const formatDay = (day) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

const formatMinutes = (seconds) => {
  if (seconds === null || seconds === undefined) return "—";
  const minutes = Math.round(seconds / 60);
  return minutes < 1 ? "<1 min" : `${minutes} min`;
};

const formatTime = (value) =>
  value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—";

// BRD OPR-52, rebuilt against what the automated system actually tracks —
// see operatorAnalyticsService.js's header comment for what changed and
// why (no manual-call/completion-call concept survives Phases 3/6/7).
// Admin-only (route gated on the "staff" sentinel permission, matching the
// backend's allowSuperAdminOnly on /admin/operations/scorecard).
const OperatorScorecard = () => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState(() => {
    const to = new Date();
    const from = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    return { fromDate: from.toISOString().slice(0, 10), toDate: to.toISOString().slice(0, 10) };
  });

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getOperatorScorecard(range);
      if (res?.data?.success) setRows(res.data.result || []);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to load operator scorecard");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.fromDate, range.toDate]);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Operator Scorecard"
        description="Per-operator, per-day activity — actions logged, exceptions handled, and login sessions."
        badge={<Badge variant="info">Admin only</Badge>}
      />

      <Card className="border-none shadow-sm">
        <div className="p-4 border-b border-gray-100 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">From</label>
            <input
              type="date" value={range.fromDate}
              onChange={(e) => setRange((p) => ({ ...p, fromDate: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">To</label>
            <input
              type="date" value={range.toDate}
              onChange={(e) => setRange((p) => ({ ...p, toDate: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500 border-b border-gray-100">
                <th className="px-4 py-3">Day</th>
                <th className="px-4 py-3">Operator</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Actions</th>
                <th className="px-4 py-3">Exceptions Resolved</th>
                <th className="px-4 py-3">Avg Resolution Time</th>
                <th className="px-4 py-3">Exceptions Claimed</th>
                <th className="px-4 py-3">Sessions</th>
                <th className="px-4 py-3">First Login</th>
                <th className="px-4 py-3">Last Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={10} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={10} className="px-4 py-8 text-center text-slate-400">No operator activity in this range.</td></tr>
              ) : (
                rows.map((row) => (
                  <tr key={`${row.operatorId}-${row.day}`}>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDay(row.day)}</td>
                    <td className="px-4 py-3 font-medium text-slate-800 whitespace-nowrap">{row.operatorName}</td>
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{row.operatorRole}</td>
                    <td className="px-4 py-3">{row.actionsCount}</td>
                    <td className="px-4 py-3">{row.exceptionsResolved}</td>
                    <td className="px-4 py-3">{formatMinutes(row.avgResolutionSeconds)}</td>
                    <td className="px-4 py-3">{row.exceptionsAcknowledged}</td>
                    <td className="px-4 py-3">{row.sessionCount}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatTime(row.firstLoginAt)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatTime(row.lastActiveAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export default OperatorScorecard;
