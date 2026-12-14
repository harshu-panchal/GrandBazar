import React, { useEffect } from "react";
import { HiOutlineArrowsPointingIn, HiOutlineArrowsPointingOut } from "react-icons/hi2";

// Fills the screen with the table card alone (see .ztable-max in reference-table.css).
const MaximizeToggle = ({ on, onToggle }) => {
  useEffect(() => {
    if (!on) return undefined;
    const onKey = (e) => e.key === "Escape" && onToggle(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on, onToggle]);

  return (
    <button
      type="button"
      onClick={() => onToggle(!on)}
      title={on ? "Exit full screen (Esc)" : "Maximize table"}
      aria-pressed={on}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:border-slate-300 transition-colors"
    >
      {on ? <HiOutlineArrowsPointingIn className="w-4 h-4" /> : <HiOutlineArrowsPointingOut className="w-4 h-4" />}
      {on ? "Exit full screen" : "Maximize"}
    </button>
  );
};

export default MaximizeToggle;
