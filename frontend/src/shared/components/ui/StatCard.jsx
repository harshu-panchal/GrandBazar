import React from 'react';
import { cn } from '@/lib/utils';

// Derives the colored left-border accent from the existing `color` prop
// (e.g. "text-emerald-600" -> "border-emerald-400") so every existing
// caller gets it automatically, with no prop changes needed — `accent`
// overrides this when a card needs a specific border independent of its
// icon color (e.g. a pulsing alert state).
function deriveBorderClass(colorClass) {
    const match = /text-([a-z]+)-\d+/.exec(colorClass || '');
    return match ? `border-${match[1]}-400` : 'border-slate-200';
}

// Compact KPI card — tight padding, small icon chip, one bold number.
// `onClick`/`active` support a card doubling as a filter toggle for a table
// below it (see OperationsConsole.jsx); omit both for a plain display card.
const StatCard = ({
    label,
    value,
    icon: Icon,
    description,
    color = 'text-brand-600',
    bg = 'bg-brand-50',
    accent,
    onClick,
    active,
    className,
}) => {
    const Tag = onClick ? 'button' : 'div';
    return (
        <Tag
            onClick={onClick}
            className={cn(
                "w-full text-left bg-white rounded-xl border-l-4 border-t border-r border-b border-gray-100 shadow-sm px-3 py-2.5 transition-all",
                accent || deriveBorderClass(color),
                onClick && "hover:shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                active && "ring-2 ring-primary-100",
                className,
            )}
            role={onClick ? "button" : undefined}
            tabIndex={onClick ? 0 : undefined}
            onKeyDown={
                onClick
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onClick(e);
                        }
                    }
                    : undefined
            }
        >
            <div className="flex items-center gap-2 mb-1">
                {Icon && (
                    <div className={cn("rounded-md p-1 shrink-0", bg)}>
                        <Icon className={cn("w-3.5 h-3.5", color)} strokeWidth={2.5} />
                    </div>
                )}
                <p className="sc-label text-[10px] font-semibold uppercase tracking-wide text-slate-400 truncate">{label}</p>
            </div>
            <p className="sc-value text-xl font-bold text-slate-900 leading-tight">{value}</p>
            {description && <p className="ds-description mt-0.5">{description}</p>}
        </Tag>
    );
};

export default StatCard;
