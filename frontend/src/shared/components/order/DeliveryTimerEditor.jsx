import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Clock } from "lucide-react";
import OrderTimerChip from "./OrderTimerChip";

// datetime-local wants local "YYYY-MM-DDTHH:mm"; the API stores UTC ISO.
const toLocalInput = (iso) => {
  const d = iso ? new Date(iso) : new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
};

const fmt = (iso) => (iso ? new Date(iso).toLocaleString() : "—");

/**
 * Seller/admin control for one order's delivery countdown.
 * Omit onSubmit for a read-only view. onSubmit({ startAt, limitHours, reason }) must return a promise that
 * rejects on failure (the caller shows the toast).
 */
// variant="button": just an action button (for dense action rows) instead of the info row.
const DeliveryTimerEditor = ({ order, onSubmit, variant = "row", buttonClassName = "" }) => {
  const timer = order?.deliveryTimer || {};
  const [open, setOpen] = useState(false);
  const [startAt, setStartAt] = useState("");
  const [limitHours, setLimitHours] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const openModal = () => {
    setStartAt(toLocalInput(timer.startAt));
    setLimitHours(String(timer.limitHours ?? 3));
    setReason("");
    setError("");
    setOpen(true);
  };

  const submit = async () => {
    setSaving(true);
    setError("");
    try {
      await onSubmit({
        startAt: new Date(startAt).toISOString(),
        limitHours: Number(limitHours),
        reason,
      });
      setOpen(false);
    } catch (e) {
      setError(e?.response?.data?.message || e?.message || "Failed to update delivery time");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {variant === "button" ? (
        <button type="button" onClick={openModal} className={buttonClassName}>
          <Clock className="h-4 w-4" />
          Edit time
        </button>
      ) : (
      <div className="mb-4 p-3 rounded-2xl bg-slate-50 ring-1 ring-slate-200 flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Delivery Time</p>
          <p className="text-xs font-semibold text-slate-700 mt-0.5">
            {timer.deadlineAt
              ? `Deliver by ${fmt(timer.deadlineAt)} (${timer.limitHours} hr from ${fmt(timer.startAt)})`
              : `${timer.limitHours ?? "—"} hr limit — starts when the seller accepts`}
            {timer.startSource === "manual" ? " · edited manually" : ""}
          </p>
          <OrderTimerChip order={order} className="mt-1" />
        </div>
        {onSubmit && <button
          type="button"
          onClick={openModal}
          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 shrink-0"
        >
          Edit
        </button>}
      </div>
      )}

      {open && createPortal(
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 space-y-3 shadow-xl">
            <h3 className="text-sm font-black text-slate-900">Edit delivery time</h3>
            <label className="block text-xs font-bold text-slate-600">
              Start time
              <input
                type="datetime-local"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold"
              />
            </label>
            <label className="block text-xs font-bold text-slate-600">
              Limit (hours)
              <input
                type="number"
                min="0.25"
                max="72"
                step="0.25"
                value={limitHours}
                onChange={(e) => setLimitHours(e.target.value)}
                className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold"
              />
            </label>
            <label className="block text-xs font-bold text-slate-600">
              Reason (optional)
              <input
                type="text"
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold"
              />
            </label>
            {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setOpen(false)} className="px-3 py-2 rounded-lg text-xs font-bold text-slate-600">
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || !startAt}
                onClick={submit}
                className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-900 text-white disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default DeliveryTimerEditor;
