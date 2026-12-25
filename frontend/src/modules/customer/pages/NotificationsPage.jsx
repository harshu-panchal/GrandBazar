import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AccountLayout from '../components/layout/AccountLayout';
import { Bell, Package, Truck, Wallet, XCircle, CheckCircle2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { customerApi } from '../services/customerApi';

const ICON_BY_TYPE = {
    ORDER_PLACED: Package,
    ORDER_CONFIRMED: CheckCircle2,
    ORDER_PACKED: Package,
    OUT_FOR_DELIVERY: Truck,
    DELIVERY_ASSIGNED: Truck,
    ORDER_DELIVERED: CheckCircle2,
    ORDER_CANCELLED: XCircle,
    CANCELLATION_REQUEST_REJECTED: XCircle,
    REFUND_INITIATED: Wallet,
    REFUND_COMPLETED: Wallet,
    ITEMS_ADDED_TO_ORDER: Package,
};

function formatTimestamp(value) {
    if (!value) return '';
    try {
        const date = new Date(value);
        return `${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } catch {
        return '';
    }
}

const NotificationsPage = () => {
    const navigate = useNavigate();
    const [notifications, setNotifications] = useState([]);
    const [isLoading, setIsLoading] = useState(true);

    const fetchNotifications = async () => {
        try {
            setIsLoading(true);
            const res = await customerApi.getNotifications();
            if (res.data.success) {
                setNotifications(res.data.result?.items || res.data.result?.notifications || []);
            }
        } catch (error) {
            toast.error('Failed to load notifications');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchNotifications();
    }, []);

    const handleOpenNotification = async (notification) => {
        if (!notification.isRead) {
            setNotifications((current) =>
                current.map((n) => (n.id === notification.id ? { ...n, isRead: true } : n)),
            );
            try {
                await customerApi.markNotificationRead(notification.id);
            } catch (error) {
                // Non-fatal — the list still reflects the read state locally.
            }
        }
        const targetOrderId = notification.data?.orderId || notification.orderId;
        if (targetOrderId) {
            navigate(`/orders/${targetOrderId}`);
        }
    };

    const handleMarkAllRead = async () => {
        try {
            await customerApi.markAllNotificationsRead();
            setNotifications((current) => current.map((n) => ({ ...n, isRead: true })));
        } catch (error) {
            toast.error('Failed to mark notifications as read');
        }
    };

    const handleDeleteNotification = async (e, id) => {
        e.stopPropagation();
        try {
            await customerApi.deleteNotification(id);
            setNotifications((current) => current.filter((n) => n.id !== id));
            toast.success('Notification deleted');
        } catch {
            toast.error('Failed to delete notification');
        }
    };

    const handleClearAll = async () => {
        try {
            await customerApi.clearAllNotifications();
            setNotifications([]);
            toast.success('All notifications cleared');
        } catch {
            toast.error('Failed to clear notifications');
        }
    };

    const hasUnread = notifications.some((n) => !n.isRead);

    return (
        <AccountLayout
            title="Notifications"
            actions={(hasUnread || notifications.length > 0) ? (
                <div className="flex items-center gap-2">
                    {hasUnread && (
                        <button
                            onClick={handleMarkAllRead}
                            className="text-xs font-bold text-primary hover:bg-primary/5 px-3 py-1.5 rounded-full transition-colors"
                        >
                            Mark all read
                        </button>
                    )}
                    {notifications.length > 0 && (
                        <button
                            onClick={handleClearAll}
                            className="text-xs font-bold text-rose-600 hover:bg-rose-50 px-3 py-1.5 rounded-full transition-colors"
                        >
                            Clear all
                        </button>
                    )}
                </div>
            ) : null}
        >
            <div className="max-w-2xl mx-auto md:mx-0 px-4 md:px-0">
                {isLoading ? (
                    <div className="flex justify-center py-20">
                        <div className="h-10 w-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                    </div>
                ) : notifications.length === 0 ? (
                    <div className="text-center py-20 px-6">
                        <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-6">
                            <Bell size={36} className="text-slate-300" />
                        </div>
                        <h3 className="text-lg font-black text-slate-800 mb-2">You're All Caught Up!</h3>
                        <p className="text-slate-500 text-sm max-w-[220px] mx-auto">
                            Order updates, delivery status and refunds will show up here.
                        </p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {notifications.map((notification) => {
                            const Icon = ICON_BY_TYPE[notification.type] || Bell;
                            return (
                                <div
                                    key={notification.id}
                                    onClick={() => handleOpenNotification(notification)}
                                    role="button"
                                    tabIndex={0}
                                    className={`relative p-4 rounded-2xl border cursor-pointer transition-colors ${
                                        notification.isRead
                                            ? 'bg-white border-slate-100'
                                            : 'bg-primary/[0.04] border-primary/20'
                                    }`}
                                >
                                    {!notification.isRead && (
                                        <span className="absolute top-4 right-4 w-2 h-2 bg-primary rounded-full" />
                                    )}
                                    <div className="flex items-start gap-3">
                                        <div
                                            className={`h-10 w-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                                                notification.isRead
                                                    ? 'bg-slate-100 text-slate-400'
                                                    : 'bg-primary/10 text-primary'
                                            }`}
                                        >
                                            <Icon size={18} />
                                        </div>
                                        <div className="min-w-0 flex-1 pr-6">
                                            <h3 className={`text-sm font-bold ${notification.isRead ? 'text-slate-700' : 'text-slate-900'}`}>
                                                {notification.title}
                                            </h3>
                                            <p className={`text-xs mt-0.5 leading-relaxed ${notification.isRead ? 'text-slate-500' : 'text-slate-700'}`}>
                                                {notification.body}
                                            </p>
                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-2">
                                                {formatTimestamp(notification.createdAt)}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            aria-label="Delete notification"
                                            onClick={(e) => handleDeleteNotification(e, notification.id)}
                                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </AccountLayout>
    );
};

export default NotificationsPage;
