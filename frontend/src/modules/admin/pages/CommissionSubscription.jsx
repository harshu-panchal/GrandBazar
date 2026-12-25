import React, { useEffect, useState, useCallback } from "react";
import { useNavigate, Link } from "react-router-dom";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import PageHeader from "@shared/components/ui/PageHeader";
import StatCard from "@shared/components/ui/StatCard";
import { HiOutlineReceiptPercent, HiOutlineDocumentText, HiOutlineUserGroup, HiOutlineClock, HiOutlineArrowDownTray, HiOutlineCurrencyRupee } from "react-icons/hi2";
import { toast } from "sonner";
import { adminApi } from "../services/adminApi";

const formatMoney = (value) => `₹${Number(value || 0).toLocaleString("en-IN")}`;

const CommissionSubscription = () => {
  const navigate = useNavigate();
  const [cityCommissions, setCityCommissions] = useState([]);
  const [overview, setOverview] = useState(null);
  const [accountantOverview, setAccountantOverview] = useState(null);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [cityRes, overviewRes, paymentsRes, accRes] = await Promise.all([
        adminApi.getCityCommissions(),
        adminApi.getSubscriptionOverview(),
        adminApi.getSubscriptionPayments({ status: "CAPTURED", limit: 100 }),
        adminApi.getAccountantOverview?.() ?? Promise.resolve(null),
      ]);
      if (cityRes?.data?.success) setCityCommissions(cityRes.data.result || cityRes.data.results || []);
      if (overviewRes?.data?.success) setOverview(overviewRes.data.result);
      if (accRes?.data?.success) setAccountantOverview(accRes.data.result);
      if (paymentsRes?.data?.success) {
        const result = paymentsRes.data.result || {};
        setPayments(result.items || result.payments || (Array.isArray(result) ? result : []));
      }
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to load commission & subscription data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const totalCommissionEarned = Number(accountantOverview?.revenue?.commission ?? accountantOverview?.commission ?? 0);
  const totalSubscriptionRevenue = Number(
    accountantOverview?.revenue?.subscription ??
      payments.reduce((acc, p) => acc + Number(p.amount || 0), 0),
  );

  const handleExportCsv = () => {
    const rows = [
      ["Type", "Name / Seller", "Plan / City", "Amount", "Date"],
      ...cityCommissions.map((c) => [
        "Commission Rate",
        c.cityName || c.cityKey,
        c.applyCommission && c.enabled ? "Active" : "Inactive",
        c.adminCommissionType === "percentage" ? `${c.adminCommissionValue}%` : c.adminCommissionValue,
        "",
      ]),
      ...payments.map((p) => [
        "Subscription Payment",
        p.sellerId?.shopName || p.sellerId?.name || "Seller",
        p.planSnapshot?.name || "Plan",
        p.amount || 0,
        p.createdAt ? new Date(p.createdAt).toISOString() : "",
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "commission-subscription-report.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Commission & Subscription"
        description="City-wise commission rates and seller subscription revenue — accountant overview."
        badge={<Badge variant="info">Accountant</Badge>}
        actions={
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
          >
            <HiOutlineArrowDownTray className="w-4 h-4" />
            Export CSV
          </button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <div onClick={() => navigate("/admin/accountant/orders-gmv")} className="cursor-pointer transition-transform hover:-translate-y-0.5">
          <StatCard label="Total Commission Earned" value={formatMoney(totalCommissionEarned)} icon={HiOutlineCurrencyRupee} color="text-indigo-600" bg="bg-indigo-50" />
        </div>
        <div onClick={() => navigate("/admin/sellers/subscriptions?tab=payments")} className="cursor-pointer transition-transform hover:-translate-y-0.5">
          <StatCard label="Total Subscription Revenue" value={formatMoney(totalSubscriptionRevenue)} icon={HiOutlineReceiptPercent} color="text-emerald-600" bg="bg-emerald-50" />
        </div>
        <div onClick={() => navigate("/admin/accountant/orders-gmv")} className="cursor-pointer transition-transform hover:-translate-y-0.5">
          <StatCard label="Combined Platform Total" value={formatMoney(totalCommissionEarned + totalSubscriptionRevenue)} icon={HiOutlineCurrencyRupee} color="text-brand-600" bg="bg-brand-50" />
        </div>
      </div>

      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div onClick={() => navigate("/admin/sellers/subscriptions")} className="cursor-pointer transition-transform hover:-translate-y-0.5">
            <StatCard label="Active Subscriptions" value={overview.activeSubscriptions} icon={HiOutlineUserGroup} color="text-brand-600" bg="bg-brand-50" />
          </div>
          <div onClick={() => navigate("/admin/sellers/subscriptions?tab=plans")} className="cursor-pointer transition-transform hover:-translate-y-0.5">
            <StatCard label="Active Plans" value={`${overview.activePlanCount} / ${overview.planCount}`} icon={HiOutlineDocumentText} color="text-violet-600" bg="bg-violet-50" />
          </div>
          <div onClick={() => navigate("/admin/sellers/subscriptions?tab=payments")} className="cursor-pointer transition-transform hover:-translate-y-0.5">
            <StatCard label="Captured Payments" value={overview.capturedRazorpayPayments} icon={HiOutlineReceiptPercent} color="text-emerald-600" bg="bg-emerald-50" />
          </div>
          <div onClick={() => navigate("/admin/sellers/subscriptions?tab=requests")} className="cursor-pointer transition-transform hover:-translate-y-0.5">
            <StatCard label="Pending Payment Requests" value={overview.pendingRequests} icon={HiOutlineClock} color="text-amber-600" bg="bg-amber-50" />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="border-none shadow-sm">
          <div className="p-4 border-b border-gray-100 flex items-center justify-between">
            <h3 className="font-semibold text-slate-800">Commission — city-wise rates</h3>
            <Link to="/admin/accountant/orders-gmv" className="text-xs font-semibold text-brand-600 hover:underline">
              View Commission History →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 border-b border-gray-100">
                  <th className="px-4 py-3">City</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Commission</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr><td colSpan={3} className="px-4 py-6 text-center text-slate-400">Loading…</td></tr>
                ) : cityCommissions.length === 0 ? (
                  <tr><td colSpan={3} className="px-4 py-6 text-center text-slate-400">No city commission rates configured.</td></tr>
                ) : (
                  cityCommissions.map((row) => (
                    <tr key={row._id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-700">{row.cityName || row.cityKey}</td>
                      <td className="px-4 py-3">
                        <Badge variant={row.applyCommission && row.enabled ? "success" : "gray"}>
                          {row.applyCommission && row.enabled ? "Active" : "Inactive"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {row.adminCommissionType === "percentage"
                          ? `${row.adminCommissionValue}%`
                          : formatMoney(row.adminCommissionValue)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="border-none shadow-sm">
          <div className="p-4 border-b border-gray-100 flex items-center justify-between">
            <h3 className="font-semibold text-slate-800">Subscription — payment history</h3>
            <Link to="/admin/sellers/subscriptions" className="text-xs font-semibold text-brand-600 hover:underline">
              Manage Subscriptions →
            </Link>
          </div>
          <ul className="divide-y divide-gray-100 max-h-96 overflow-y-auto">
            {payments.length === 0 ? (
              <li className="px-4 py-6 text-center text-slate-400 text-sm">No subscription payments yet.</li>
            ) : (
              payments.map((p) => (
                <li key={p._id} className="flex items-center justify-between px-4 py-3 text-sm">
                  <div>
                    <span className="text-slate-700 font-medium block">
                      {p.sellerId?.shopName || p.sellerId?.name || "Seller"} · {p.planSnapshot?.name || "Plan"}
                    </span>
                    {p.createdAt && (
                      <span className="text-xs text-slate-400">
                        {new Date(p.createdAt).toLocaleDateString("en-IN")}
                      </span>
                    )}
                  </div>
                  <span className="font-semibold">{formatMoney(p.amount)}</span>
                </li>
              ))
            )}
          </ul>
        </Card>
      </div>

      <p className="text-xs font-bold uppercase text-slate-400">This ledger is always shown apart from seller GMV.</p>
    </div>
  );
};

export default CommissionSubscription;
