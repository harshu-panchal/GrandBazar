import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Card from '@shared/components/ui/Card';
import StatCard from '@shared/components/ui/StatCard';
import Badge from '@shared/components/ui/Badge';
import {
    HiOutlineBuildingOffice2,
    HiOutlineMagnifyingGlass,
    HiOutlineFunnel,
    HiOutlineCheckCircle,
    HiOutlineXCircle,
    HiOutlineEye,
    HiOutlineEyeSlash,
    HiOutlineEnvelope,
    HiOutlinePhone,
    HiOutlineDocumentText,
    HiOutlineMapPin,
    HiOutlineCalendarDays,
    HiOutlineClock,
    HiOutlineXMark,
    HiOutlineArrowPath,
    HiOutlineArrowTopRightOnSquare
} from 'react-icons/hi2';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import { adminApi } from '../services/adminApi';

const STATUS_TABS = [
    { value: 'pending', label: 'Pending Review' },
    { value: 'rejected', label: 'Rejected / Deactivated' },
    { value: 'all', label: 'All Open' },
];

// Renders the combined Seller Applications screen by default. Passing
// applicationType scopes it to one kind of request, which is how the
// Seller Admin Requests screen reuses this page rather than duplicating the
// review/approve/reject flow.
const PendingSellers = ({
    applicationType = 'all',
    title = 'Seller Applications',
    description,
    rejectedDescription,
}) => {
    const navigate = useNavigate();
    const [pendingSellers, setPendingSellers] = useState([]);
    const [statusFilter, setStatusFilter] = useState('pending');
    const [summaryStats, setSummaryStats] = useState({
        totalApplications: 0,
        receivedToday: 0,
        missingInfo: 0,
        avgReviewTimeHours: 24
    });
    const [searchTerm, setSearchTerm] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
    const [inviteForm, setInviteForm] = useState({ email: '', phone: '' });
    const [isSendingInvite, setIsSendingInvite] = useState(false);
    const [invites, setInvites] = useState([]);
    const [showInvites, setShowInvites] = useState(false);
    const [isLoadingInvites, setIsLoadingInvites] = useState(false);
    const [viewingSeller, setViewingSeller] = useState(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [showCreatePassword, setShowCreatePassword] = useState(false);
    const [createForm, setCreateForm] = useState({
        name: '',
        email: '',
        phone: '',
        password: '',
        shopName: '',
        category: 'Grocery',
        city: 'Mumbai',
    });

    const [headerCategories, setHeaderCategories] = useState([
        "Grocery", "Fruits & Vegetables", "Bakery & Dairy", "Meat & Fish", "Beverages", 
        "Snacks & Branded Foods", "Personal Care", "Household Care", "Electronics & Appliances", 
        "Fashion & Apparel", "Pharmacy & Health", "Beauty & Cosmetics", "Pet Care", "General Store"
    ]);

    const [subscriptionPlans, setSubscriptionPlans] = useState([]);
    const [approvalPlanConfig, setApprovalPlanConfig] = useState({
        businessModel: 'commission',
        applyCommission: true,
        adminCommissionType: 'percentage',
        adminCommissionValue: 10,
        adminCommissionFixedRule: 'per_qty',
        subscriptionPlanId: '',
    });

    useEffect(() => {
        const fetchHeaderCategories = async () => {
            try {
                const res = await adminApi.getCategories({ type: "header" });
                const rawPayload = res.data?.result || res.data?.results || res.data?.data || res.data;
                const items = Array.isArray(rawPayload?.items) ? rawPayload.items : (Array.isArray(rawPayload) ? rawPayload : []);
                if (Array.isArray(items) && items.length > 0) {
                    const fetchedNames = items
                        .filter(c => !c.type || c.type === 'header')
                        .map(c => typeof c === 'string' ? c : c.name)
                        .filter(Boolean);
                    if (fetchedNames.length > 0) {
                        setHeaderCategories(Array.from(new Set(fetchedNames)));
                    }
                }
            } catch (err) {
                // Fallback gracefully
            }
        };
        fetchHeaderCategories();

        const fetchSubscriptionPlans = async () => {
            try {
                const res = await adminApi.getSubscriptionPlans();
                const list = res.data?.result || res.data?.results || res.data?.data || res.data || [];
                if (Array.isArray(list)) {
                    setSubscriptionPlans(list);
                    if (list.length > 0) {
                        setApprovalPlanConfig(prev => ({ ...prev, subscriptionPlanId: list[0]._id || list[0].id }));
                    }
                }
            } catch (err) {
                // Fallback
            }
        };
        fetchSubscriptionPlans();
    }, []);

    const handleCreateVendorSubmit = async (e) => {
        e.preventDefault();
        if (!createForm.name || !createForm.email || !createForm.phone) {
            toast.error('Name, email, and phone are required');
            return;
        }
        setIsProcessing(true);
        try {
            const res = await adminApi.createVendorAccount(createForm);
            toast.success(res.data?.message || 'Vendor account created successfully! Credentials emailed.');
            setIsCreateModalOpen(false);
            setCreateForm({
                name: '',
                email: '',
                phone: '',
                password: '',
                shopName: '',
                category: 'Grocery',
                city: 'Mumbai',
            });
            fetchPendingSellers();
        } catch (err) {
            toast.error(err.response?.data?.message || err.message || 'Failed to create vendor account');
        } finally {
            setIsProcessing(false);
        }
    };

    const handleSendInvite = async (e) => {
        e.preventDefault();
        if (!inviteForm.email) {
            toast.error('Email is required to send an invite');
            return;
        }
        setIsSendingInvite(true);
        try {
            const res = await adminApi.inviteSeller(inviteForm);
            const emailDispatched = res.data?.result?.emailDispatched;
            if (emailDispatched === false) {
                toast.error(res.data?.message || 'Invite created but the email failed to send');
            } else {
                toast.success(res.data?.message || 'Invite sent');
            }
            setIsInviteModalOpen(false);
            setInviteForm({ email: '', phone: '' });
            if (showInvites) fetchInvites();
        } catch (err) {
            toast.error(err.response?.data?.message || err.message || 'Failed to send invite');
        } finally {
            setIsSendingInvite(false);
        }
    };

    const fetchInvites = async () => {
        setIsLoadingInvites(true);
        try {
            const res = await adminApi.listSellerInvites();
            // handleResponse() puts array payloads under the plural `results` key.
            setInvites(Array.isArray(res.data?.results) ? res.data.results : []);
        } catch (error) {
            toast.error('Failed to load invites');
        } finally {
            setIsLoadingInvites(false);
        }
    };

    const toggleInvitesPanel = () => {
        const next = !showInvites;
        setShowInvites(next);
        if (next && !invites.length) fetchInvites();
    };

    const fetchPendingSellers = async () => {
        setIsLoading(true);
        try {
            const response = await adminApi.getPendingSellers({
                q: searchTerm || undefined,
                status: statusFilter,
                applicationType,
            });
            const payload = response.data.result || {};
            const items = Array.isArray(payload.items) ? payload.items : [];
            setPendingSellers(items);
            setSummaryStats({
                totalApplications: payload.stats?.totalApplications ?? items.length,
                receivedToday: payload.stats?.receivedToday ?? 0,
                missingInfo: payload.stats?.missingInfo ?? items.filter((s) => (s.documents || []).length < 3).length,
                avgReviewTimeHours: payload.stats?.avgReviewTimeHours ?? 24
            });
        } catch (error) {
            console.error('Failed to fetch pending sellers', error);
            toast.error(error.response?.data?.message || 'Failed to load seller applications');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchPendingSellers();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [statusFilter, applicationType]);

    const isRejectedView = statusFilter === 'rejected';

    const stats = useMemo(() => ({
        total: summaryStats.totalApplications,
        today: summaryStats.receivedToday,
        urgent: summaryStats.missingInfo
    }), [summaryStats]);

    const filteredSellers = useMemo(() => {
        return pendingSellers.filter(s =>
            String(s.shopName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
            String(s.ownerName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
            String(s.email || '').toLowerCase().includes(searchTerm.toLowerCase())
        );
    }, [pendingSellers, searchTerm]);

    const canQuickApprove = (seller) =>
        seller.applicationType === 'seller_admin' ||
        (seller.documents && seller.documents.length > 0);

    const handleRowClick = (seller) => {
        if (seller.applicationType === 'store') {
            navigate(`/admin/sellers/active/${seller.id}`);
        }
    };

    const reviewDocuments = useMemo(() => {
        if (!viewingSeller) {
            return [];
        }

        if (Array.isArray(viewingSeller.documentFiles) && viewingSeller.documentFiles.length) {
            return viewingSeller.documentFiles;
        }

        return (viewingSeller.documents || []).map((label, index) => ({
            key: `legacy-${index}`,
            label,
            url: '',
            fileName: label,
            isViewable: false,
            fileType: 'unknown'
        }));
    }, [viewingSeller]);

    const handleApprove = async (id, { reactivate = false } = {}) => {
        setIsProcessing(true);
        try {
            // Only the admin's per-store commission override is sent. The
            // business model is the seller's own choice after approval, and a
            // complimentary plan is granted from Subscriptions, not here — the
            // plan id below used to be auto-filled with whatever plan happened
            // to be first, which nobody ever picked.
            const payload = {
                commissionConfig: {
                    applyCommission: approvalPlanConfig.applyCommission,
                    adminCommissionType: approvalPlanConfig.adminCommissionType,
                    adminCommissionValue: Number(approvalPlanConfig.adminCommissionValue || 0),
                    adminCommissionFixedRule: approvalPlanConfig.adminCommissionFixedRule,
                },
            };
            await adminApi.approveSeller(id, payload);
            setIsReviewModalOpen(false);
            setViewingSeller(null);
            toast.success(reactivate ? 'Seller account reactivated successfully' : 'Seller approved with selected plan & commission settings!');
            await fetchPendingSellers();
        } catch (error) {
            console.error('Failed to approve seller', error);
            toast.error(error.response?.data?.message || 'Failed to approve seller');
        } finally {
            setIsProcessing(false);
        }
    };

    const handleReactivate = (id) => {
        if (!window.confirm('Reactivate this seller admin account? The owner will regain dashboard access.')) {
            return;
        }
        handleApprove(id, { reactivate: true });
    };

    const handleReject = async (id) => {
        if (window.confirm('Are you sure you want to reject this application?')) {
            setIsProcessing(true);
            try {
                const reason = window.prompt('Optional rejection reason (leave blank if not needed):') || '';
                await adminApi.rejectSeller(id, { reason });
                setIsReviewModalOpen(false);
                setViewingSeller(null);
                toast.success('Seller application rejected');
                await fetchPendingSellers();
            } catch (error) {
                console.error('Failed to reject seller', error);
                toast.error(error.response?.data?.message || 'Failed to reject seller');
            } finally {
                setIsProcessing(false);
            }
        }
    };

    return (
        <div className="ds-section-spacing animate-in fade-in slide-in-from-bottom-2 duration-700 pb-16">
            {/* Page Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <h1 className="ds-h1 flex items-center gap-2">
                        {title}
                        {statusFilter === 'pending' && (
                            <Badge variant="warning" className="admin-tiny px-1.5 py-0 font-bold animate-pulse">Action Required</Badge>
                        )}
                        {isRejectedView && (
                            <Badge variant="error" className="admin-tiny px-1.5 py-0 font-bold">Needs Reactivation</Badge>
                        )}
                    </h1>
                    <p className="ds-description mt-0.5">
                        {isRejectedView
                            ? (rejectedDescription
                                || 'Review rejected or deactivated seller admin accounts and shops. Reactivate to restore dashboard access.')
                            : (description
                                || 'Check new seller applications before they can start selling.')}
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={toggleInvitesPanel}
                        className="px-4 py-2.5 bg-white text-slate-700 ring-1 ring-slate-200 rounded-xl text-xs font-bold uppercase tracking-wider transition-all hover:bg-slate-50 active:scale-95 flex items-center gap-2"
                    >
                        {showInvites ? 'Hide Invites' : 'View Invites'}
                    </button>
                    <button
                        type="button"
                        onClick={() => setIsInviteModalOpen(true)}
                        className="px-4 py-2.5 bg-white text-slate-700 ring-1 ring-slate-200 rounded-xl text-xs font-bold uppercase tracking-wider transition-all hover:bg-slate-50 shadow-sm active:scale-95 flex items-center gap-2"
                    >
                        + Invite Seller
                    </button>
                    <button
                        type="button"
                        onClick={() => setIsCreateModalOpen(true)}
                        className="px-4 py-2.5 bg-black text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all hover:bg-slate-800 shadow-md active:scale-95 flex items-center gap-2"
                    >
                        + Create Vendor Account
                    </button>
                    <div className="flex items-center gap-2 bg-amber-50 px-4 py-2.5 rounded-xl ring-1 ring-amber-100">
                        <HiOutlineClock className="h-4 w-4 text-amber-600" />
                        <span className="text-[10px] font-bold text-amber-700 uppercase tracking-widest">Avg Review: {summaryStats.avgReviewTimeHours}h</span>
                    </div>
                </div>
            </div>

            {showInvites && (
                <Card className="p-5">
                    <h3 className="text-xs font-black text-slate-500 uppercase tracking-widest mb-3">
                        Sent Invites
                    </h3>
                    {isLoadingInvites ? (
                        <p className="text-xs text-slate-400">Loading...</p>
                    ) : invites.length === 0 ? (
                        <p className="text-xs text-slate-400">No invites sent yet.</p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="border-b border-slate-100">
                                        <th className="py-2 pr-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Email</th>
                                        <th className="py-2 pr-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Phone</th>
                                        <th className="py-2 pr-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Sent</th>
                                        <th className="py-2 pr-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {invites.map((inv) => (
                                        <tr key={inv._id}>
                                            <td className="py-2 pr-4 text-xs font-bold text-slate-800">{inv.email}</td>
                                            <td className="py-2 pr-4 text-xs text-slate-500">{inv.phone || '—'}</td>
                                            <td className="py-2 pr-4 text-xs text-slate-500">
                                                {inv.createdAt ? new Date(inv.createdAt).toLocaleDateString('en-IN') : '—'}
                                            </td>
                                            <td className="py-2 pr-4">
                                                <Badge variant={inv.status === 'used' ? 'success' : inv.status === 'expired' ? 'error' : 'warning'} className="text-[9px]">
                                                    {inv.status}
                                                </Badge>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {isInviteModalOpen && (
                <div className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center p-4" onClick={() => setIsInviteModalOpen(false)}>
                    <div className="bg-white rounded-2xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
                        <h3 className="text-base font-black text-slate-900 uppercase tracking-wider mb-4">Invite Seller</h3>
                        <form onSubmit={handleSendInvite} className="space-y-3">
                            <div>
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Email *</label>
                                <input
                                    type="email"
                                    required
                                    value={inviteForm.email}
                                    onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                                    className="w-full mt-1 px-3 py-2.5 bg-slate-50 border-none rounded-xl text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-brand-500/10"
                                    placeholder="prospect@example.com"
                                />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Phone (optional)</label>
                                <input
                                    type="tel"
                                    value={inviteForm.phone}
                                    onChange={(e) => setInviteForm({ ...inviteForm, phone: e.target.value })}
                                    className="w-full mt-1 px-3 py-2.5 bg-slate-50 border-none rounded-xl text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-brand-500/10"
                                    placeholder="9876543210"
                                />
                            </div>
                            <p className="text-[10px] text-slate-400">
                                We'll email them a link to start their seller application. The link expires in 14 days.
                            </p>
                            <div className="flex justify-end gap-2 pt-2">
                                <button type="button" onClick={() => setIsInviteModalOpen(false)} className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl">
                                    Cancel
                                </button>
                                <button type="submit" disabled={isSendingInvite} className="px-4 py-2 bg-black text-white rounded-xl text-xs font-bold hover:bg-slate-800 disabled:opacity-50">
                                    {isSendingInvite ? 'Sending...' : 'Send Invite'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Status Tabs */}
            <div className="flex flex-wrap gap-2">
                {STATUS_TABS.map((tab) => (
                    <button
                        key={tab.value}
                        type="button"
                        onClick={() => setStatusFilter(tab.value)}
                        className={cn(
                            'px-4 py-2.5 rounded-xl text-xs font-bold transition-all ring-1',
                            statusFilter === tab.value
                                ? 'bg-slate-900 text-white ring-slate-900 shadow-lg'
                                : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
                        )}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            {/* Quick Stats */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[
                    { label: 'Total Applications', val: stats.total, icon: HiOutlineDocumentText, color: 'text-brand-600', bg: 'bg-brand-50' },
                    { label: 'Received Today', val: stats.today, icon: HiOutlineCalendarDays, color: 'text-brand-600', bg: 'bg-brand-50' },
                    { label: 'Missing Info', val: stats.urgent, icon: HiOutlineXCircle, color: 'text-rose-600', bg: 'bg-rose-50' }
                ].map((stat, i) => (
                    <StatCard key={i} label={stat.label} value={stat.val} icon={stat.icon} color={stat.color} bg={stat.bg} />
                ))}
            </div>

            {/* Content Area */}
            <Card className="border-none shadow-xl ring-1 ring-slate-100 overflow-hidden rounded-xl">
                <div className="p-6 border-b border-slate-50 flex flex-col md:flex-row gap-4 items-center justify-between bg-white">
                    <div className="relative flex-1 w-full max-w-md">
                        <HiOutlineMagnifyingGlass className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                            type="text"
                            placeholder="Search by shop name or owner..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border-none rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-primary/10"
                        />
                    </div>
                    <button className="flex items-center gap-2 px-4 py-2.5 bg-white ring-1 ring-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all">
                        <HiOutlineFunnel className="h-4 w-4" />
                        <span>Filter by Date</span>
                    </button>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-slate-50/50 border-b border-slate-100">
                                <th className="ds-table-header-cell px-6">Applicant</th>
                                <th className="ds-table-header-cell px-6">Documentation</th>
                                {isRejectedView && (
                                    <th className="ds-table-header-cell px-6">Rejection Reason</th>
                                )}
                                <th className="ds-table-header-cell px-6">Applied On</th>
                                <th className="ds-table-header-cell px-6 !text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {isLoading ? (
                                <tr>
                                    <td colSpan={isRejectedView ? 5 : 4} className="px-6 py-20 text-center">
                                        <div className="flex flex-col items-center justify-center gap-3">
                                            <HiOutlineArrowPath className="h-8 w-8 text-slate-300 animate-spin" />
                                            <p className="text-slate-500 font-bold text-sm">Loading seller applications...</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredSellers.length > 0 ? filteredSellers.map((s) => (
                                <tr key={s.id} className="hover:bg-slate-50/30 transition-colors group">
                                    <td className="px-6 py-5 align-middle">
                                        <div
                                            className="flex items-center gap-4 cursor-pointer group/name"
                                            onClick={() => handleRowClick(s)}
                                        >
                                            <div className="h-10 w-10 rounded-xl overflow-hidden bg-slate-100 ring-2 ring-slate-100 group-hover:ring-primary/20 transition-all">
                                                <div className="h-full w-full flex items-center justify-center bg-slate-100 text-slate-400">
                                                    <HiOutlineBuildingOffice2 className="h-5 w-5" />
                                                </div>
                                            </div>
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <p className="text-sm font-bold text-slate-900 group-hover/name:text-primary transition-colors">{s.shopName}</p>
                                                    <Badge variant={s.applicationType === 'seller_admin' ? 'info' : 'gray'} className="text-[8px] px-1.5 py-0 uppercase">
                                                        {s.applicationType === 'seller_admin' ? 'Admin Account' : 'New Shop'}
                                                    </Badge>
                                                </div>
                                                <p className="text-[10px] font-bold text-slate-400">{s.ownerName}</p>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-5 align-middle">
                                        <div className="flex flex-wrap gap-1.5 items-center">
                                            {s.applicationType === 'seller_admin' ? (
                                                <span className="px-2 py-0.5 bg-sky-50 text-sky-600 text-[8px] font-bold rounded-full ring-1 ring-sky-100 uppercase">Account Only</span>
                                            ) : (s.documents || []).map((doc, idx) => (
                                                <span key={idx} className="px-2 py-0.5 bg-brand-50 text-brand-600 text-[8px] font-bold rounded-full ring-1 ring-brand-100 uppercase">{doc}</span>
                                            ))}
                                        </div>
                                    </td>
                                    {isRejectedView && (
                                        <td className="px-6 py-5 align-middle">
                                            <p className="text-xs font-semibold text-rose-600 max-w-[220px]">
                                                {s.rejectionReason || 'No reason provided'}
                                            </p>
                                        </td>
                                    )}
                                    <td className="px-6 py-5 align-middle">
                                        <div className="flex flex-col justify-center">
                                            <span className="text-xs font-bold text-slate-700">{s.applicationDate}</span>
                                            <span className="text-[9px] font-medium text-slate-400">Received {s.receivedAt || 'Recently'}</span>
                                        </div>
                                    </td>
                                    <td className="px-6 py-5 text-right align-middle">
                                        <div className="flex items-center justify-end gap-3 h-full">
                                            {(isRejectedView || s.status === 'rejected') ? (
                                                <button
                                                    onClick={() => handleReactivate(s.id)}
                                                    className="h-9 px-4 bg-emerald-600 text-white rounded-xl text-[10px] font-bold hover:bg-emerald-700 transition-all shadow-md flex items-center gap-2"
                                                    title="Reactivate account"
                                                >
                                                    <HiOutlineArrowPath className="h-4 w-4" />
                                                    REACTIVATE
                                                </button>
                                            ) : (
                                                <>
                                                    {canQuickApprove(s) && (
                                                        <button
                                                            onClick={() => handleApprove(s.id)}
                                                            className="h-8 w-8 flex items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white transition-all ring-1 ring-emerald-100"
                                                            title="Quick Approve"
                                                        >
                                                            <HiOutlineCheckCircle className="h-5 w-5" />
                                                        </button>
                                                    )}
                                                    <button
                                                        onClick={() => handleReject(s.id)}
                                                        className="h-8 w-8 flex items-center justify-center rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white transition-all ring-1 ring-rose-100"
                                                        title="Quick Reject"
                                                    >
                                                        <HiOutlineXCircle className="h-5 w-5" />
                                                    </button>
                                                </>
                                            )}
                                            <div className="w-[1px] h-4 bg-slate-200 mx-1" />
                                            <button
                                                onClick={() => { setViewingSeller(s); setIsReviewModalOpen(true); }}
                                                className="h-9 px-4 bg-brand-600 text-white rounded-xl text-[10px] font-bold hover:bg-brand-700 transition-all shadow-md shadow-brand-100 hover:-translate-y-0.5 flex items-center gap-2"
                                            >
                                                <HiOutlineEye className="h-4 w-4" />
                                                REVIEW
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            )) : (
                                <tr>
                                    <td colSpan={isRejectedView ? 5 : 4} className="px-6 py-20 text-center">
                                        <div className="flex flex-col items-center justify-center">
                                            <div className="h-16 w-16 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                                                <HiOutlineCheckCircle className="h-8 w-8 text-slate-200" />
                                            </div>
                                            <p className="text-slate-500 font-bold text-sm">
                                                {isRejectedView
                                                    ? 'No rejected or deactivated applications found.'
                                                    : 'All caught up! No pending applications.'}
                                            </p>
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>

            {/* Review Modal */}
            <AnimatePresence>
                {isReviewModalOpen && viewingSeller && (
                    <div className="fixed inset-0 z-[9999] overflow-y-auto" data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch>
                        <div className="min-h-full flex items-center justify-center p-4 lg:p-4">
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="fixed inset-0 bg-slate-900/80 backdrop-blur-md"
                                onClick={() => setIsReviewModalOpen(false)}
                            />

                            <motion.div
                                initial={{ opacity: 0, scale: 0.9, y: 30 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.9, y: 30 }}
                                className="w-full max-w-4xl relative z-10 bg-white rounded-2xl shadow-2xl overflow-hidden"
                            >
                                <div className="grid grid-cols-1 lg:grid-cols-12">
                                    {/* Sidebar Info */}
                                    <div className="lg:col-span-4 bg-slate-50 p-4 border-r border-slate-100 flex flex-col">
                                        <div className="flex justify-between items-start mb-8">
                                            <div className="h-20 w-20 rounded-xl bg-white shadow-xl flex items-center justify-center ds-stat-large font-bold text-primary border-4 border-white">
                                                {(viewingSeller.shopName || 'S').charAt(0)}
                                            </div>
                                            <button
                                                onClick={() => setIsReviewModalOpen(false)}
                                                className="lg:hidden p-2 hover:bg-slate-200 rounded-full"
                                            >
                                                <HiOutlineXMark className="h-5 w-5" />
                                            </button>
                                        </div>

                                        <div className="space-y-6">
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <h3 className="ds-h2 leading-tight">{viewingSeller.shopName}</h3>
                                                    {viewingSeller.applicationType === 'seller_admin' && (
                                                        <Badge variant="info" className="text-[8px] uppercase">Admin Account</Badge>
                                                    )}
                                                </div>
                                                <p className="text-xs font-bold text-primary mt-1 uppercase tracking-widest">
                                                    {(Array.isArray(viewingSeller.categories) && viewingSeller.categories.length > 0
                                                        ? viewingSeller.categories.join(' + ')
                                                        : viewingSeller.category || 'General')} PARTNER
                                                </p>
                                            </div>

                                            <div className="space-y-4">
                                                <div className="flex items-center gap-3">
                                                    <HiOutlineBuildingOffice2 className="h-4 w-4 text-slate-400" />
                                                    <span className="text-xs font-bold text-slate-700">{viewingSeller.ownerName}</span>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <HiOutlineEnvelope className="h-4 w-4 text-slate-400" />
                                                    <span className="text-xs font-semibold text-slate-500">{viewingSeller.email}</span>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <HiOutlinePhone className="h-4 w-4 text-slate-400" />
                                                    <span className="text-xs font-bold text-slate-700">{viewingSeller.phone}</span>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <HiOutlineMapPin className="h-4 w-4 text-slate-400" />
                                                    <span className="text-xs font-semibold text-slate-500">{viewingSeller.location}</span>
                                                </div>
                                            </div>

                                            <div className="pt-6 border-t border-slate-200">
                                                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Application Memo</h4>
                                                <p className="text-xs font-medium text-slate-600 italic leading-relaxed">
                                                    "{viewingSeller.description}"
                                                </p>
                                            </div>
                                        </div>
                                        {viewingSeller.businessModel && (
                                            <div className="mt-8 lg:mt-auto pt-6 border-t border-slate-200 text-xs text-slate-600">
                                                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Business Model</h4>
                                                {viewingSeller.businessModel === 'commission' ? (
                                                    <Badge variant="info">Commission</Badge>
                                                ) : viewingSeller.businessModel === 'subscription' ? (
                                                    <div className="space-y-1">
                                                        <Badge variant="success">Subscription</Badge>
                                                        {viewingSeller.subscription ? (
                                                            <>
                                                                <p className="font-bold text-slate-800 pt-2">{viewingSeller.subscription.name}</p>
                                                                <p>{viewingSeller.subscription.isComplimentary ? 'Complimentary' : viewingSeller.subscription.price != null ? `₹${Number(viewingSeller.subscription.price).toLocaleString('en-IN')}` : 'Price unavailable'}</p>
                                                                <p>{viewingSeller.subscription.shopCount ?? '—'} shops · {viewingSeller.subscription.productCountPerShop ?? '—'} products per shop</p>
                                                                <p>Valid until {new Date(viewingSeller.subscription.currentPeriodEnd).toLocaleDateString('en-IN')}</p>
                                                            </>
                                                        ) : <p className="pt-2">No active subscription</p>}
                                                    </div>
                                                ) : null}
                                            </div>
                                        )}
                                    </div>

                                    {/* Main Review Section */}
                                    <div className="lg:col-span-8 p-4 lg:p-5 bg-white relative">
                                        <button
                                            onClick={() => setIsReviewModalOpen(false)}
                                            className="hidden lg:block absolute right-8 top-4 p-2 hover:bg-slate-100 rounded-full transition-colors"
                                        >
                                            <HiOutlineXMark className="h-6 w-6 text-slate-300" />
                                        </button>

                                        <div className="ds-section-spacing">
                                            {/* Quick Onboarding Fields */}
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-4 border-b border-slate-100">
                                                <div className="bg-slate-50 p-4 rounded-xl">
                                                    <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Identity Info</h5>
                                                    <div className="space-y-1">
                                                        <p className="text-xs font-bold text-slate-700 flex justify-between">
                                                            <span>Aadhaar No:</span>
                                                            <span className="font-mono text-slate-900">{viewingSeller.aadharNumber || "N/A"}</span>
                                                        </p>
                                                        <p className="text-xs font-bold text-slate-700 flex justify-between">
                                                            <span>PAN No:</span>
                                                            <span className="font-mono text-slate-900 uppercase">{viewingSeller.panNumber || "N/A"}</span>
                                                        </p>
                                                        <p className="text-xs font-bold text-slate-700 flex justify-between">
                                                            <span>GSTIN:</span>
                                                            <span className="font-mono text-slate-900 uppercase">{viewingSeller.gstNumber || "N/A"}</span>
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="bg-slate-50 p-4 rounded-xl">
                                                    <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Bank Details</h5>
                                                    <div className="space-y-1">
                                                        <p className="text-xs font-bold text-slate-700 flex justify-between">
                                                            <span>Bank:</span>
                                                            <span className="text-slate-900">{viewingSeller.bankName || "N/A"}</span>
                                                        </p>
                                                        <p className="text-xs font-bold text-slate-700 flex justify-between">
                                                            <span>Holder:</span>
                                                            <span className="text-slate-900">{viewingSeller.accountHolder || "N/A"}</span>
                                                        </p>
                                                        <p className="text-xs font-bold text-slate-700 flex justify-between">
                                                            <span>Account No:</span>
                                                            <span className="font-mono text-slate-900">{viewingSeller.accountNumber || "N/A"}</span>
                                                        </p>
                                                        <p className="text-xs font-bold text-slate-700 flex justify-between">
                                                            <span>IFSC:</span>
                                                            <span className="font-mono text-slate-900 uppercase">{viewingSeller.ifsc || "N/A"}</span>
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>

                                            <div>
                                                <div className="flex items-center gap-2 mb-2">
                                                    <HiOutlineDocumentText className="h-5 w-5 text-brand-500" />
                                                    <h4 className="text-sm font-bold text-slate-900">
                                                        {viewingSeller.applicationType === 'seller_admin'
                                                            ? 'Account Registration'
                                                            : 'Submitted Verification Documents'}
                                                    </h4>
                                                </div>
                                                <p className="text-xs text-slate-400 font-medium">
                                                    {viewingSeller.applicationType === 'seller_admin'
                                                        ? 'Review contact details before approving this seller admin account.'
                                                        : 'Check each document before final approval.'}
                                                </p>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                {reviewDocuments.length > 0 ? reviewDocuments.map((doc) => (
                                                    <div
                                                        key={doc.key}
                                                        className={`p-4 rounded-2xl border-2 transition-all group ${doc.isViewable
                                                                ? 'border-slate-50 bg-slate-50/50 hover:bg-white hover:border-brand-100'
                                                                : 'border-slate-100 bg-slate-50/70'
                                                            }`}
                                                    >
                                                        <div className="flex items-center justify-between gap-4">
                                                            <div className="flex items-center gap-3 min-w-0">
                                                                <div className="h-10 w-10 rounded-xl bg-white flex items-center justify-center shadow-sm shrink-0 group-hover:scale-110 transition-transform">
                                                                    <HiOutlineDocumentText className="h-5 w-5 text-brand-400" />
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <p className="text-xs font-bold text-slate-700">{doc.label}</p>
                                                                    <p className={`text-[9px] font-bold uppercase tracking-tighter truncate ${doc.isViewable ? 'text-brand-500' : 'text-amber-500'
                                                                        }`}>
                                                                        {doc.isViewable
                                                                            ? doc.fileType === 'pdf'
                                                                                ? 'SECURE PDF'
                                                                                : 'SECURE IMAGE'
                                                                            : 'FILE LINK NOT AVAILABLE'}
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            {doc.isViewable ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => window.open(doc.url, '_blank', 'noopener,noreferrer')}
                                                                    className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-900 text-white text-[10px] font-bold uppercase tracking-wider hover:bg-slate-800 transition-colors shrink-0"
                                                                >
                                                                    <HiOutlineArrowTopRightOnSquare className="h-3.5 w-3.5" />
                                                                    <span>View</span>
                                                                </button>
                                                            ) : (
                                                                <div className="h-6 w-6 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 shrink-0">
                                                                    <HiOutlineXMark className="h-3.5 w-3.5" />
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                )) : (
                                                    <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center">
                                                        <p className="text-sm font-bold text-slate-500">No documents were submitted with this application.</p>
                                                    </div>
                                                )}
                                            </div>

                                            {viewingSeller.rejectionReason ? (
                                                <div className="rounded-xl border border-rose-100 bg-rose-50 px-4 py-3">
                                                    <p className="text-[10px] font-black text-rose-500 uppercase tracking-widest">Rejection Reason</p>
                                                    <p className="text-xs font-semibold text-rose-700 mt-1">{viewingSeller.rejectionReason}</p>
                                                </div>
                                            ) : null}

                                            <div className="bg-amber-50 rounded-xl p-6 border border-amber-100/50">
                                                <div className="flex gap-4">
                                                    <div className="h-10 w-10 rounded-full bg-amber-200 flex items-center justify-center shrink-0">
                                                        <HiOutlineCheckCircle className="h-6 w-6 text-amber-700" />
                                                    </div>
                                                    <div>
                                                        <h5 className="text-xs font-bold text-amber-900">Initial Review Passed</h5>
                                                        <p className="text-[10px] text-amber-700/80 font-medium mt-1 leading-relaxed">
                                                            {viewingSeller.applicationType === 'seller_admin'
                                                                ? 'Email and phone were verified during registration. Approve to let this seller admin add shops.'
                                                                : 'Our system automatically checked all basic identity and shop locations. You need to check documents manually now.'}
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Action Bar */}
                                            <div className="flex items-center gap-4 pt-6">
                                                {(isRejectedView || viewingSeller.status === 'rejected') ? (
                                                    <button
                                                        disabled={isProcessing}
                                                        onClick={() => handleReactivate(viewingSeller.id)}
                                                        className="flex-1 py-4 bg-emerald-600 text-white rounded-2xl text-[10px] font-bold tracking-widest shadow-2xl hover:bg-emerald-700 transition-all transform active:scale-[0.98] uppercase flex items-center justify-center gap-2"
                                                    >
                                                        {isProcessing ? (
                                                            <>
                                                                <HiOutlineArrowPath className="h-4 w-4 animate-spin" />
                                                                <span>REACTIVATING...</span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <HiOutlineArrowPath className="h-4 w-4" />
                                                                <span>REACTIVATE ACCOUNT</span>
                                                            </>
                                                        )}
                                                    </button>
                                                ) : (
                                                    <>
                                                        <button
                                                            disabled={isProcessing}
                                                            onClick={() => handleReject(viewingSeller.id)}
                                                            className="flex-1 py-4 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-600 rounded-2xl text-[10px] font-bold tracking-widest transition-all uppercase"
                                                        >
                                                            REJECT APPLICATION
                                                        </button>
                                                        {canQuickApprove(viewingSeller) && (
                                                            <button
                                                                disabled={isProcessing}
                                                                onClick={() => handleApprove(viewingSeller.id)}
                                                                className="flex-[2] py-4 bg-slate-900 text-white rounded-2xl text-[10px] font-bold tracking-widest shadow-2xl hover:bg-slate-800 transition-all transform active:scale-[0.98] uppercase flex items-center justify-center gap-2"
                                                            >
                                                                {isProcessing ? (
                                                                    <>
                                                                        <HiOutlineArrowPath className="h-4 w-4 animate-spin" />
                                                                        <span>FINALIZING...</span>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <HiOutlineCheckCircle className="h-4 w-4" />
                                                                        <span>APPROVE SELLER</span>
                                                                    </>
                                                                )}
                                                            </button>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        </div>
                    </div>
                )}

                {/* Create Vendor Account Modal */}
                {isCreateModalOpen && (
                    <div className="fixed inset-0 z-[9999] overflow-y-auto bg-slate-900/60 backdrop-blur-sm" data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch>
                        <div className="flex min-h-full items-center justify-center p-4">
                            <motion.div
                                initial={{ opacity: 0, scale: 0.95 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.95 }}
                                className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-100"
                            >
                                <div className="flex items-center justify-between border-b border-slate-100 p-6 bg-slate-50/50">
                                    <div>
                                        <h3 className="text-base font-black text-slate-900 uppercase tracking-wider">Create Vendor Account</h3>
                                        <p className="text-xs font-medium text-slate-500 mt-0.5">Admin-assisted vendor setup with email credentials dispatch</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsCreateModalOpen(false)}
                                        className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                    >
                                        <HiOutlineXMark className="h-5 w-5" />
                                    </button>
                                </div>

                                <form onSubmit={handleCreateVendorSubmit} className="p-6 space-y-4">
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Full Name *</label>
                                        <input
                                            type="text"
                                            required
                                            value={createForm.name}
                                            onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                                            placeholder="e.g. Ramesh Kumar"
                                            className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-brand-500/20"
                                        />
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Email Address *</label>
                                            <input
                                                type="email"
                                                required
                                                autoComplete="off"
                                                value={createForm.email}
                                                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                                                placeholder="ramesh@example.com"
                                                className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-brand-500/20"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Phone Number *</label>
                                            <input
                                                type="text"
                                                required
                                                value={createForm.phone}
                                                onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                                                placeholder="+919876543210"
                                                className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-brand-500/20"
                                            />
                                        </div>
                                    </div>

                                    <div className="space-y-1">
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Password (Leave blank for auto-generated)</label>
                                        <div className="relative">
                                            <input
                                                type={showCreatePassword ? "text" : "password"}
                                                autoComplete="new-password"
                                                value={createForm.password}
                                                onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                                                placeholder="Auto-generated if empty"
                                                className="w-full px-4 py-3 pr-11 bg-slate-50 border-none rounded-xl text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-brand-500/20"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowCreatePassword(!showCreatePassword)}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors focus:outline-none"
                                            >
                                                {showCreatePassword ? <HiOutlineEyeSlash className="h-4.5 w-4.5" /> : <HiOutlineEye className="h-4.5 w-4.5" />}
                                            </button>
                                        </div>
                                    </div>

                                    <div className="space-y-1 pt-2 border-t border-slate-100">
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Shop / Business Name (Optional)</label>
                                        <input
                                            type="text"
                                            value={createForm.shopName}
                                            onChange={(e) => setCreateForm({ ...createForm, shopName: e.target.value })}
                                            placeholder="e.g. Ramesh Supermart"
                                            className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-brand-500/20"
                                        />
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Category</label>
                                            <select
                                                value={createForm.category}
                                                onChange={(e) => setCreateForm({ ...createForm, category: e.target.value })}
                                                className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-brand-500/20 cursor-pointer"
                                            >
                                                {headerCategories.map((cat) => (
                                                    <option key={cat} value={cat}>
                                                        {cat}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">City</label>
                                            <input
                                                type="text"
                                                value={createForm.city}
                                                onChange={(e) => setCreateForm({ ...createForm, city: e.target.value })}
                                                placeholder="Mumbai"
                                                className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-brand-500/20"
                                            />
                                        </div>
                                    </div>

                                    <div className="pt-4 flex items-center justify-end gap-3">
                                        <button
                                            type="button"
                                            onClick={() => setIsCreateModalOpen(false)}
                                            className="px-5 py-3 text-xs font-bold text-slate-500 hover:text-slate-700"
                                        >
                                            CANCEL
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={isProcessing}
                                            className="px-6 py-3 bg-black text-white rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-slate-800 disabled:opacity-50"
                                        >
                                            {isProcessing ? 'CREATING & SENDING EMAIL...' : 'CREATE & SEND CREDENTIALS'}
                                        </button>
                                    </div>
                                </form>
                            </motion.div>
                        </div>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default PendingSellers;
