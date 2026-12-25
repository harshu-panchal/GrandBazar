import React, { useEffect, useState } from 'react';
import AccountLayout from '../components/layout/AccountLayout';
import { ArrowUpRight, ArrowDownLeft, Wallet, RotateCcw } from 'lucide-react';
import { customerApi } from '../services/customerApi';

const formatDate = (d) => {
    if (!d) return '';
    const date = new Date(d);
    const now = new Date();
    const today = now.toDateString();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === today) return `Today, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ', ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

// Bug #268 — tabs for wallet payments vs refunds
const TABS = [
    { id: 'payments', label: 'Payments', icon: ArrowUpRight },
    { id: 'refunds', label: 'Refunds', icon: RotateCcw },
    { id: 'cashbacks', label: 'Cashbacks', icon: ArrowDownLeft },
];

const WalletPage = () => {
    const [balance, setBalance] = useState(0);
    const [transactions, setTransactions] = useState([]);
    const [refunds, setRefunds] = useState([]);
    const [cashbacks, setCashbacks] = useState([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState('payments');

    useEffect(() => {
        const fetchData = async () => {
            setLoading(true);
            try {
                const [profileRes, txRes, ordersRes, rewardTxRes] = await Promise.all([
                    customerApi.getProfile().catch(() => null),
                    customerApi.getWalletTransactions({ limit: 100 }).catch(() => null),
                    customerApi.getMyOrders().catch(() => null),
                    customerApi.getRewardTransactions({ limit: 100 }, { forceRefresh: true }).catch(() => null),
                ]);

                const profile = profileRes?.data?.result ?? profileRes?.data?.data ?? profileRes?.data;
                setBalance(profile?.walletBalance ?? 0);

                const rawTx = txRes?.data?.result?.items ?? txRes?.data?.items ?? (Array.isArray(txRes?.data?.result) ? txRes.data.result : []);
                const txItems = Array.isArray(rawTx) ? rawTx : [];

                const paymentItems = [];
                const refundItems = [];
                const seenOrderIds = new Set();
                const seenTxIds = new Set();

                // 1. Process actual ledger transactions first
                for (const t of txItems) {
                    if (t._id) seenTxIds.add(String(t._id));
                    if (t.orderId) seenOrderIds.add(String(t.orderId));

                    const item = {
                        _id: t._id,
                        type: t.type,
                        title: t.title || (t.type === 'credit' ? 'Return Refund' : 'Order Payment'),
                        amount: Math.abs(Number(t.amount || 0)),
                        date: t.date || t.createdAt,
                        orderId: t.orderId || null,
                        reference: t.reference,
                    };

                    if (t.type === 'credit') {
                        refundItems.push(item);
                    } else {
                        paymentItems.push(item);
                    }
                }

                // 2. Merge from orders as supplementary fallback
                const rawOrders = ordersRes?.data?.results ?? ordersRes?.data?.result?.items ?? ordersRes?.data?.result ?? [];
                const orders = Array.isArray(rawOrders) ? rawOrders : [];

                for (const o of orders) {
                    const orderIdStr = String(o.orderId || o._id);
                    if (seenOrderIds.has(orderIdStr)) continue;

                    // Order payments via wallet
                    const walletUsed = Number(o.walletAmountUsed ?? o.payment?.walletAmount ?? 0);
                    const isWalletMethod = (o.payment?.method || '').toLowerCase() === 'wallet';
                    if (walletUsed > 0 || isWalletMethod) {
                        paymentItems.push({
                            _id: `order-pay-${o._id}`,
                            type: 'debit',
                            title: 'Order Payment',
                            amount: walletUsed || o.pricing?.total || o.payableAmount || 0,
                            date: o.createdAt,
                            orderId: o.orderId,
                        });
                        seenOrderIds.add(orderIdStr);
                    }

                    // Refunds on orders
                    const cancelRefund = Number(o.refundAmount || 0);
                    const returnRefund = Number(o.returnRefundAmount || 0);
                    const hasReturnRefund = (o.returnStatus === 'refund_completed' || o.returnStatus === 'refund_initiated' || o.returnStatus === 'returned' || o.returnStatus === 'qc_passed') && (returnRefund > 0 || cancelRefund > 0);
                    const hasCancelRefund = (o.status === 'cancelled' || o.refundStatus === 'refunded') && cancelRefund > 0;

                    if (hasReturnRefund) {
                        refundItems.push({
                            _id: `refund-return-${o._id}`,
                            type: 'credit',
                            title: 'Return Refund',
                            amount: returnRefund || cancelRefund,
                            date: o.updatedAt || o.createdAt,
                            orderId: o.orderId,
                        });
                        seenOrderIds.add(orderIdStr);
                    } else if (hasCancelRefund || cancelRefund > 0) {
                        refundItems.push({
                            _id: `refund-cancel-${o._id}`,
                            type: 'credit',
                            title: 'Cancellation Refund',
                            amount: cancelRefund,
                            date: o.updatedAt || o.createdAt,
                            orderId: o.orderId,
                        });
                        seenOrderIds.add(orderIdStr);
                    }
                }

                // 3. Process cashback / reward credits
                const rawRewardTx = rewardTxRes?.data?.result?.items ?? rewardTxRes?.data?.result ?? [];
                const cashbackItems = (Array.isArray(rawRewardTx) ? rawRewardTx : [])
                    .filter((t) => t.type === 'credit')
                    .map((t) => ({
                        _id: t._id,
                        type: 'credit',
                        title: t.reason || t.campaignName || 'Cashback Credited',
                        amount: Math.abs(Number(t.amount || 0)),
                        date: t.createdAt,
                        orderId: t.orderPublicId || null,
                    }));

                // Sort by date descending
                paymentItems.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
                refundItems.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
                cashbackItems.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

                setTransactions(paymentItems);
                setRefunds(refundItems);
                setCashbacks(cashbackItems);
            } catch (err) {
                console.error('Wallet fetch error:', err);
                setBalance(0);
                setTransactions([]);
                setRefunds([]);
                setCashbacks([]);
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, []);

    const displayList = activeTab === 'refunds' ? refunds : activeTab === 'cashbacks' ? cashbacks : transactions;

    return (
        <AccountLayout title="Wallet">
            <div className="max-w-2xl mx-auto md:mx-0 px-4 md:px-0 pt-1 relative z-20 space-y-4">
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                    <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Available Balance</p>
                    <h2 className="text-3xl font-semibold text-slate-900 mt-1">
                        {loading ? '...' : `₹${(balance || 0).toLocaleString('en-IN')}`}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">Return refunds are credited here</p>
                </div>

                {/* Tab switcher — Bug #268 */}
                <div className="flex rounded-xl overflow-hidden border border-slate-200 bg-white">
                    {TABS.map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id)}
                            className={`flex-1 flex items-center justify-center gap-2 py-3 text-sm font-semibold transition-colors
                                ${activeTab === tab.id
                                    ? 'bg-primary text-white'
                                    : 'text-slate-500 hover:bg-slate-50'
                                }`}
                        >
                            <tab.icon size={15} />
                            {tab.label}
                        </button>
                    ))}
                </div>

                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="text-base font-semibold text-slate-800">
                            {activeTab === 'refunds' ? 'Refund History' : 'Transaction History'}
                        </h3>
                        <Wallet size={18} className="text-slate-400" />
                    </div>

                    {loading ? (
                        <div className="py-12 flex justify-center text-slate-400 text-sm font-semibold">
                            Loading...
                        </div>
                    ) : displayList.length === 0 ? (
                        <div className="py-12 flex flex-col items-center justify-center text-center px-6">
                            <p className="text-sm font-semibold text-slate-500 mb-1">
                                {activeTab === 'refunds' ? 'No refunds yet' : 'No wallet payments yet'}
                            </p>
                            <p className="text-xs text-slate-400">
                                {activeTab === 'refunds'
                                    ? 'Return and cancellation refunds will appear here.'
                                    : 'Orders paid using wallet will appear here.'}
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100">
                            {displayList.map((tx) => (
                                <div key={tx._id} className="px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 transition-colors">
                                    <div className="flex items-center gap-3">
                                        <div className={`h-10 w-10 rounded-lg flex items-center justify-center ${tx.type === 'credit' ? 'bg-brand-50 text-brand-600' : 'bg-slate-100 text-slate-700'}`}>
                                            {tx.type === 'credit' ? <ArrowDownLeft size={19} /> : <ArrowUpRight size={19} />}
                                        </div>
                                        <div>
                                            <h4 className="font-semibold text-slate-800 text-sm">{tx.title}</h4>
                                            <p className="text-[11px] text-slate-500">{formatDate(tx.date)}</p>
                                            {tx.orderId && (
                                                <p className="text-[10px] text-slate-500">#{tx.orderId}</p>
                                            )}
                                        </div>
                                    </div>
                                    <div className={`text-sm font-semibold ${tx.type === 'credit' ? 'text-brand-600' : 'text-slate-900'}`}>
                                        {tx.type === 'credit' ? '+' : '-'}₹{(tx.amount || 0).toLocaleString('en-IN')}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </AccountLayout>
    );
};

export default WalletPage;


