import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import PageHeader from "@shared/components/ui/PageHeader";
import StatCard from "@shared/components/ui/StatCard";
import {
  HiOutlineShoppingCart,
  HiOutlineTruck,
  HiOutlineClipboardDocumentCheck,
  HiOutlineBanknotes,
  HiOutlineClock,
  HiOutlineExclamationTriangle,
} from "react-icons/hi2";
import { toast } from "sonner";
import { useAuth } from "@core/context/AuthContext";
import { adminApi } from "../services/adminApi";
import { formatOrderId } from "@/shared/utils/orderId";

const formatMoney = (value) => `₹${Number(value || 0).toLocaleString("en-IN")}`;
const formatTime = (value) =>
  value ? new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

const OPERATOR_ROLE_NAMES = ["operator_l1", "operator_l2", "operator_l3", "operator_l4"];
const CAPABILITY_ROWS = [
  { label: "Monitor orders & own audit log", key: "operations.monitor" },
  { label: "Reroute, reschedule, assign rider, credit within limit", key: "operations.intervene" },
  { label: "Shop controls, reassign store, approve L2 requests", key: "operations.manage_shops" },
  { label: "Payments & settlement, Maker-Checker approvals", key: "operations.payments" },
];

// Operations Console — the mock's tiered live-ops screen, rebuilt on real
// data: unassigned/active orders from the existing delivery endpoints, the
// credit/refund + Maker-Checker flow from Phase 2, and the unified audit
// log from Phase 4. Deliberately has no "zone load" panel — this app has
// no zone concept, so that panel would have to be fabricated data.
const OperationsConsole = () => {
  const { user } = useAuth();
  // user.role is always the literal 'admin' app-section role, including for
  // scoped staff (see AdminAuth.jsx) — adminRole carries the real Admin
  // document role (accountant, operator_l1, etc.). Without this, every
  // operator tier saw the Owner's unscoped view (roles matrix, full
  // approvals access) regardless of their actual permissions.
  const effectiveRole = user?.adminRole ?? user?.role;
  const isOwner = effectiveRole === "admin" || effectiveRole === "superadmin";
  const can = useCallback((key) => isOwner || (user?.allowedPermissions || []).includes(key), [isOwner, user]);

  const [unassigned, setUnassigned] = useState({ items: [], total: 0 });
  const [fleet, setFleet] = useState({ items: [], total: 0 });
  const [exceptions, setExceptions] = useState([]);
  const [approvals, setApprovals] = useState({ items: [], total: 0 });
  const [auditLog, setAuditLog] = useState({ items: [] });
  const [roles, setRoles] = useState([]);
  const [myMoneyLimit, setMyMoneyLimit] = useState(undefined); // undefined = not loaded yet
  const [loading, setLoading] = useState(true);

  const [creditForm, setCreditForm] = useState({ orderId: "", amount: "", reason: "", type: "credit" });
  const [submittingCredit, setSubmittingCredit] = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      // Confirmed decision: escalated requests route to Admin specifically,
      // not L3/L4 — this queue is now Admin-only server-side too (see
      // adminAuth.js's /operations/approvals routes).
      const wantsApprovals = isOwner;
      // allSettled, not all: a lower tier that's missing one permission (or a
      // single flaky call) must not blank the entire console for every other
      // panel it IS allowed to see — Promise.all previously meant one 403
      // (e.g. operator_l1 lacking a permission some panel needed) failed
      // everything.
      const [unassignedRes, fleetRes, auditRes, approvalsRes, exceptionsRes] = await Promise.allSettled([
        adminApi.getUnassignedOrders({ limit: 10 }),
        adminApi.getActiveFleet({ limit: 10 }),
        adminApi.getOperationsAuditLog({ limit: 10 }),
        wantsApprovals ? adminApi.getOperationsApprovals({ status: "pending", limit: 10 }) : Promise.resolve(null),
        adminApi.getExceptionQueue(),
      ]);

      if (unassignedRes.status === "fulfilled" && unassignedRes.value?.data?.success) {
        setUnassigned(unassignedRes.value.data.result || { items: [], total: 0 });
      }
      if (fleetRes.status === "fulfilled" && fleetRes.value?.data?.success) {
        setFleet(fleetRes.value.data.result || { items: [], total: 0 });
      }
      if (auditRes.status === "fulfilled" && auditRes.value?.data?.success) {
        setAuditLog(auditRes.value.data.result || { items: [] });
      }
      if (approvalsRes.status === "fulfilled" && approvalsRes.value?.data?.success) {
        setApprovals(approvalsRes.value.data.result || { items: [], total: 0 });
      }
      if (exceptionsRes.status === "fulfilled" && exceptionsRes.value?.data?.success) {
        setExceptions(exceptionsRes.value.data.result || []);
      }

      const failed = [unassignedRes, fleetRes, auditRes, approvalsRes, exceptionsRes].find((r) => r.status === "rejected");
      if (failed) {
        toast.error(failed.reason?.response?.data?.message || "Some Operations Console panels failed to load");
      }

      if (isOwner) {
        const rolesRes = await adminApi.getAdminRoles();
        if (rolesRes?.data?.success) {
          const all = rolesRes.data.result || rolesRes.data.results || [];
          setRoles(all.filter((r) => OPERATOR_ROLE_NAMES.includes(r.name)));
        }
      } else {
        // /admin/profile is open to any admin-scoped token (see
        // allowRoles("admin") — custom staff roles included), unlike
        // /admin/roles which is superadmin-only, so this is how a non-owner
        // operator finds out their own tier's actual ₹ limit.
        const profileRes = await adminApi.getProfile();
        if (profileRes?.data?.success) {
          const limit = profileRes.data.result?.customRoleId?.moneyLimit;
          setMyMoneyLimit(limit === null || limit === undefined ? null : Number(limit));
        }
      }
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to load Operations Console");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleCreditSubmit = async (e) => {
    e.preventDefault();
    if (!creditForm.orderId.trim() || !(Number(creditForm.amount) > 0) || !creditForm.reason.trim()) {
      toast.error("Order ID, amount and a reason are all required");
      return;
    }
    setSubmittingCredit(true);
    try {
      const res = await adminApi.createOperationsCredit(creditForm);
      const result = res.data?.result;
      if (result?.executed) {
        toast.success(`Credit of ${formatMoney(result.amount)} issued`);
      } else {
        toast.success("Above your limit — sent for approval to the next tier");
      }
      setCreditForm({ orderId: "", amount: "", reason: "", type: "credit" });
      fetchAll();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to submit credit/refund");
    } finally {
      setSubmittingCredit(false);
    }
  };

  const handleReview = async (id, approve) => {
    try {
      if (approve) {
        await adminApi.approveOperationsApproval(id);
        toast.success("Approved — credit issued");
      } else {
        const note = window.prompt("Reason for rejecting this request?");
        if (!note || !note.trim()) {
          toast.error("A reason is required to reject");
          return;
        }
        await adminApi.rejectOperationsApproval(id, note);
        toast.success("Rejected");
      }
      fetchAll();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to review request");
    }
  };

  // "Acknowledge" (claim), scoped to exceptions: the automated pipeline
  // handles every routine order with no operator involved at all, so
  // there's nothing meaningful to acknowledge on those — this just lets one
  // operator claim a stuck order so the team doesn't duplicate effort.
  const handleAcknowledgeException = async (id) => {
    try {
      await adminApi.acknowledgeException(id);
      fetchAll();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to acknowledge exception");
    }
  };

  // Manual close for an exception the operator resolved out-of-band (a
  // phone call, not a system action) — see exceptionQueueService.js. Most
  // entries close themselves once the underlying stall clears; this is
  // only for the ones that need a human to say "handled".
  const handleResolveException = async (id) => {
    const note = window.prompt("How was this resolved? (required)");
    if (!note || !note.trim()) {
      toast.error("A reason is required to resolve an exception");
      return;
    }
    try {
      await adminApi.resolveException(id, note);
      toast.success("Exception resolved");
      fetchAll();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to resolve exception");
    }
  };

  const EXCEPTION_REASON_LABELS = {
    seller_timeout: "Seller not responding",
    otp_handoff_failed: "OTP handoff stuck",
  };

  const moneyLimitLabel = useMemo(() => {
    if (isOwner) return "Unlimited";
    if (myMoneyLimit === undefined) return "Loading…";
    if (myMoneyLimit === null) return "Unlimited";
    if (myMoneyLimit === 0) return "No credit/refund access";
    return formatMoney(myMoneyLimit);
  }, [isOwner, myMoneyLimit]);

  if (loading && !unassigned.items.length && !fleet.items.length) {
    return <div className="p-6 text-sm text-slate-500">Loading Operations Console…</div>;
  }

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Operations Console"
        description="Live order-ops view scoped to your tier — monitor, intervene, approve."
        badge={<Badge variant="info">Operations</Badge>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Unassigned Orders" value={unassigned.total} icon={HiOutlineShoppingCart} color="text-amber-600" bg="bg-amber-50" />
        <StatCard label="Active Deliveries" value={fleet.total} icon={HiOutlineTruck} color="text-sky-600" bg="bg-sky-50" />
        {isOwner && (
          <StatCard label="Pending Approvals" value={approvals.total} icon={HiOutlineClipboardDocumentCheck} color="text-red-600" bg="bg-red-50" />
        )}
        <StatCard label="Your Credit Limit" value={moneyLimitLabel} icon={HiOutlineBanknotes} color="text-emerald-600" bg="bg-emerald-50" />
        <StatCard label="Action Required" value={exceptions.length} icon={HiOutlineExclamationTriangle} color="text-orange-600" bg="bg-orange-50" />
      </div>

      {exceptions.length > 0 && (
        <Card className="border-none shadow-sm border-l-4 border-orange-400">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">Action Required</h3>
            <p className="text-xs text-slate-400 mt-1">
              Orders where the automated flow stalled waiting on a seller or a delivery handoff — step in manually, then resolve.
            </p>
          </div>
          <ul className="divide-y divide-gray-100">
            {exceptions.map((ex) => (
              <li key={ex._id} className="flex items-center justify-between px-4 py-3 text-sm gap-3">
                <div>
                  <Link to={`/admin/orders/view/${ex.orderCode || ex.orderId}`} className="font-bold text-slate-900 hover:text-primary-600 underline-offset-2 hover:underline">
                    #{formatOrderId(ex.orderCode || ex.orderId)}
                  </Link>
                  <span className="text-slate-400"> · {EXCEPTION_REASON_LABELS[ex.reason] || ex.reason}</span>
                  <div className="text-slate-400 text-xs">
                    Since {formatTime(ex.enteredExceptionAt)}
                    {ex.acknowledgedBy && <> · Claimed by {ex.acknowledgedBy.name}</>}
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  {!ex.acknowledgedBy && (
                    <button onClick={() => handleAcknowledgeException(ex._id)} className="px-3 py-1.5 bg-slate-100 text-slate-600 rounded-lg text-xs font-medium whitespace-nowrap">
                      Acknowledge
                    </button>
                  )}
                  <button onClick={() => handleResolveException(ex._id)} className="px-3 py-1.5 bg-orange-50 text-orange-700 rounded-lg text-xs font-medium whitespace-nowrap">
                    Resolve
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="border-none shadow-sm">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">Unassigned Orders</h3>
          </div>
          <ul className="divide-y divide-gray-100">
            {unassigned.items.length === 0 ? (
              <li className="px-4 py-6 text-center text-slate-400 text-sm">Nothing waiting for a rider.</li>
            ) : (
              unassigned.items.map((o) => (
                <li key={o.id} className="flex items-center justify-between px-4 py-3 text-sm">
                  <div>
                    <Link to={`/admin/orders/view/${o.id}`} className="font-bold text-slate-900 hover:text-primary-600 underline-offset-2 hover:underline">#{o.id}</Link>
                    <span className="text-slate-400"> · {o.seller?.name} · {o.customer?.name}</span>
                  </div>
                  <span className="text-slate-400">{formatTime(o.createdAt)}</span>
                </li>
              ))
            )}
          </ul>
        </Card>

        <Card className="border-none shadow-sm">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">Active Fleet</h3>
          </div>
          <ul className="divide-y divide-gray-100">
            {fleet.items.length === 0 ? (
              <li className="px-4 py-6 text-center text-slate-400 text-sm">No riders currently out on delivery.</li>
            ) : (
              fleet.items.map((f) => (
                <li key={f.id} className="flex items-center justify-between px-4 py-3 text-sm">
                  <div>
                    <b>{f.deliveryBoy?.name}</b>
                    <span className="text-slate-400"> · </span>
                    <Link to={`/admin/orders/view/${f.id}`} className="font-bold text-slate-900 hover:text-primary-600 underline-offset-2 hover:underline">#{f.id}</Link>
                    <span className="text-slate-400"> · {f.seller?.name}</span>
                  </div>
                  <Badge variant="info">{f.status}</Badge>
                </li>
              ))
            )}
          </ul>
        </Card>
      </div>

      {can("operations.intervene") && (
        <Card className="border-none shadow-sm">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">Issue Credit / Refund</h3>
          </div>
          <form onSubmit={handleCreditSubmit} className="p-4 flex flex-wrap gap-3 items-end">
            <input
              type="text" placeholder="Order ID" value={creditForm.orderId}
              onChange={(e) => setCreditForm((p) => ({ ...p, orderId: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-500/30 min-w-[160px]"
            />
            <select
              value={creditForm.type}
              onChange={(e) => setCreditForm((p) => ({ ...p, type: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
            >
              <option value="credit">Credit</option>
              <option value="refund">Refund</option>
            </select>
            <input
              type="number" placeholder="Amount ₹" value={creditForm.amount}
              onChange={(e) => setCreditForm((p) => ({ ...p, amount: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none w-32"
            />
            <input
              type="text" placeholder="Reason (required)" value={creditForm.reason}
              onChange={(e) => setCreditForm((p) => ({ ...p, reason: e.target.value }))}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none flex-1 min-w-[200px]"
            />
            <button type="submit" disabled={submittingCredit} className="px-4 py-2 bg-brand-600 text-white rounded-xl text-sm font-medium disabled:opacity-50">
              {submittingCredit ? "Submitting…" : "Submit"}
            </button>
          </form>
          <p className="px-4 pb-4 text-xs text-slate-500">Above your role's money limit, this is sent to the next tier for approval instead of executing.</p>
        </Card>
      )}

      {isOwner && (
        <Card className="border-none shadow-sm">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">Approval Queue</h3>
          </div>
          <ul className="divide-y divide-gray-100">
            {approvals.items.length === 0 ? (
              <li className="px-4 py-6 text-center text-slate-400 text-sm">Nothing pending.</li>
            ) : (
              approvals.items.map((a) => (
                <li key={a._id} className="flex items-center justify-between px-4 py-3 text-sm gap-3">
                  <div className="flex-1">
                    <b>{formatMoney(a.amount)}</b> {a.type} · #{formatOrderId(a.orderId)}
                    <div className="text-slate-400 text-xs">{a.reason} · requested by {a.requestedBy?.name}</div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => handleReview(a._id, true)} className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-medium">Approve</button>
                    <button onClick={() => handleReview(a._id, false)} className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs font-medium">Reject</button>
                  </div>
                </li>
              ))
            )}
          </ul>
        </Card>
      )}

      <Card className="border-none shadow-sm">
        <div className="p-4 border-b border-gray-100">
          <h3 className="font-semibold text-slate-800">{isOwner ? "Audit Log" : "Your Audit Log"}</h3>
        </div>
        <ul className="divide-y divide-gray-100">
          {auditLog.items.length === 0 ? (
            <li className="px-4 py-6 text-center text-slate-400 text-sm">No actions logged yet.</li>
          ) : (
            auditLog.items.map((log) => (
              <li key={log._id} className="flex items-center justify-between px-4 py-3 text-sm gap-3">
                <div>
                  <b>{log.actorId?.name || "Unknown"}</b>
                  <span className="text-slate-400"> · {log.action.replace(/_/g, " ")} {log.orderId ? `· #${formatOrderId(log.orderId)}` : ""}</span>
                  {log.reason && <div className="text-slate-400 text-xs">{log.reason}</div>}
                </div>
                <span className="text-slate-400 flex items-center gap-1 whitespace-nowrap"><HiOutlineClock className="w-3.5 h-3.5" />{formatTime(log.createdAt)}</span>
              </li>
            ))
          )}
        </ul>
      </Card>

      {isOwner && roles.length > 0 && (
        <Card className="border-none shadow-sm">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-slate-800">Operator Permission Matrix</h3>
            <p className="text-xs text-slate-400 mt-1">Read-only — edit under Staff &amp; Roles.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 border-b border-gray-100">
                  <th className="px-4 py-3">Capability</th>
                  {roles.map((r) => <th key={r._id} className="px-4 py-3">{r.label}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {CAPABILITY_ROWS.map((row) => (
                  <tr key={row.key}>
                    <td className="px-4 py-3">{row.label}</td>
                    {roles.map((r) => (
                      <td key={r._id} className="px-4 py-3 text-center">
                        {(r.permissions || []).includes(row.key) ? "●" : "○"}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td className="px-4 py-3">Money limit</td>
                  {roles.map((r) => (
                    <td key={r._id} className="px-4 py-3 text-center">
                      {r.moneyLimit === null || r.moneyLimit === undefined ? "Unlimited" : formatMoney(r.moneyLimit)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-4 py-3">2FA required</td>
                  {roles.map((r) => (
                    <td key={r._id} className="px-4 py-3 text-center">{r.requiresTwoFactor ? "●" : "○"}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};

export default OperationsConsole;
