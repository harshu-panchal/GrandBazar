import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Timer, Zap, ChevronRight } from 'lucide-react';
import ProductCard from '../shared/ProductCard';

const FlashDeals = ({ products = [] }) => {
    const navigate = useNavigate();
    if (!Array.isArray(products) || products.length === 0) return null;
    return (
        <section className="py-4 md:py-6 mb-4 md:mb-6 bg-gradient-to-b from-orange-50/50 via-slate-50/40 to-transparent">
            <div className="container mx-auto px-4 md:px-8 lg:px-[50px]">
                <div className="flex items-center justify-between gap-3 mb-3 md:mb-4 px-1">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-8 w-8 md:h-9 md:w-9 shrink-0 bg-orange-500 rounded-xl flex items-center justify-center text-white shadow-sm">
                            <Zap size={16} fill="currentColor" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-base md:text-xl font-black text-[#1A1A1A] tracking-tight uppercase leading-none">
                                Flash <span className="text-orange-500">Deals</span>
                            </h2>
                            <div className="flex items-center gap-1.5 mt-1">
                                <span className="bg-orange-100 text-orange-700 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">
                                    Limited Time
                                </span>
                                <span className="inline-flex items-center gap-1 text-orange-600 font-semibold text-[10px] md:text-xs tabular-nums">
                                    <Timer size={11} />
                                    02:45:10
                                </span>
                            </div>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => navigate('/offers')}
                        className="shrink-0 flex items-center gap-1 bg-white px-2.5 py-1.5 md:px-4 md:py-2 rounded-full text-slate-700 font-bold text-[11px] md:text-sm border border-slate-200 shadow-xs hover:border-slate-300 transition-all whitespace-nowrap active:scale-95"
                    >
                        View all
                        <ChevronRight size={13} strokeWidth={2.5} />
                    </button>
                </div>

                <div className="flex overflow-x-auto gap-3 md:gap-4 pb-2 no-scrollbar -mx-4 px-4 md:mx-0 md:px-0 snap-x snap-mandatory scroll-smooth">
                    {products.map((product) => (
                        <div key={product.id} className="w-[140px] sm:w-[155px] md:w-[175px] lg:w-[190px] shrink-0 snap-start">
                            <ProductCard
                                product={product}
                                badge="HOT DEAL"
                                compact={true}
                                className="bg-white border-slate-100 shadow-[0_6px_18px_-8px_rgba(0,0,0,0.1)]"
                            />
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
};

export default FlashDeals;

