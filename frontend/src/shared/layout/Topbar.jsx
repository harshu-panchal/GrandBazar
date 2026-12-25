import React from 'react';
import { useAuth } from '@core/context/AuthContext';
import {
    HiOutlineLogout,
    HiOutlineUserCircle,
    HiOutlineBell,
    HiOutlineSearch,
    HiOutlineMenu
} from 'react-icons/hi';
import { useNavigate, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { sellerApi } from '@/modules/seller/services/sellerApi';
import { adminApi } from '@/modules/admin/services/adminApi';
import StoreSwitcher from '@/modules/seller/components/StoreSwitcher';
import ShopStatusToggle from '@/modules/seller/components/ShopStatusToggle';
import { AnimatePresence } from 'framer-motion';
import NotificationPopup from './NotificationPopup';
import { toast } from 'sonner';

import { useSettings } from '@core/context/SettingsContext';

const isApprovedStore = (store) => {
    if (!store) return false;
    const status = store.applicationStatus || (store.isVerified ? 'approved' : 'pending');
    return store.isVerified === true && store.isActive === true && status === 'approved';
};

const Topbar = ({ onMenuClick, sidebarMinimized = false }) => {
    const { user, logout, role, isAuthenticated } = useAuth();
    const { settings } = useSettings();
    const navigate = useNavigate();
    const location = useLocation();

    const appName = settings?.appName || 'App';
    const logoUrl = settings?.logoUrl || '';

    const [searchQuery, setSearchQuery] = React.useState('');
    const [notifications, setNotifications] = React.useState([]);
    const [unreadCount, setUnreadCount] = React.useState(0);
    const [showNotifications, setShowNotifications] = React.useState(false);
    const notificationRef = React.useRef(null);
    const isNotificationsFetchInFlightRef = React.useRef(false);

    const isSeller = location.pathname.startsWith('/seller');
    const isAdmin = location.pathname.startsWith('/admin');

    const canPollSellerNotifications = React.useMemo(() => {
        if (!isSeller || !isAuthenticated || !user) return false;
        if (user.subSellerId) {
            return isApprovedStore(user);
        }
        return (user.stores || []).some(isApprovedStore);
    }, [isSeller, isAuthenticated, user]);

    const handleSearchSubmit = (e) => {
        e?.preventDefault();
        const q = (searchQuery || '').trim();
        if (!q) return;
        if (isSeller) {
            navigate(`/seller/products?q=${encodeURIComponent(q)}`);
        } else if (isAdmin) {
            navigate(`/admin/orders/all?search=${encodeURIComponent(q)}`);
        }
    };

    const fetchNotifications = React.useCallback(async () => {
        if (isNotificationsFetchInFlightRef.current) return;
        if (isSeller && !canPollSellerNotifications) return;
        if (!isSeller && !isAdmin) return;

        isNotificationsFetchInFlightRef.current = true;
        try {
            const response = isSeller
                ? await sellerApi.getNotifications()
                : await adminApi.getNotifications();
            if (response.data.success) {
                setNotifications(response.data.result.notifications);
                setUnreadCount(response.data.result.unreadCount);
            }
        } catch (error) {
            if (error.response?.status !== 401 && error.response?.status !== 403) {
                console.error("Notif Fetch Error:", error);
            }
        } finally {
            isNotificationsFetchInFlightRef.current = false;
        }
    }, [isSeller, isAdmin, canPollSellerNotifications]);

    React.useEffect(() => {
        fetchNotifications();
        const shouldPoll = isAdmin || (isSeller && canPollSellerNotifications);
        if (!shouldPoll) return undefined;
        const poll = setInterval(fetchNotifications, 20000);
        return () => clearInterval(poll);
    }, [isSeller, isAdmin, canPollSellerNotifications, fetchNotifications]);

    // Handle Click Outside
    React.useEffect(() => {
        const handleClickOutside = (event) => {
            if (notificationRef.current && !notificationRef.current.contains(event.target)) {
                setShowNotifications(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleMarkAsRead = async (id) => {
        try {
            if (!id) return;
            if (isSeller) await sellerApi.markNotificationRead(id);
            if (isAdmin) await adminApi.markNotificationRead(id);
            fetchNotifications();
        } catch (error) {
            toast.error("Failed to mark as read");
        }
    };

    const handleMarkAllAsRead = async () => {
        try {
            if (isSeller) await sellerApi.markAllNotificationsRead();
            if (isAdmin) await adminApi.markAllNotificationsRead();
            fetchNotifications();
            toast.success("All caught up!");
        } catch (error) {
            toast.error("Failed to mark all as read");
        }
    };

    const handleDeleteAllNotifications = async () => {
        try {
            if (isSeller) await sellerApi.clearAllNotifications();
            if (isAdmin) await adminApi.clearAllNotifications();
            setNotifications([]);
            setUnreadCount(0);
            fetchNotifications();
            toast.success("All notifications deleted");
        } catch (error) {
            toast.error("Failed to delete notifications");
        }
    };

    return (
        <header className={cn(
            "bg-white/70 backdrop-blur-xl border-b border-gray-100/50 flex items-center justify-between shadow-[0_4px_30px_rgba(0,0,0,0.02)] transition-all duration-300",
            (role === 'admin' || role === 'seller')
                ? cn("fixed top-0 left-0 right-0 z-[200] h-14 px-4 md:h-16 md:px-6", // pl clears the restore button, which sits where the sidebar was.
                    sidebarMinimized ? "md:left-0 md:pl-16" : "md:left-72")
                : "fixed top-0 left-72 right-0 h-16 px-6 z-40"
        )}>
            <div className="flex items-center flex-1 mr-4 overflow-hidden">
                <button
                    onClick={onMenuClick}
                    className="p-2.5 mr-3 bg-gray-100/80 hover:bg-white rounded-xl text-gray-600 hover:text-primary transition-all duration-300 md:hidden border border-transparent hover:border-primary/20 shadow-sm"
                >
                    <HiOutlineMenu className="h-5 w-5" />
                </button>

                {/* Mobile Logo */}
                <div className="flex items-center gap-2 mr-2 md:mr-4 min-w-0 flex-1 md:flex-none md:min-w-0">
                    <div className="flex items-center space-x-2 md:hidden shrink-0">
                        {logoUrl ? (
                            <div className="h-9 w-[6.5rem] rounded-lg overflow-hidden shadow-sm shadow-primary/10 border border-gray-100 bg-white flex items-center justify-center p-1">
                                <img src={logoUrl} alt={appName} className="h-full w-full object-contain" />
                            </div>
                        ) : (
                            <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center text-white font-black text-sm shadow-md">
                                {appName.charAt(0)}
                            </div>
                        )}
                    </div>
                </div>

                <form onSubmit={handleSearchSubmit} className="relative w-full md:w-[400px] group hidden md:block">
                    <HiOutlineSearch className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 group-focus-within:text-primary transition-all duration-300" />
                    <input
                        type="text"
                        placeholder={isSeller ? "Search products by name or SKU..." : "Search anything..."}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSearchSubmit()}
                        className="w-full pl-10 pr-4 py-2 bg-gray-100/50 border border-transparent rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-primary/10 focus:border-primary/20 transition-all duration-500 outline-none"
                    />
                </form>
            </div>

            <div className="flex items-center space-x-2 md:space-x-4">
                {isSeller && <div><ShopStatusToggle /></div>}
                {isSeller && <StoreSwitcher className="hidden md:block" />}
                <div className="relative" ref={notificationRef}>
                    <button
                        onClick={() => setShowNotifications(!showNotifications)}
                        className={cn(
                            "p-2 hover:bg-primary/5 text-gray-500 hover:text-primary rounded-xl transition-all duration-300 relative group",
                            showNotifications && "bg-primary/5 text-primary"
                        )}
                    >
                        <HiOutlineBell className="h-5 w-5" />
                        {unreadCount > 0 && (
                            <span className="absolute top-2 right-2 h-2 w-2 bg-rose-500 rounded-full ring-2 ring-white shadow-sm"></span>
                        )}
                    </button>

                    <AnimatePresence>
                        {showNotifications && (
                            <NotificationPopup
                                notifications={notifications}
                                onMarkAsRead={handleMarkAsRead}
                                onMarkAllAsRead={handleMarkAllAsRead}
                                onDeleteAll={handleDeleteAllNotifications}
                                onClose={() => setShowNotifications(false)}
                            />
                        )}
                    </AnimatePresence>
                </div>

                <div className="h-8 w-px bg-gray-100 mx-1"></div>
                <button
                    onClick={() => {
                        if (location.pathname.startsWith('/admin')) {
                            navigate('/admin/profile');
                        } else if (location.pathname.startsWith('/seller')) {
                            navigate('/seller/profile');
                        } else if (location.pathname.startsWith('/delivery')) {
                            navigate('/delivery/profile');
                        } else {
                            navigate('/profile');
                        }
                    }}
                    className="flex items-center sm:space-x-2.5 p-0 sm:p-1 sm:pr-3 hover:bg-gray-50 rounded-lg sm:rounded-xl transition-all duration-300 group sm:ring-1 ring-transparent hover:ring-gray-100 sm:shadow-sm hover:shadow-md"
                >
                    <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center text-white font-bold text-xs shadow-md group-hover:scale-105 transition-transform">
                        {(user?.subName || user?.name)?.[0] || 'A'}
                    </div>
                    <div className="hidden sm:block text-left">
                        <p className="text-xs font-bold text-gray-900 leading-tight truncate max-w-[110px]">{user?.subName || user?.name || 'Demo User'}</p>
                        <p className="text-[9px] text-gray-400 font-bold uppercase tracking-wider truncate max-w-[110px]">{user?.subRole || user?.role || 'Member'}</p>
                    </div>
                </button>
            </div>
        </header>
    );
};

export default Topbar;

