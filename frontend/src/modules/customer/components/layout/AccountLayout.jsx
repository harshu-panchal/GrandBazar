import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
    ChevronLeft, Package, Star, MapPin, Heart, Store, CreditCard,
    RotateCcw, Wallet, Sparkles, Bell, Settings, HelpCircle, User,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// The account pages were built mobile-only: a sticky back-bar plus a single
// narrow column, which left a 1000px dead zone on desktop. This shell keeps
// that mobile markup untouched below md and switches to the house desktop
// shape (sticky sidebar nav + content column) past it, so the ~13 pages in
// this section don't each reimplement it.

const NAV_SECTIONS = [
    {
        title: 'Account',
        items: [
            { icon: User, label: 'My Profile', path: '/profile' },
            { icon: Package, label: 'Your Orders', path: '/orders' },
            { icon: Star, label: 'My Reviews', path: '/reviews' },
            { icon: MapPin, label: 'Saved Addresses', path: '/addresses' },
            { icon: Heart, label: 'Your Wishlist', path: '/wishlist' },
            { icon: Store, label: 'Favorite Sellers', path: '/favorite-stores' },
        ],
    },
    {
        title: 'Payments',
        items: [
            { icon: CreditCard, label: 'Order Transactions', path: '/transactions' },
            { icon: RotateCcw, label: 'Refund History', path: '/refunds' },
            { icon: Wallet, label: 'My Wallet', path: '/wallet' },
            { icon: Sparkles, label: 'Rewards Center', path: '/rewards' },
        ],
    },
    {
        title: 'Help & Settings',
        items: [
            { icon: Bell, label: 'Notifications', path: '/notifications' },
            { icon: Settings, label: 'Settings', path: '/settings' },
            { icon: HelpCircle, label: 'Help & Support', path: '/support' },
        ],
    },
];

const AccountSidebar = () => {
    const { pathname } = useLocation();
    const current = pathname.replace(/\/$/, '') || '/';

    return (
        <aside className="hidden md:block w-[250px] shrink-0 sticky top-[104px] max-h-[calc(100vh-130px)] overflow-y-auto no-scrollbar">
            <nav className="bg-white border border-slate-200 rounded-2xl p-2 space-y-1">
                {NAV_SECTIONS.map((section) => (
                    <div key={section.title}>
                        <p className="px-3 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            {section.title}
                        </p>
                        {section.items.map(({ icon: Icon, label, path }) => {
                            const active = current === path;
                            return (
                                <Link
                                    key={path}
                                    to={path}
                                    aria-current={active ? 'page' : undefined}
                                    className={cn(
                                        'flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors',
                                        active
                                            ? 'bg-brand-50 text-brand-700'
                                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                                    )}
                                >
                                    <Icon size={16} className={active ? 'text-brand-600' : 'text-slate-400'} />
                                    <span className="truncate">{label}</span>
                                </Link>
                            );
                        })}
                    </div>
                ))}
            </nav>
        </aside>
    );
};

/**
 * @param {string} title        Page heading, shown in the mobile back-bar and as the desktop h1.
 * @param {string} backTo       Route the mobile back button returns to. Defaults to '/'.
 * @param {React.ReactNode} actions  Optional controls rendered at the end of the bar/heading row.
 * @param {boolean} wide        Use the full 1280px content column (tables, grids) instead of a reading width.
 * @param {boolean} bare        The page draws its own heading (e.g. a branded hero): render only the shell.
 */
const AccountLayout = ({ title, subtitle, backTo = '/', onBack, actions, wide = false, bare = false, children }) => {
    const navigate = useNavigate();
    const handleBack = onBack || (() => navigate(backTo));

    return (
        <div className="min-h-screen bg-slate-50 pb-24 md:pb-16">
            {/* Mobile: the original sticky back-bar, unchanged. */}
            <div className={cn(
                'md:hidden sticky top-0 z-30 bg-slate-50/95 backdrop-blur-sm px-4 pt-4 pb-3 border-b border-slate-200/60 mb-4 items-center gap-2',
                bare ? 'hidden' : 'flex',
            )}>
                <button
                    onClick={handleBack}
                    aria-label="Go back"
                    className="w-10 h-10 flex items-center justify-center hover:bg-slate-200/70 rounded-full transition-colors -ml-1"
                >
                    <ChevronLeft size={22} className="text-slate-800" />
                </button>
                <div className="min-w-0">
                    <h1 className="text-xl font-semibold text-slate-900 tracking-tight">{title}</h1>
                    {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
                </div>
                {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
            </div>

            <div className="max-w-[1280px] mx-auto md:px-6 lg:px-[50px] md:pt-8">
                <div className="flex items-start gap-8">
                    <AccountSidebar />

                    <div className="flex-1 min-w-0">
                        <div className={cn('md:flex items-center gap-3 mb-6 hidden', bare && 'md:hidden')}>
                            <div className="min-w-0">
                                <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">{title}</h1>
                                {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
                            </div>
                            {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
                        </div>
                        <div className={cn(!wide && 'md:max-w-3xl')}>{children}</div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default AccountLayout;
