import React, { useEffect, useState } from "react";
import { HiOutlineXMark } from "react-icons/hi2";
import { adminApi } from "@modules/admin/services/adminApi";

// Right-hand order detail panel for the wide order tables (Operations
// Console, Orders / GMV): the column picker hides most fields, so clicking
// an order id shows every field of that row in one list — the reference
// mock's behaviour. Dumb on purpose: the caller builds the label/value
// pairs with the same renderer its table cells use.

/**
 * @param {string}  title
 * @param {node}    subtitle   optional line under the title (items, status…)
 * @param {Array}   fields     [{ label, value, money }]
 * @param {node}    footer     optional actions
 * @param {string}  orderId    canonical order id — when given, fetches and shows the activity log below footer
 * @param {func}    onClose
 */
const OrderDetailDrawer = ({ title, subtitle, fields = [], footer, orderId, onClose }) => {
  const [log, setLog] = useState([]);
  const [logLoading, setLogLoading] = useState(false);

  useEffect(() => {
    const onEscape = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [onClose]);

  useEffect(() => {
    if (!orderId) return;
    setLogLoading(true);
    adminApi.getOrderTimeline(orderId)
      .then((res) => setLog(res.data?.result?.items || []))
      .catch(() => setLog([]))
      .finally(() => setLogLoading(false));
  }, [orderId]);

  return (
    // z matches the house dialog — the admin topbar sits at z-[200].
    <div className="fixed inset-0 z-[9999]">
      <div className="absolute inset-0 bg-slate-900/20" onClick={onClose} aria-hidden="true" />
      {/* Lenis owns the wheel at the document level — a nested scroller has
          to opt out or the page scrolls behind the panel instead. */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Order ${title}`}
        className="absolute inset-y-0 right-0 w-full max-w-md bg-white shadow-2xl overflow-y-auto overscroll-contain"
        data-lenis-prevent
        data-lenis-prevent-wheel
        data-lenis-prevent-touch
      >
        <div className="sticky top-0 flex items-start gap-3 px-5 py-4 bg-white border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 truncate">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ml-auto p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <HiOutlineXMark className="w-5 h-5" />
          </button>
        </div>

        <dl className="px-5 py-2 divide-y divide-slate-100">
          {fields.map((f) => (
            <div key={f.label} className="flex items-start gap-4 py-2.5">
              <dt className="w-40 shrink-0 text-xs font-medium text-slate-500">{f.label}</dt>
              <dd className={`min-w-0 flex-1 text-sm text-slate-800 break-words ${f.money ? "text-right tabular-nums" : ""}`}>
                {f.value}
              </dd>
            </div>
          ))}
        </dl>

        {footer ? <div className="px-5 py-4 border-t border-slate-100">{footer}</div> : null}

        {orderId && (
          <div className="px-5 py-4 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-900 mb-1">Order Activity Log</h4>
            <p className="text-xs text-slate-400 mb-3">Every action on this order — customer, seller, rider and admin/operator — oldest first.</p>
            {logLoading ? (
              <p className="text-xs text-slate-400">Loading…</p>
            ) : log.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No activity logged for this order yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {log.map((entry, idx) => (
                  <li key={idx} className="py-2 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <b>{entry.actor || "Unknown"}</b>
                        <span className="text-slate-400"> · {entry.action}</span>
                        {entry.note && <div className="text-slate-400 text-xs mt-0.5">{entry.note}</div>}
                      </div>
                      <span className="text-slate-400 text-xs whitespace-nowrap">
                        {new Date(entry.at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </aside>
    </div>
  );
};

export default OrderDetailDrawer;
