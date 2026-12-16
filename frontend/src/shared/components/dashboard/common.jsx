import React from "react";
import { TrendingUp, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatInr } from "@/shared/utils/sellerOrderMoney";

export const inr = (v) => `₹${formatInr(Math.round(Number(v || 0)))}`;

/** Small green/red trend chip: "↑ 18.6%" */
export const TrendChip = ({ pct, suffix }) => {
  if (pct === null || pct === undefined) return null;
  const up = pct >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-semibold",
        up ? "text-emerald-600" : "text-red-500",
      )}
    >
      <Icon className="h-3 w-3" />
      {up ? "+" : ""}
      {pct}%{suffix ? ` ${suffix}` : ""}
    </span>
  );
};

/** Consistent "View All" header link for widget cards */
export const ViewAllLink = ({ onClick, label = "View All" }) => (
  <button
    onClick={onClick}
    className="text-xs font-semibold text-primary hover:text-primary/80 transition-colors"
  >
    {label}
  </button>
);

/** Flat dashboard panel: one border, thin header, no nested surfaces */
export const DashCard = ({ children, title, subtitle, headerAction, className, contentClassName }) => (
  <section className={cn("flex h-full min-w-0 flex-col rounded-lg border border-slate-200 bg-white", className)}>
    {(title || headerAction) && (
      <header className="flex min-h-9 items-center justify-between gap-2 border-b border-slate-100 px-3 py-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {headerAction}
      </header>
    )}
    <div className={cn("flex flex-1 flex-col px-3 py-2", contentClassName)}>{children}</div>
  </section>
);

/** KPI cells separated by hairlines; give the grid a column count that divides the cell count */
export const KpiGrid = ({ className, children }) => (
  <div className={cn("grid gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200", className)}>
    {children}
  </div>
);

export const KpiCell = ({ icon: Icon, label, value, trendPct, footnote, warn, onClick }) => {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-col bg-white px-3 py-2 text-left",
        onClick && "cursor-pointer hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40",
      )}
    >
      <span className="flex items-center justify-between gap-2 text-xs text-slate-500">
        <span className="truncate">{label}</span>
        <Icon className={cn("h-4 w-4 shrink-0", warn ? "text-amber-600" : "text-slate-400")} />
      </span>
      <span className="truncate text-xl font-semibold tabular-nums text-slate-900" title={value}>
        {value}
      </span>
      <span className="flex min-h-4 flex-wrap items-center gap-x-1.5">
        <TrendChip pct={trendPct} />
        <span className={cn("text-xs", warn ? "font-medium text-amber-600" : "text-slate-500")}>{footnote}</span>
      </span>
    </Tag>
  );
};

/** Row icon, no background tile */
export const IconChip = ({ icon: Icon, className }) => (
  <div className={cn("flex w-4 shrink-0 justify-center", className, "bg-transparent")}>
    <Icon className="h-4 w-4" />
  </div>
);

/** Skeleton block for loading states */
export const Skeleton = ({ className }) => (
  <div className={cn("animate-pulse rounded-xl bg-slate-100", className)} />
);

/** Star rating display (supports halves visually via rounding) */
export const Stars = ({ rating, size = "h-3.5 w-3.5" }) => {
  if (rating === null || rating === undefined) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const full = Math.round(Number(rating));
  return (
    <span className="inline-flex items-center gap-0.5">
      {Array.from({ length: 5 }, (_, i) => (
        <svg
          key={i}
          viewBox="0 0 20 20"
          className={cn(size, i < full ? "fill-amber-400" : "fill-slate-200")}
        >
          <path d="M10 1.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L10 14.9l-5.3 2.7 1-5.8L1.5 7.7l5.9-.9L10 1.5z" />
        </svg>
      ))}
    </span>
  );
};

/** Relative time label: "2m ago", "3h ago", "5d ago" */
export const timeAgo = (value) => {
  if (!value) return "";
  const diff = Date.now() - new Date(value).getTime();
  if (Number.isNaN(diff)) return "";
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
};

/** Range select dropdown used by chart cards */
export const RangeSelect = ({ value, onChange, options }) => (
  <select
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className="text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 outline-none cursor-pointer hover:border-slate-300 focus:ring-2 focus:ring-primary/20"
  >
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
);
