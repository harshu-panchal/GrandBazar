import React from 'react';
import AccountLayout from '../components/layout/AccountLayout';
import { Link, useNavigate } from 'react-router-dom';
import {
    User, MapPin, Package, CreditCard, Wallet, ChevronRight,
    LogOut, ShieldCheck, Heart, HelpCircle, Info, Edit2, ChevronLeft, Bell, Store, Settings, RotateCcw, Sparkles, Star
} from 'lucide-react';
import { useAuth } from '@core/context/AuthContext';
import { useSettings } from '@core/context/SettingsContext';
import { customerApi } from '../services/customerApi';
import BecomeSellerButton from '../components/shared/BecomeSellerButton';
import {
    getCustomerDisplayName,
    getCustomerPhoneForDisplay,
} from '@shared/utils/customerProfile';

const ProfilePage = () => {
    const navigate = useNavigate();
    const { user, logout, refreshUser } = useAuth();
    const { settings } = useSettings();
    const appName = settings?.appName || 'App';
    const [unreadNotificationCount, setUnreadNotificationCount] = React.useState(0);
    const [showLogoutConfirm, setShowLogoutConfirm] = React.useState(false);

    React.useEffect(() => {
        refreshUser({ forceRefresh: true });
    }, [refreshUser]);

    React.useEffect(() => {
        let cancelled = false;
        customerApi
            .getNotifications({ unreadOnly: true, limit: 1 })
            .then((res) => {
                if (!cancelled && res.data.success) {
                    setUnreadNotificationCount(res.data.result?.unreadCount || 0);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    return (
        <AccountLayout
            title="My Profile"
            actions={(
                <button
                    type="button"
                    onClick={() => navigate('/notifications')}
                    title="Notifications"
                    className="relative w-10 h-10 flex items-center justify-center rounded-full transition-colors border border-slate-200 bg-white hover:bg-slate-100"
                >
                    <Bell size={18} className="text-slate-700" />
                    {unreadNotificationCount > 0 && (
                        <span className="absolute top-2 right-2.5 w-2 h-2 bg-red-500 border-2 border-white rounded-full" />
                    )}
                </button>
            )}
        >
            <div className="max-w-2xl mx-auto md:mx-0 px-4 md:px-0 pt-1 relative z-20 space-y-4">

                {/* User Identity Card */}
                <div className="bg-white rounded-xl p-4 border border-slate-200 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="h-14 w-14 rounded-xl bg-slate-100 flex items-center justify-center p-1 border border-slate-200">
                            <div className="h-full w-full rounded-lg bg-white flex items-center justify-center overflow-hidden">
                                <User size={28} className="text-slate-700" />
                            </div>
                        </div>
                        <div>
                            <h2 className="text-base leading-tight font-semibold text-slate-900">
                                {getCustomerDisplayName(user)}
                            </h2>
                            <p className="text-slate-500 text-xs font-medium flex items-center gap-1 mt-0.5">
                                <span className="bg-slate-100 px-1.5 py-0.5 rounded text-[10px] uppercase">India</span>
                                {getCustomerPhoneForDisplay(user)
                                    ? `+91 ${getCustomerPhoneForDisplay(user)}`
                                    : '+91'}
                            </p>
                        </div>
                    </div>
                    <Link to="/profile/edit" className="p-2.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors">
                        <Edit2 size={16} />
                    </Link>
                </div>

                <BecomeSellerButton fullWidth />

                {/* Menu Sections */}
                <div className="space-y-4">
                    {/* Account Section */}
                    <div className="bg-white rounded-xl overflow-hidden border border-slate-200">
                        <div className="px-4 py-3 bg-slate-50 border-b border-slate-100">
                            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Personal Account</p>
                        </div>
                        <div className="divide-y divide-slate-100">
                            <MenuItem
                                icon={Package}
                                label="Your Orders"
                                sub="Track, return or buy things again"
                                path="/orders"
                                color="var(--primary)"
                                bg="rgba(16,185,129,0.10)"
                            />
                            <MenuItem
                                icon={Star}
                                label="My Reviews"
                                sub="See all ratings and reviews you added"
                                path="/reviews"
                                color="#d97706"
                                bg="rgba(245,158,11,0.10)"
                            />
                            <MenuItem
                                icon={RotateCcw}
                                label="Refund History"
                                sub="Track order refunds & return credits"
                                path="/transactions?tab=refunds"
                                color="#0284c7"
                                bg="rgba(2,132,199,0.10)"
                            />
                            <MenuItem
                                icon={CreditCard}
                                label="Order Transactions"
                                sub="View all payments & receipts"
                                path="/transactions"
                                color="#f97316"
                                bg="rgba(249,115,22,0.10)"
                            />
                            <MenuItem
                                icon={Wallet}
                                label="My Wallet"
                                sub="Wallet balance & payment history"
                                path="/wallet"
                                color="#10b981"
                                bg="rgba(16,185,129,0.10)"
                            />
                            <MenuItem
                                icon={Sparkles}
                                label="Rewards Center"
                                sub="Cashback, coupons & referrals"
                                path="/rewards"
                                color="#8b5cf6"
                                bg="rgba(139,92,246,0.10)"
                            />
                            <MenuItem
                                icon={Heart}
                                label="Your Wishlist"
                                sub="Your saved items"
                                path="/wishlist"
                                color="#fb7185"
                                bg="rgba(248,113,113,0.08)"
                            />
                            <MenuItem
                                icon={Store}
                                label="Favorite Sellers"
                                sub="Shops you follow"
                                path="/favorite-stores"
                                color="#f59e0b"
                                bg="rgba(245,158,11,0.10)"
                            />
                            <MenuItem
                                icon={MapPin}
                                label="Saved Addresses"
                                sub="Manage your delivery locations"
                                path="/addresses"
                                color="var(--primary)"
                                bg="rgba(56,189,248,0.10)"
                            />
                        </div>
                    </div>

                    {/* Support Section */}
                    <div className="bg-white rounded-xl overflow-hidden border border-slate-200">
                        <div className="px-4 py-3 bg-slate-50 border-b border-slate-100">
                            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Help & Settings</p>
                        </div>
                        <div className="divide-y divide-slate-100">
                            <MenuItem
                                icon={Settings}
                                label="Settings"
                                sub="Notifications, account & privacy"
                                path="/settings"
                                color="#64748b"
                                bg="rgba(100,116,139,0.10)"
                            />
                            <MenuItem
                                icon={HelpCircle}
                                label="Help & Support"
                                path="/support"
                                color="#3b82f6"
                                bg="rgba(59,130,246,0.08)"
                            />
                            <MenuItem
                                icon={ShieldCheck}
                                label="Privacy Policy"
                                path="/privacy"
                                color="#a855f7"
                                bg="rgba(168,85,247,0.08)"
                            />
                            <MenuItem
                                icon={Info}
                                label="About Us"
                                path="/about"
                                color="#14b8a6"
                                bg="rgba(45,212,191,0.08)"
                            />
                        </div>
                    </div>
                </div>

                {/* Logout Button */}
                <button
                    onClick={() => setShowLogoutConfirm(true)}
                    className="w-full py-3 rounded-lg border border-slate-300 text-slate-700 font-semibold bg-white hover:bg-slate-100 transition-colors flex items-center justify-center gap-2 mt-2"
                >
                    <LogOut size={20} />
                    Sign out
                </button>

                {showLogoutConfirm && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                        <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl space-y-4">
                            <h3 className="text-base font-bold text-slate-900">Log out?</h3>
                            <p className="text-sm text-slate-600">Do you really want to log out?</p>
                            <div className="flex gap-3 justify-end">
                                <button
                                    type="button"
                                    onClick={() => setShowLogoutConfirm(false)}
                                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowLogoutConfirm(false);
                                        logout();
                                    }}
                                    className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700"
                                >
                                    Log out
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                <div className="text-center pb-8">
                    <p className="text-[10px] text-slate-400 font-medium">Version 2.4.0 - {appName}</p>
                </div>

            </div>
        </AccountLayout>
    );
};

const MenuItem = ({ icon: Icon, label, sub, path, color = '#334155', bg = 'rgba(148,163,184,0.12)' }) => (
    <Link to={path || '#'} className="px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 cursor-pointer transition-colors group">
        <div className="flex items-center gap-3">
            <div
                className="h-10 w-10 rounded-lg flex items-center justify-center"
                style={{ backgroundColor: bg }}
            >
                <Icon
                    size={20}
                    className="transition-colors"
                    style={{ color }}
                />
            </div>
            <div>
                <h3 className="text-sm font-semibold text-slate-800">{label}</h3>
                {sub && <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p>}
            </div>
        </div>
        <div className="p-1.5 rounded-md group-hover:bg-slate-100 transition-colors">
            <ChevronRight size={16} className="text-slate-400 group-hover:text-slate-600 transition-all group-hover:translate-x-0.5" />
        </div>
    </Link>
);

export default ProfilePage;


