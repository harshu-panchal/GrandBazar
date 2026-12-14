import React, { useEffect, useMemo, useRef, useState } from "react";

// Show/hide control for wide tables (Operations Console, Orders / GMV),
// where every role's full field set is far more than fits on screen.
// The choice is per-user and per-table, so it lives in localStorage —
// there is no server-side "saved views" store in this codebase.

const readStored = (storageKey) => {
  try {
    const raw = window.localStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null; // corrupt/blocked storage just falls back to the defaults
  }
};

/**
 * @param {string} storageKey      unique per table
 * @param {Array}  columns         [{ key, label, defaultOn = true, locked = false }]
 */
export function useVisibleColumns(storageKey, columns) {
  const defaults = useMemo(
    () => Object.fromEntries(columns.map((c) => [c.key, c.defaultOn !== false])),
    [columns],
  );

  const [shown, setShown] = useState(() => ({ ...defaults, ...(readStored(storageKey) || {}) }));

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(shown));
    } catch {
      // Storage full or blocked — the picker still works for this session.
    }
  }, [storageKey, shown]);

  // A locked column (the order id) can never be switched off, or a row
  // loses the only thing that identifies it.
  const toggle = (key) => {
    const column = columns.find((c) => c.key === key);
    if (column?.locked) return;
    setShown((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const showAll = () => setShown(Object.fromEntries(columns.map((c) => [c.key, true])));
  const reset = () => setShown({ ...defaults });

  const visible = columns.filter((c) => c.locked || shown[c.key]);
  return { visible, shown, toggle, showAll, reset };
}

const ColumnPicker = ({ columns, shown, onToggle, onShowAll, onReset }) => {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDocMouseDown = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    const onEscape = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  const matches = columns.filter((c) => c.label.toLowerCase().includes(term.trim().toLowerCase()));
  const onCount = columns.filter((c) => c.locked || shown[c.key]).length;

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:border-slate-300 outline-none focus:ring-2 focus:ring-primary-500/30"
      >
        Columns ({onCount}/{columns.length})
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-2 w-72 bg-white rounded-xl shadow-xl ring-1 ring-slate-200 p-3">
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Find a column"
            className="w-full px-3 py-2 mb-2 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-primary-500/20"
          />
          <div className="flex gap-2 mb-2">
            <button type="button" onClick={onShowAll} className="px-2 py-1 bg-slate-100 rounded-lg text-[11px] font-semibold text-slate-600">
              Select all
            </button>
            <button type="button" onClick={onReset} className="px-2 py-1 bg-slate-100 rounded-lg text-[11px] font-semibold text-slate-600">
              Reset
            </button>
          </div>
          {/* Lenis smooth-scroll owns the wheel at the document level, so a
              nested scroller has to opt out or the page scrolls instead —
              same attributes the modals in this codebase use. */}
          <div
            className="max-h-72 overflow-y-auto overscroll-contain"
            data-lenis-prevent
            data-lenis-prevent-wheel
            data-lenis-prevent-touch
          >
            {matches.length === 0 ? (
              <p className="px-1 py-2 text-xs text-slate-400">No column matches "{term}".</p>
            ) : (
              matches.map((c) => (
                <label
                  key={c.key}
                  className={`flex items-center gap-2 px-1 py-1.5 text-xs ${c.locked ? "text-slate-400" : "text-slate-700 cursor-pointer"}`}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(c.locked || shown[c.key])}
                    disabled={c.locked}
                    onChange={() => onToggle(c.key)}
                  />
                  {c.label}
                </label>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ColumnPicker;
