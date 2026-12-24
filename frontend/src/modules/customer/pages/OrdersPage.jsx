import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import AccountLayout from '../components/layout/AccountLayout';
import { Package, ChevronRight, Clock, CheckCircle, Loader2, RotateCcw } from 'lucide-react';
import { DeliveryCountdownChip } from '../components/order/DeliveryCountdown';
import { toast } from 'sonner';
import { customerApi } from '../services/customerApi';
import { useCart } from '../context/CartContext';
import { getOrderStatusLabel, getLegacyStatusFromOrder } from '@/shared/utils/orderStatus';
import { applyCloudinaryTransform } from '@/core/utils/imageUtils';
import { onOrderStatusUpdate } from '@/core/services/orderSocket';
import { formatOrderId } from '@/shared/utils/orderId';
import { nameWithVariant } from "@shared/utils/variantLabel";

const OrdersPage = () => {
    const navigate = useNavigate();
    const { addToCart } = useCart();
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [statusFilter, setStatusFilter] = useState('All');
    const [reorderingId, setReorderingId] = useState('');

    const handleReorder = async (e, order) => {
        e.preventDefault();
        e.stopPropagation();
        setReorderingId(order._id);
        try {
            const res = await customerApi.reorderOrder(order.orderId);
            const { addable = [], unavailable = [] } = res.data?.result || {};
            for (const item of addable) {
                await addToCart({
                    id: item.productId,
                    _id: item.productId,
                    sellerId: item.sellerId,
                    variantSku: item.variantSku,
                    variantName: item.variantName,
                    name: item.name,
                    image: item.image,
                    price: item.price,
                    salePrice: item.price,
                    quantity: item.quantity || 1,
                });
            }
            if (addable.length > 0) {
                toast.success(`${addable.length} item${addable.length === 1 ? '' : 's'} added to cart`);
                navigate('/checkout');
            }
            if (unavailable.length > 0) {
                toast.message(`${unavailable.length} item${unavailable.length === 1 ? '' : 's'} couldn't be added`, {
                    description: unavailable.map((u) => `${u.name} — ${u.reason}`).join(', '),
                });
            }
        } catch (error) {
            toast.error(error?.response?.data?.message || 'Failed to reorder');
        } finally {
            setReorderingId('');
        }
    };

    useEffect(() => {
        const fetchOrders = async () => {
            try {
                const response = await customerApi.getMyOrders();
                // Backend uses handleResponse():
                // - arrays => { results: [...] }
                // - objects => { result: { items: [...] } }
                const payload = response?.data;
                const items =
                    payload?.result?.items ||
                    payload?.results ||
                    [];
                setOrders(Array.isArray(items) ? items : []);
            } catch (error) {
                console.error("Failed to fetch orders:", error);
                const apiMessage = error?.response?.data?.message;
                // Orders page is a primary screen; surface failures instead of silently showing empty state.
                if (apiMessage) {
                    console.warn("[OrdersPage] API error:", apiMessage);
                }
            } finally {
                setLoading(false);
            }
        };

        fetchOrders();

        const getToken = () => localStorage.getItem('auth_customer');
        let refreshTimer = null;
        const unsubscribe = onOrderStatusUpdate(getToken, (payload) => {
            if (!payload?.orderId) return;
            setOrders((previous) => previous.map((order) =>
                order.orderId === payload.orderId
                    ? {
                        ...order,
                        ...(payload.returnStatus && { returnStatus: payload.returnStatus }),
                        ...(payload.workflowStatus && {
                            workflowStatus: payload.workflowStatus,
                            status: payload.status || order.status,
                            displayStatus: undefined,
                        }),
                    }
                    : order
            ));
            clearTimeout(refreshTimer);
            refreshTimer = setTimeout(fetchOrders, 300);
        });

        return () => {
            unsubscribe();
            clearTimeout(refreshTimer);
        };
    }, []);

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-50">
                <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-white shadow-sm border border-slate-100">
                    <Loader2 className="animate-spin text-brand-600" size={22} />
                    <span className="text-sm font-medium text-slate-600">Loading your orders…</span>
                </div>
            </div>
        );
    }

    return (
        <AccountLayout title="My Orders">
            <div className="space-y-4 px-4 md:px-0 pb-2">
                {orders.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 text-center">
                        <Package size={56} className="text-slate-300 mb-4" />
                        <h3 className="text-base font-semibold text-slate-900 mb-1">No orders yet</h3>
                        <p className="text-slate-500 text-sm mb-6 max-w-[260px]">
                            When you place an order, it will appear here so you can track it easily.
                        </p>
                        <Link to="/" className="bg-primary hover:bg-[#0a6d19] text-white px-7 py-2.5 rounded-full font-semibold text-sm shadow-sm transition-colors">
                            Start Shopping
                        </Link>
                    </div>
                ) : (
                    <>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                        {['All', 'Active', 'Delivered', 'Cancelled'].map((tab) => (
                            <button
                                key={tab}
                                type="button"
                                onClick={() => setStatusFilter(tab)}
                                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                                    statusFilter === tab
                                        ? 'bg-primary text-white'
                                        : 'bg-white border border-slate-200 text-slate-600'
                                }`}
                            >
                                {tab}
                            </button>
                        ))}
                    </div>
                    {orders.filter((order) => {
                        if (statusFilter === 'All') return true;
                        const st = String(getLegacyStatusFromOrder(order) || '').toLowerCase();
                        if (statusFilter === 'Delivered') return st === 'delivered';
                        if (statusFilter === 'Cancelled') return st === 'cancelled';
                        return st !== 'delivered' && st !== 'cancelled';
                    }).map((order) => {
                        const legacy = getLegacyStatusFromOrder(order);
                        return (
                        <div
                            role="link"
                            tabIndex={0}
                            onClick={() => navigate(`/orders/${order.orderId}`)}
                            onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/orders/${order.orderId}`); }}
                            key={order._id}
                            className="block bg-white rounded-2xl px-4 py-3.5 shadow-[0_8px_24px_rgba(15,23,42,0.06)] border border-slate-100/80 active:scale-[0.985] transition-transform cursor-pointer hover:shadow-[0_10px_30px_rgba(15,23,42,0.08)]"
                        >
                            <div className="flex justify-between items-start gap-3 mb-3.5">
                                <div className="flex gap-3.5 flex-1 min-w-0">
                                    <div className="h-12 w-12 rounded-xl overflow-hidden flex items-center justify-center bg-slate-50 ring-1 ring-slate-200/90 shrink-0">
                                        {order.items[0]?.image ? (
                                            <img
                                                src={applyCloudinaryTransform(order.items[0].image)}
                                                alt={order.items[0]?.name || 'Order thumbnail'}
                                                loading="lazy"
                                                className="w-full h-full object-cover"
                                            />
                                        ) : (
                                            <Package size={22} className="text-slate-400" />
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <h3 className="font-semibold text-slate-900 text-sm tracking-tight leading-snug">
                                            Order #{formatOrderId(order)}
                                        </h3>
                                        <p className="mt-0.5 text-[11px] text-slate-500 font-medium leading-tight">
                                            {new Date(order.createdAt).toLocaleDateString('en-IN', {
                                                day: 'numeric',
                                                month: 'short',
                                            })}{' '}
                                            <span className="mx-1 text-slate-400">•</span>
                                            {new Date(order.createdAt).toLocaleTimeString('en-IN', {
                                                hour: '2-digit',
                                                minute: '2-digit',
                                            })}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex flex-col items-end gap-1 shrink-0 text-right max-w-[130px]">
                                    <span
                                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] whitespace-normal text-right leading-tight ${
                                            legacy === 'delivered'
                                                ? 'bg-brand-50 text-brand-700 border-brand-100'
                                                : legacy === 'cancelled'
                                                    ? 'bg-rose-50 text-rose-700 border-rose-100'
                                                    : 'bg-brand-50 text-brand-700 border-brand-100'
                                        }`}
                                    >
                                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/80">
                                            <CheckCircle
                                                size={9}
                                                className={`${
                                                    legacy === 'delivered'
                                                        ? 'text-brand-600'
                                                        : legacy === 'cancelled'
                                                            ? 'text-rose-500'
                                                            : 'text-brand-500'
                                                }`}
                                            />
                                        </span>
                                        <span>{getOrderStatusLabel(order).toUpperCase()}</span>
                                    </span>
                                    <span className="inline-flex items-center text-[10px] font-medium text-slate-400">
                                        <span className="h-1 w-1 rounded-full bg-slate-300 mr-1" />
                                        Tap to view details
                                    </span>
                                </div>
                            </div>

                            <div className="border-t border-slate-100 pt-3 flex justify-between items-center gap-3">
                                <div className="text-[11px] text-slate-500 font-medium truncate max-w-[230px]">
                                    {order.items.map((i) => `${nameWithVariant(i)} × ${i.quantity}`).join(', ')}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-[11px] font-medium text-slate-400">Total</span>
                                    <span className="text-sm font-semibold text-slate-900">
                                    ₹{order.pricing.total}
                                    </span>
                                    <ChevronRight size={16} className="text-slate-300" />
                                </div>
                            </div>

                            {legacy !== 'delivered' && legacy !== 'cancelled' && !(order.fulfillmentMethod === 'customer_pickup' && String(order.workflowStatus).toUpperCase() === 'CUSTOMER_PICKUP_READY') && order.deliveryTimer?.limitHours && (
                                <div className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5">
                                    <Clock size={12} className="text-amber-600" />
                                    <DeliveryCountdownChip timer={order.deliveryTimer} />
                                </div>
                            )}

                            {legacy === 'delivered' && (
                                <button
                                    onClick={(e) => handleReorder(e, order)}
                                    disabled={reorderingId === order._id}
                                    className="mt-3 w-full py-2.5 rounded-xl bg-brand-50 text-brand-700 font-semibold text-xs flex items-center justify-center gap-1.5 hover:bg-brand-100 transition-colors disabled:opacity-60"
                                >
                                    {reorderingId === order._id ? (
                                        <>
                                            <Loader2 size={14} className="animate-spin" /> Adding…
                                        </>
                                    ) : (
                                        <>
                                            <RotateCcw size={14} /> Buy Again
                                        </>
                                    )}
                                </button>
                            )}
                        </div>
                    );
                    })}
                    </>
                )}
            </div>
        </AccountLayout>
    );
};

export default OrdersPage;
