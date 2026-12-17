import React, { useEffect, useState } from "react";
import { Clock } from "lucide-react";

const pad = (n) => String(n).padStart(2, "0");

// Exported for the map card's coarse "Arriving in" text.
export const formatRemaining = (ms, { seconds = false } = {}) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (seconds) {
    return `${d > 0 ? `${d}d ` : ""}${pad(h)}:${pad(m)}:${pad(s)}`;
  }
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)} min${m <= 1 ? "" : "s"}`;
};

export const formatDeadline = (iso) =>
  new Date(iso).toLocaleString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

const DeliveryCountdown = ({ timer }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  if (!timer?.limitHours) return null;
  const hoursText = `${timer.limitHours} hr`;

  // Instant order that no seller has accepted yet — the clock hasn't started.
  if (!timer.deadlineAt) {
    return (
      <div className="flex items-center gap-3 bg-amber-50 rounded-2xl p-4">
        <div className="h-10 w-10 bg-amber-100 rounded-xl flex items-center justify-center">
          <Clock size={20} className="text-amber-600" />
        </div>
        <div>
          <p className="text-xs font-bold text-amber-700 uppercase tracking-wider">Delivery time</p>
          <p className="text-sm font-bold text-amber-900">
            {hoursText} after the seller accepts your order
          </p>
        </div>
      </div>
    );
  }

  const remaining = new Date(timer.deadlineAt).getTime() - now;
  const overdue = remaining <= 0;
  const notStarted = timer.startAt && new Date(timer.startAt).getTime() > now;

  return (
    <div className={`flex items-center justify-between gap-4 rounded-2xl p-4 ${overdue ? "bg-rose-50" : "bg-amber-50"}`}>
      <div className="flex items-center gap-3">
        <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${overdue ? "bg-rose-100" : "bg-amber-100"}`}>
          <Clock size={20} className={overdue ? "text-rose-600" : "text-amber-600"} />
        </div>
        <div>
          <p className={`text-xs font-bold uppercase tracking-wider ${overdue ? "text-rose-700" : "text-amber-700"}`}>
            Deliver by
          </p>
          <p className={`text-sm font-black ${overdue ? "text-rose-900" : "text-amber-900"}`}>
            {formatDeadline(timer.deadlineAt)}
          </p>
          <p className="text-[11px] font-semibold text-slate-500">
            {hoursText} delivery window{notStarted ? " · starts after your slot" : ""}
          </p>
        </div>
      </div>
      <div className="text-right">
        <p className={`text-xs font-semibold ${overdue ? "text-rose-600" : "text-amber-600"}`}>
          {overdue ? "Delayed by" : "Time left"}
        </p>
        <p className={`text-2xl font-black tabular-nums ${overdue ? "text-rose-900" : "text-amber-900"}`}>
          {formatRemaining(Math.abs(remaining), { seconds: true })}
        </p>
      </div>
    </div>
  );
};

// One-line version for list cards. Renders nothing when there is no timer.
export const DeliveryCountdownChip = ({ timer }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);
  if (!timer?.limitHours) return null;
  if (!timer.deadlineAt) {
    return <span className="text-[11px] font-semibold text-amber-700">{timer.limitHours} hr after seller accepts</span>;
  }
  const remaining = new Date(timer.deadlineAt).getTime() - now;
  return remaining <= 0 ? (
    <span className="text-[11px] font-bold text-rose-600 tabular-nums">
      Delayed by {formatRemaining(-remaining, { seconds: true })}
    </span>
  ) : (
    <span className="text-[11px] font-bold text-amber-700 tabular-nums">
      Deliver in {formatRemaining(remaining, { seconds: true })}
    </span>
  );
};

export default DeliveryCountdown;
