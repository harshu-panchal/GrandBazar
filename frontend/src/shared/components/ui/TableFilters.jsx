import React, { useEffect, useRef, useState } from "react";
import { HiOutlineMagnifyingGlass, HiOutlineFunnel, HiOutlineXMark } from "react-icons/hi2";

// The reference mock's search box + "Filters" row + active-filter chips,
// for the order tables. Values are lifted to the page, which sends them
// to the API: these tables are server-paginated, so filtering in the
// browser would only ever filter the page on screen.

/**
 * @param {Array}  spec    [{ key, label, type: text|select|date|number, options? }]
 * @param {object} values  current filter values, keyed by spec key
 * @param {func}   onChange(nextValues)
 * @param {string} searchPlaceholder
 */
const TableFilters = ({ spec, values, onChange, searchPlaceholder = "Search" }) => {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState(values.search || "");
  const committed = useRef(values.search || "");

  // Typing shouldn't fire a request per keystroke.
  useEffect(() => {
    const id = setTimeout(() => {
      if (term === committed.current) return;
      committed.current = term;
      onChange({ ...values, search: term });
    }, 400);
    return () => clearTimeout(id);
  }, [term]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key, value) => onChange({ ...values, [key]: value });
  const clear = (key) => {
    if (key === "search") {
      setTerm("");
      committed.current = "";
    }
    const next = { ...values };
    delete next[key];
    onChange(next);
  };
  const clearAll = () => {
    setTerm("");
    committed.current = "";
    onChange({});
  };

  const active = Object.entries(values).filter(([, v]) => v !== "" && v !== undefined && v !== null);
  const labelFor = (key, value) => {
    if (key === "search") return `Search: ${value}`;
    const field = spec.find((f) => f.key === key);
    if (!field) return `${key}: ${value}`;
    const option = field.options?.find((o) => String(o.value) === String(value));
    return `${field.label}: ${option ? option.label : value}`;
  };

  const inputCls =
    "px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-700 outline-none focus:ring-2 focus:ring-primary-500/30";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <HiOutlineMagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder={searchPlaceholder}
            className={`${inputCls} pl-9 w-72`}
          />
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
            open ? "bg-slate-800 border-slate-800 text-white" : "bg-white border-slate-200 text-slate-700 hover:border-slate-300"
          }`}
        >
          <HiOutlineFunnel className="w-4 h-4" />
          Filters
        </button>
      </div>

      {open && (
        <div className="flex flex-wrap items-center gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
          {spec.map((f) =>
            f.type === "select" ? (
              <select key={f.key} value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} className={inputCls}>
                <option value="">{f.label}: all</option>
                {(f.options || []).map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            ) : (
              <label key={f.key} className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                {f.label}
                <input
                  type={f.type}
                  value={values[f.key] ?? ""}
                  onChange={(e) => set(f.key, e.target.value)}
                  className={`${inputCls} ${f.type === "date" ? "w-36" : f.type === "number" ? "w-24" : "w-40"}`}
                />
              </label>
            ),
          )}
        </div>
      )}

      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {active.map(([key, value]) => (
            <button
              key={key}
              type="button"
              onClick={() => clear(key)}
              className="inline-flex items-center gap-1 px-2 py-1 bg-brand-50 text-brand-700 border border-brand-100 rounded-lg text-[11px] font-semibold"
            >
              {labelFor(key, value)}
              <HiOutlineXMark className="w-3.5 h-3.5" />
            </button>
          ))}
          <button type="button" onClick={clearAll} className="px-2 py-1 text-[11px] font-semibold text-slate-500 hover:text-slate-700">
            Clear all
          </button>
        </div>
      )}
    </div>
  );
};

export default TableFilters;
