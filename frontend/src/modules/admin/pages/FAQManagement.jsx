// Ultimate FAQ Management System - Functional Version
import React, { useState, useMemo, useEffect } from 'react';
import PageHeader from '@shared/components/ui/PageHeader';
import { DashCard, KpiGrid, KpiCell } from '@shared/components/dashboard/common';
import Modal from '@shared/components/ui/Modal';
import {
    Plus,
    Search,
    Edit3,
    Trash2,
    Eye,
    EyeOff,
    ChevronDown,
    ChevronUp,
    MessageSquare,
    Layers,
    TrendingUp,
    Save,
    CheckCircle2,
    Loader2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@shared/components/ui/Toast';
import Pagination from '@shared/components/ui/Pagination';
import { adminApi } from '../services/adminApi';

const FAQManagement = () => {
    const { showToast } = useToast();
    const [searchTerm, setSearchTerm] = useState('');
    const [activeCategory, setActiveCategory] = useState('All');
    const [expandedId, setExpandedId] = useState(null);
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
    const [sortBy, setSortBy] = useState('Most Viewed');
    const [editingFaqId, setEditingFaqId] = useState(null);

    // Form States
    const [newFaq, setNewFaq] = useState({
        question: '',
        answer: '',
        category: 'Customer',
        status: 'published'
    });

    const [isLoading, setIsLoading] = useState(true);
    const [newCategoryName, setNewCategoryName] = useState('');

    // Categories State
    const [categories, setCategories] = useState([
        { id: 1, name: 'Customer', color: 'sky' },
        { id: 2, name: 'Seller', color: 'indigo' },
        { id: 3, name: 'Delivery', color: 'amber' },
        { id: 4, name: 'Orders', color: 'emerald' },
    ]);

    const [faqs, setFaqs] = useState([]);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);
    const [total, setTotal] = useState(0);

    useEffect(() => {
        const timer = setTimeout(() => {
            fetchFaqs(1);
        }, 500);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pageSize, searchTerm, activeCategory]);

    const fetchFaqs = async (requestedPage = 1) => {
        setIsLoading(true);
        try {
            const params = { 
                page: requestedPage, 
                limit: pageSize,
                search: searchTerm.trim() || undefined,
                category: activeCategory !== 'All' ? activeCategory : undefined
            };
            const response = await adminApi.getFAQs(params);
            const payload = response.data.result || {};
            const data = Array.isArray(payload.items) ? payload.items : (response.data.results || []);
            setFaqs(data);
            setTotal(typeof payload.total === 'number' ? payload.total : data.length);
            setPage(typeof payload.page === 'number' ? payload.page : requestedPage);
        } catch (error) {
            showToast('Failed to fetch FAQs', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    // Computed Categories with Counts
    const categoriesWithCounts = useMemo(() => {
        return categories.map(cat => ({
            ...cat,
            count: faqs.filter(f => f.category === cat.name).length
        }));
    }, [categories, faqs]);

    // Core Filtering and Sorting Logic
    const filteredAndSortedFaqs = useMemo(() => {
        let result = [...faqs];

        // Sorting Logic
        switch (sortBy) {
            case 'Most Viewed':
                result.sort((a, b) => (b.views || 0) - (a.views || 0));
                break;
            case 'Newest First':
                result.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
                break;
            case 'Alphabetical':
                result.sort((a, b) => (a.question || '').localeCompare(b.question || ''));
                break;
            default:
                break;
        }

        return result;
    }, [faqs, searchTerm, activeCategory, sortBy]);

    // Actions
    const handleSaveFaq = async (e) => {
        e.preventDefault();

        try {
            if (editingFaqId) {
                await adminApi.updateFAQ(editingFaqId, newFaq);
                showToast(`FAQ updated successfully`, 'success');
            } else {
                await adminApi.createFAQ(newFaq);
                showToast(`FAQ created successfully`, 'success');
            }
            fetchFaqs(page);
            setIsAddModalOpen(false);
            setEditingFaqId(null);
            setNewFaq({ question: '', answer: '', category: 'Customer', status: 'published' });
        } catch (error) {
            showToast('Failed to save FAQ', 'error');
        }
    };

    const handleEditClick = (faq) => {
        setNewFaq({
            question: faq.question,
            answer: faq.answer,
            category: faq.category,
            status: faq.status
        });
        setEditingFaqId(faq._id);
        setIsAddModalOpen(true);
    };

    const handleDeleteFaq = async (id) => {
        try {
            await adminApi.deleteFAQ(id);
            fetchFaqs(page);
            showToast('FAQ deleted successfully', 'warning');
        } catch (error) {
            showToast('Failed to delete FAQ', 'error');
        }
    };

    const handleToggleStatus = async (faq) => {
        try {
            const newStatus = faq.status === 'published' ? 'draft' : 'published';
            await adminApi.updateFAQ(faq._id, { status: newStatus });
            fetchFaqs(page);
            showToast('Visibility state updated', 'info');
        } catch (error) {
            showToast('Failed to update status', 'error');
        }
    };

    const handleAddCategory = () => {
        if (!newCategoryName.trim()) return;
        const colors = ['sky', 'emerald', 'amber', 'rose', 'indigo', 'pink', 'violet'];
        const randomColor = colors[Math.floor(Math.random() * colors.length)];
        setCategories([...categories, { id: Date.now(), name: newCategoryName, color: randomColor }]);
        setNewCategoryName('');
        showToast('New taxonomy node generated', 'success');
    };

    const handleDeleteCategory = (name) => {
        setCategories(categories.filter(c => c.name !== name));
        showToast('Category node removed', 'warning');
    };

    return (
        <div className="flex flex-col gap-3 pb-10">
            <PageHeader
                className="!mb-0"
                title="FAQ Management"
                description="Manage categories and help customers with common questions."
                actions={
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setIsCategoryModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 transition-colors"
                        >
                            <Layers className="h-3.5 w-3.5" />
                            Categories
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsAddModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            Add FAQ
                        </button>
                    </div>
                }
            />

            {/* KPI Strip */}
            <KpiGrid className="grid-cols-2 lg:grid-cols-4">
                <KpiCell
                    icon={MessageSquare}
                    label="Total FAQs"
                    value={total}
                    footnote="in knowledge base"
                />
                <KpiCell
                    icon={TrendingUp}
                    label="Total Views"
                    value={faqs.reduce((acc, f) => acc + (f.views || 0), 0).toLocaleString()}
                    footnote="on current page"
                />
                <KpiCell
                    icon={CheckCircle2}
                    label="Published"
                    value={faqs.filter(f => f.status === 'published').length}
                    footnote="visible to users"
                />
                <KpiCell
                    icon={Edit3}
                    label="Drafts"
                    value={faqs.filter(f => f.status === 'draft').length}
                    footnote="unpublished"
                />
            </KpiGrid>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 items-start">
                {/* Left Sidebar: Categories */}
                <div className="lg:col-span-1">
                    <DashCard title="FAQ Categories" contentClassName="p-2">
                        <div className="space-y-1">
                            <button
                                type="button"
                                onClick={() => setActiveCategory('All')}
                                className={cn(
                                    "w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors",
                                    activeCategory === 'All'
                                        ? "bg-slate-900 text-white"
                                        : "text-slate-600 hover:bg-slate-50"
                                )}
                            >
                                <span className="flex items-center gap-2">
                                    <Layers className="h-3.5 w-3.5 opacity-70" />
                                    All Topics
                                </span>
                                <span className={cn("text-[11px] tabular-nums", activeCategory === 'All' ? "text-slate-300" : "text-slate-400")}>
                                    {faqs.length}
                                </span>
                            </button>
                            {categoriesWithCounts.map((cat) => (
                                <button
                                    key={cat.id}
                                    type="button"
                                    onClick={() => setActiveCategory(cat.name)}
                                    className={cn(
                                        "w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors",
                                        activeCategory === cat.name
                                            ? "bg-slate-900 text-white"
                                            : "text-slate-600 hover:bg-slate-50"
                                    )}
                                >
                                    <span className="flex items-center gap-2">
                                        <span className={cn("h-1.5 w-1.5 rounded-full", activeCategory === cat.name ? "bg-white" : "bg-slate-400")} />
                                        {cat.name}
                                    </span>
                                    <span className={cn("text-[11px] tabular-nums", activeCategory === cat.name ? "text-slate-300" : "text-slate-400")}>
                                        {cat.count}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </DashCard>
                </div>

                {/* Main Content: FAQ List */}
                <div className="lg:col-span-3">
                    <DashCard
                        title="Questions & Answers"
                        subtitle={`${total} ${total === 1 ? 'item' : 'items'} total`}
                        contentClassName="p-0"
                    >
                        {/* Compact Filter & Search Bar */}
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 border-b border-slate-100 px-3 py-2">
                            <div className="relative flex-1">
                                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                                <input
                                    type="text"
                                    placeholder="Search questions or answers..."
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs font-medium text-slate-700 placeholder:text-slate-400 outline-none hover:border-slate-300 focus:border-primary focus:ring-2 focus:ring-primary/15"
                                />
                            </div>
                            <select
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value)}
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 outline-none cursor-pointer hover:border-slate-300 focus:ring-2 focus:ring-primary/20"
                            >
                                <option>Most Viewed</option>
                                <option>Newest First</option>
                                <option>Alphabetical</option>
                            </select>
                        </div>

                        {/* FAQ Items */}
                        {isLoading ? (
                            <div className="px-4 py-14 flex flex-col items-center gap-2">
                                <Loader2 className="h-5 w-5 text-primary animate-spin" />
                                <p className="text-xs font-medium text-slate-500">Loading FAQs...</p>
                            </div>
                        ) : filteredAndSortedFaqs.length === 0 ? (
                            <div className="px-4 py-14 text-center text-xs font-medium text-slate-400">
                                No FAQs found.
                            </div>
                        ) : (
                            <div className="divide-y divide-slate-100">
                                {filteredAndSortedFaqs.map((faq) => {
                                    const faqId = faq._id || faq.id;
                                    const isExpanded = expandedId === faqId;
                                    return (
                                        <div key={faqId} className="px-3 py-2.5 hover:bg-slate-50/60 transition-colors">
                                            <div className="flex items-start justify-between gap-3">
                                                <button
                                                    type="button"
                                                    onClick={() => setExpandedId(isExpanded ? null : faqId)}
                                                    className="flex-1 text-left min-w-0 group"
                                                >
                                                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                                        <span className="inline-block rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                                            {faq.category}
                                                        </span>
                                                        <span
                                                            className={cn(
                                                                "inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                                                                faq.status === 'published'
                                                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                                    : "border-slate-200 bg-slate-100 text-slate-600"
                                                            )}
                                                        >
                                                            {faq.status}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 ml-1 tabular-nums">
                                                            <Eye className="h-3 w-3" />
                                                            {(faq.views || 0).toLocaleString()}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center justify-between gap-2">
                                                        <h3 className="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-primary transition-colors">
                                                            {faq.question}
                                                        </h3>
                                                        {isExpanded ? (
                                                            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                                                        ) : (
                                                            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                                                        )}
                                                    </div>
                                                </button>

                                                <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleStatus(faq)}
                                                        title={faq.status === 'published' ? 'Set as Draft' : 'Publish Now'}
                                                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-primary transition-colors"
                                                    >
                                                        {faq.status === 'published' ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleEditClick(faq)}
                                                        title="Edit FAQ"
                                                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-primary/40 hover:text-primary transition-colors"
                                                    >
                                                        <Edit3 className="h-3.5 w-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteFaq(faq._id)}
                                                        title="Delete FAQ"
                                                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                </div>
                                            </div>

                                            {isExpanded && (
                                                <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                                                    <p className="text-xs text-slate-700 leading-relaxed">{faq.answer}</p>
                                                    {faq.lastUpdated && (
                                                        <p className="mt-1.5 text-[10px] font-medium text-slate-400">
                                                            Updated: {faq.lastUpdated}
                                                        </p>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        <div className="px-3 py-2 border-t border-slate-100">
                            <Pagination
                                page={page}
                                totalPages={Math.ceil(total / pageSize) || 1}
                                total={total}
                                pageSize={pageSize}
                                onPageChange={(p) => fetchFaqs(p)}
                                onPageSizeChange={(newSize) => {
                                    setPageSize(newSize);
                                    setPage(1);
                                }}
                                loading={isLoading}
                            />
                        </div>
                    </DashCard>
                </div>
            </div>

            {/* Modals */}
            <Modal
                isOpen={isAddModalOpen}
                onClose={() => {
                    setIsAddModalOpen(false);
                    setEditingFaqId(null);
                    setNewFaq({ question: '', answer: '', category: 'Customer', status: 'published' });
                }}
                title={editingFaqId ? "Edit Question" : "Create New FAQ"}
                size="lg"
            >
                <form onSubmit={handleSaveFaq} className="space-y-4 text-left">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1.5">Category</label>
                            <select
                                value={newFaq.category}
                                onChange={(e) => setNewFaq({ ...newFaq, category: e.target.value })}
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 cursor-pointer"
                            >
                                {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1.5">Visibility State</label>
                            <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                                <button
                                    type="button"
                                    onClick={() => setNewFaq({ ...newFaq, status: 'published' })}
                                    className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors", newFaq.status === 'published' ? "bg-white text-slate-900 shadow-xs" : "text-slate-500")}
                                >Published</button>
                                <button
                                    type="button"
                                    onClick={() => setNewFaq({ ...newFaq, status: 'draft' })}
                                    className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors", newFaq.status === 'draft' ? "bg-white text-slate-900 shadow-xs" : "text-slate-500")}
                                >Draft</button>
                            </div>
                        </div>
                    </div>
                    <div>
                        <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1.5">Question</label>
                        <input
                            type="text"
                            required
                            value={newFaq.question}
                            onChange={(e) => setNewFaq({ ...newFaq, question: e.target.value })}
                            placeholder="Enter the question..."
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                        />
                    </div>
                    <div>
                        <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1.5">Answer</label>
                        <textarea
                            rows={4}
                            required
                            value={newFaq.answer}
                            onChange={(e) => setNewFaq({ ...newFaq, answer: e.target.value })}
                            placeholder="Type the answer here..."
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 resize-none"
                        />
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                        <button type="button" onClick={() => setIsAddModalOpen(false)} className="px-4 py-2 border border-slate-200 bg-white text-slate-700 rounded-lg font-semibold text-xs hover:bg-slate-50 transition-colors">Cancel</button>
                        <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-semibold text-xs hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5">
                            <Save className="h-3.5 w-3.5" /> Save FAQ
                        </button>
                    </div>
                </form>
            </Modal>

            <Modal
                isOpen={isCategoryModalOpen}
                onClose={() => setIsCategoryModalOpen(false)}
                title="Manage Categories"
            >
                <div className="space-y-4 text-left">
                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                        {categories.map((cat) => (
                            <div key={cat.id} className="flex items-center justify-between px-3 py-2">
                                <div className="flex items-center gap-2.5">
                                    <span className="h-2 w-2 rounded-full bg-slate-400" />
                                    <span className="text-xs font-semibold text-slate-800">{cat.name}</span>
                                </div>
                                <button type="button" onClick={() => handleDeleteCategory(cat.name)} className="flex h-7 w-7 items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"><Trash2 className="h-3.5 w-3.5" /></button>
                            </div>
                        ))}
                    </div>
                    <div className="relative">
                        <Plus className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                        <input
                            type="text"
                            value={newCategoryName}
                            onChange={(e) => setNewCategoryName(e.target.value)}
                            onKeyPress={(e) => e.key === 'Enter' && handleAddCategory()}
                            placeholder="New category label..."
                            className="w-full pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                        />
                    </div>
                    <button type="button" onClick={handleAddCategory} className="w-full py-2 bg-slate-900 text-white rounded-lg font-semibold text-xs hover:bg-slate-800 transition-colors">Add Category</button>
                </div>
            </Modal>
        </div>
    );
};

export default FAQManagement;
