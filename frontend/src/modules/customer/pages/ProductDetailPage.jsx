import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link, useLocation } from 'react-router-dom';
import { Heart, Plus, Minus, Star, ShieldCheck, Clock, ArrowLeft, MessageSquare, Share2, Sparkles } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import { useToast } from '@shared/components/ui/Toast';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { customerApi } from '../services/customerApi';
import { useLocation as useAppLocation } from '../context/LocationContext';
import { applyCloudinaryTransform } from '@/core/utils/imageUtils';
import { useSettings } from '@core/context/SettingsContext';
import Lottie from 'lottie-react';
import { motion, animate, useMotionValue } from 'framer-motion';
import { buildProductPath, extractObjectIdFromSlugAndId } from '@core/seo/url';
import { useSeoMeta } from '@core/seo/useSeoMeta';
import SimilarProductsSection from '../components/product/SimilarProductsSection';
import OtherSellersSection from '../components/product/OtherSellersSection';
import { buildProductDetailRows, isProductNonRefundable } from '../utils/productInfo';
import LocalizedNamesTable from '../components/shared/LocalizedNamesTable';

const distanceKm = (lat1, lon1, lat2, lon2) => {
    const p = Math.PI / 180;
    const a = 0.5 - Math.cos((lat2 - lat1) * p) / 2 +
        Math.cos(lat1 * p) * Math.cos(lat2 * p) * (1 - Math.cos((lon2 - lon1) * p)) / 2;
    return 12742 * Math.asin(Math.sqrt(a));
};

// Effective customer price of a variant: sale price only when it is a real discount.
const variantPrice = (v) => {
    const mrp = Number(v?.customerPrice ?? v?.price) || 0;
    const sale = Number(v?.customerSalePrice ?? v?.salePrice) || 0;
    return sale > 0 && sale < mrp ? sale : mrp;
};

const ProductDetailPage = () => {
    const { slugAndId } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const { cart, addToCart, updateQuantity } = useCart();
    const { toggleWishlist: toggleWishlistGlobal, isInWishlist } = useWishlist();
    const { showToast } = useToast();
    const { currentLocation } = useAppLocation();
    const { settings } = useSettings();

    const [product, setProduct] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState(null);
    const [activeImage, setActiveImage] = useState('');
    const [reviews, setReviews] = useState([]);
    const [reviewLoading, setReviewLoading] = useState(false);
    const [isSubmittingReview, setIsSubmittingReview] = useState(false);
    const [newReview, setNewReview] = useState({ rating: 5, comment: '' });
    const [noServiceData, setNoServiceData] = useState(null);
    const productId = extractObjectIdFromSlugAndId(slugAndId);
    const canonicalPath = product ? buildProductPath(product) : `/product/${slugAndId || ""}`;
    const canonicalUrl = `${window.location.origin}${canonicalPath}`;

    const appName = settings?.appName || 'Zinto';
    const productPrice = Number(product?.customerSalePrice ?? product?.customerPrice ?? product?.salePrice ?? product?.price ?? 0);
    const productImage = activeImage || product?.mainImage || "";
    useSeoMeta({
        title: product?.name ? `${product.name} | ${appName}` : `Product | ${appName}`,
        description: product?.description || `Browse product details, pricing, and delivery information on ${appName}.`,
        keywords: [product?.name, product?.brand, appName, "quick commerce"].filter(Boolean),
        canonicalUrl,
        ogImage: productImage,
        ogType: "product",
        jsonLdId: "product-page",
        jsonLd: product ? {
            "@context": "https://schema.org",
            "@type": "Product",
            name: product.name,
            ...(product.description ? { description: product.description } : {}),
            ...(productImage ? { image: [productImage] } : {}),
            ...(product.brand ? { brand: { "@type": "Brand", name: product.brand } } : {}),
            ...(product.sku ? { sku: product.sku } : {}),
            ...(productPrice > 0 ? {
                offers: {
                    "@type": "Offer",
                    priceCurrency: "INR",
                    price: productPrice,
                    availability: Number(product.stock || 0) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
                    url: canonicalUrl,
                },
            } : {}),
            ...(Number(product.reviewCount || 0) > 0 ? {
                aggregateRating: {
                    "@type": "AggregateRating",
                    ratingValue: Number(product.avgRating || 0),
                    reviewCount: Number(product.reviewCount || 0),
                },
            } : {}),
        } : null,
    });

    const [selectedVariant, setSelectedVariant] = useState(null);
    // Default to the first in-stock variant (same rule the old detail sheet used).
    useEffect(() => {
        const all = Array.isArray(product?.variants) ? product.variants : [];
        const pool = all.filter((v) => Number(v?.stock) > 0);
        setSelectedVariant((pool.length ? pool : all)[0] || null);
    }, [product?.id]);

    const [sellerProfile, setSellerProfile] = useState(null);
    useEffect(() => {
        const sid = product?.sellerId?._id || product?.sellerId;
        if (!sid) return;
        let cancelled = false;
        customerApi.getSellerPublicProfile(sid)
            .then((res) => {
                if (!cancelled && res.data?.success) setSellerProfile(res.data.result || res.data.seller || res.data);
            })
            .catch((err) => console.error("Fetch seller error:", err));
        return () => { cancelled = true; };
    }, [product?.sellerId]);

    const galleryRef = useRef(null);
    const trackX = useMotionValue(0);
    const activeIndex = Math.max(0, (product?.images || []).indexOf(activeImage));
    const snapGalleryTo = (i) => {
        const w = galleryRef.current?.offsetWidth || 0;
        animate(trackX, -i * w, { type: "spring", stiffness: 260, damping: 32, mass: 0.9 });
    };
    // Also follows thumbnail clicks and the initial image.
    useEffect(() => { snapGalleryTo(activeIndex); }, [activeIndex, product?.id]);

    // Dynamically load no-service Lottie on mount
    useEffect(() => {
        import('@/assets/lottie/animation.json')
            .then((m) => setNoServiceData(m.default))
            .catch(() => {});
    }, []);

    const fetchData = async (showLoader = true) => {
        if (showLoader) setIsLoading(true);
        setError(null);
        try {
            const hasValidLocation =
                Number.isFinite(currentLocation?.latitude) &&
                Number.isFinite(currentLocation?.longitude);

            const params = hasValidLocation ? {
                lat: currentLocation.latitude,
                lng: currentLocation.longitude
            } : {};

            const res = await customerApi.getProductById(productId, params);
            if (res.data.success) {
                const p = res.data.result;
                let resolvedAddons = Array.isArray(p.addons) ? p.addons : [];
                if (resolvedAddons.length > 0 && typeof resolvedAddons[0] === 'string') {
                    try {
                        const addonRes = await customerApi.getProducts({ productIds: resolvedAddons.join(','), ...params });
                        if (addonRes.data?.success) {
                            resolvedAddons = addonRes.data.result?.items || [];
                        }
                    } catch (e) {
                        console.error("Failed to hydrate addons in detail page:", e);
                    }
                }
                const formatted = {
                    ...p,
                    id: p._id,
                    addons: resolvedAddons,
                    images: [p.mainImage, ...(p.galleryImages || [])].filter(Boolean)
                };
                setProduct(formatted);
                setActiveImage(formatted.images[0] || 'https://images.unsplash.com/photo-1542838132-92c53300491e?q=80&w=600&auto=format&fit=crop');
                fetchReviews();
                const canonicalPath = buildProductPath(formatted);
                if (location.pathname !== canonicalPath) {
                    navigate(canonicalPath, { replace: true });
                }
            }
        } catch (err) {
            console.error("Fetch product error:", err);
            setError(err.response?.data?.message || "Failed to load product");
        } finally {
            setIsLoading(false);
        }
    };

    const fetchReviews = async () => {
        try {
            setReviewLoading(true);
            const res = await customerApi.getProductReviews(productId);
            if (res.data.success) {
                setReviews(res.data.results || []);
            }
        } catch (error) {
            console.error("Fetch reviews error:", error);
        } finally {
            setReviewLoading(false);
        }
    };

    useEffect(() => {
        if (productId) {
            fetchData();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [productId]);

    useEffect(() => {
        if (productId && product) {
            fetchData(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentLocation?.latitude, currentLocation?.longitude]);

    const handleReviewSubmit = async (e) => {
        e.preventDefault();
        if (!newReview.comment.trim()) return;

        try {
            setIsSubmittingReview(true);
            const res = await customerApi.submitReview({
                productId,
                rating: newReview.rating,
                comment: newReview.comment
            });
            if (res.data.success) {
                showToast("Review submitted for moderation", "success");
                setNewReview({ rating: 5, comment: '' });
            }
        } catch (error) {
            showToast(error.response?.data?.message || "Failed to submit review", "error");
        } finally {
            setIsSubmittingReview(false);
        }
    };

    const handleAddToCart = async (addon) => {
        const addonId = addon._id || addon.id;
        const addonPrice = addon.effectivePrice ?? addon.customerSalePrice ?? addon.salePrice ?? addon.price;
        const res = await addToCart({
            ...addon,
            id: addonId,
            price: Number(addonPrice),
        });
        if (res?.ok !== false) {
            showToast(`${addon.name} added to cart`, 'success');
        }
    };

    const handleToggleWishlist = () => {
        if (!product) return;
        toggleWishlistGlobal(product);
        const isWishlisted = isInWishlist(product.id);
        showToast(
            isWishlisted ? `${product.name} removed from wishlist` : `${product.name} added to wishlist`,
            isWishlisted ? 'info' : 'success'
        );
    };

    const handleShare = async (e) => {
        if (e) e.stopPropagation();
        if (!product) return;

        const shareUrl = `${window.location.origin}${buildProductPath(product)}`;
        const shareTitle = product.name;
        const shareText = `Check out ${product.name} on ${appName}!`;

        if (navigator.share) {
            try {
                await navigator.share({
                    title: shareTitle,
                    text: shareText,
                    url: shareUrl,
                });
            } catch (error) {
                if (error.name !== "AbortError") {
                    console.error("Error sharing product:", error);
                    fallbackShare(shareUrl);
                }
            }
        } else {
            fallbackShare(shareUrl);
        }
    };

    const fallbackShare = (url) => {
        navigator.clipboard.writeText(url)
            .then(() => {
                showToast("Product link copied to clipboard!", "success");
            })
            .catch((err) => {
                console.error("Failed to copy link:", err);
                showToast("Could not copy link. Please copy it manually.", "error");
            });
    };

    if (isLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-white">
                <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }

    if (error || !product) {
        return (
            <div className="min-h-screen bg-white py-20 px-8 flex flex-col items-center justify-center text-center">
                <div className="w-64 h-64 mb-6">
                    {noServiceData ? (
                        <Lottie animationData={noServiceData} loop={true} />
                    ) : (
                        <div className="w-64 h-64" />
                    )}
                </div>
                <h3 className="text-3xl font-[1000] text-slate-800 tracking-tighter mb-4 uppercase">
                    Item <span className="text-primary">Unavailable</span>
                </h3>
                <p className="text-slate-500 font-bold text-sm max-w-[280px] mb-8 leading-relaxed">
                    {error === "Product not available in your area" 
                        ? "This item is not available at your current location yet." 
                        : "We couldn't load this product details. Try again later!"}
                </p>
                <div className="flex flex-col gap-3 w-full max-w-xs">
                    <button 
                        onClick={() => navigate('/')}
                        className="px-10 py-4 bg-slate-900 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-slate-800 active:scale-95 transition-all shadow-xl shadow-black/10"
                    >
                        Go to Home
                    </button>
                    <button 
                        onClick={() => navigate(-1)}
                        className="px-10 py-4 bg-white text-slate-900 border border-slate-200 rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-slate-50 active:scale-95 transition-all"
                    >
                        Go Back
                    </button>
                </div>
            </div>
        );
    }

    const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
    const variantKey = String(selectedVariant?.sku || selectedVariant?.name || "").trim();
    const cartItem = cart.find(item =>
        (item.id || item._id) === product.id && String(item.variantSku || "").trim() === variantKey);
    const quantity = cartItem ? cartItem.quantity : 0;
    const isWishlisted = isInWishlist(product.id);
    const isOutOfStock = hasVariants
        ? !(Number(selectedVariant?.stock) > 0)
        : !(Number(product.stock) > 0);
    const isVariantSelected = (v) =>
        Boolean(selectedVariant) && (selectedVariant.sku ? selectedVariant.sku === v.sku : selectedVariant.name === v.name);

    return (
        <div className="relative z-10 pt-2 pb-8 w-full max-w-[1920px] mx-auto px-4 md:px-[50px] animate-in fade-in duration-700">
            <Link to={-1} className="inline-flex items-center gap-2 text-slate-500 hover:text-primary font-bold mb-2 transition-colors group">
                <ArrowLeft size={20} className="group-hover:-translate-x-1 transition-transform" /> Back
            </Link>

            <div className="flex flex-col lg:flex-row gap-10 xl:gap-16">
                <div className="lg:w-[45%] xl:w-[40%] space-y-4">
                    <div className="relative p-2 md:p-4 rounded-[2rem] overflow-hidden bg-white border border-slate-100 shadow-sm transition-all hover:shadow-xl group">
                        <div ref={galleryRef} className="isolate overflow-hidden rounded-2xl">
                            <motion.div
                                className="flex items-center"
                                style={{ x: trackX, touchAction: "pan-y" }}
                                drag={product.images.length > 1 ? "x" : false}
                                dragMomentum={false}
                                dragElastic={0.2}
                                onDragEnd={(_, info) => {
                                    // Swipe (distance or flick) moves one slide; the track then springs to the chosen slide.
                                    const last = product.images.length - 1;
                                    let next = activeIndex;
                                    if ((info.offset.x < -50 || info.velocity.x < -500) && activeIndex < last) next++;
                                    else if ((info.offset.x > 50 || info.velocity.x > 500) && activeIndex > 0) next--;
                                    snapGalleryTo(next);
                                    setActiveImage(product.images[next]);
                                }}
                            >
                                {product.images.map((img, i) => (
                                    <img
                                        key={i}
                                        src={applyCloudinaryTransform(img, "f_auto,q_auto,w_800")}
                                        alt={`${product.name} ${i + 1}`}
                                        draggable={false}
                                        className="w-full shrink-0 h-auto max-h-[80vh] object-contain rounded-2xl select-none cursor-grab active:cursor-grabbing"
                                    />
                                ))}
                            </motion.div>
                        </div>
                        {product.images.length > 1 && (
                            <div className="absolute bottom-4 left-0 right-0 flex justify-center gap-1.5 pointer-events-none">
                                {product.images.map((img, i) => (
                                    <span key={i} className={cn("h-1.5 rounded-full transition-all", img === activeImage ? "w-4 bg-primary" : "w-1.5 bg-slate-300")} />
                                ))}
                            </div>
                        )}
                        <div className="absolute top-5 right-5 flex flex-col gap-2.5">
                            <button
                                onClick={handleToggleWishlist}
                                className={cn(
                                    "p-3.5 rounded-full shadow-2xl transition-all duration-300 hover:scale-110",
                                    isWishlisted ? "bg-red-50 text-red-500" : "bg-white text-slate-400"
                                )}
                            >
                                <Heart size={20} className={cn(isWishlisted && "fill-current")} />
                            </button>
                            <button
                                onClick={handleShare}
                                className="p-3.5 bg-white text-slate-500 rounded-full shadow-2xl transition-all duration-300 hover:scale-110 hover:text-primary"
                            >
                                <Share2 size={20} />
                            </button>
                        </div>
                    </div>

                    <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide">
                        {product.images.map((img, idx) => (
                            <button
                                key={idx}
                                onClick={() => setActiveImage(img)}
                                className={cn(
                                    "relative h-20 w-20 md:h-24 md:w-24 rounded-2xl overflow-hidden flex-shrink-0 transition-all border-2",
                                    activeImage === img ? "border-primary shadow-lg scale-95" : "border-transparent opacity-70 hover:opacity-100"
                                )}
                            >
                                <img src={applyCloudinaryTransform(img, "f_auto,q_auto,w_150")} alt={`Angle ${idx}`} loading="lazy" className="w-full h-full object-cover rounded-xl" />
                            </button>
                        ))}
                    </div>
                </div>

                <div className="lg:w-[55%] xl:w-[60%] space-y-6 md:space-y-8">
                    <div>
                        <div className="flex items-center gap-3 mb-4 flex-wrap">
                            <span className="bg-primary/10 text-primary px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border border-primary/20">
                                {product.categoryId?.name || 'Essential'}
                            </span>
                            {product.brand && (
                                <span className="bg-slate-100 text-slate-700 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border border-slate-200">
                                    Brand: {product.brand}
                                </span>
                            )}
                            {isProductNonRefundable(product) && (
                                <span className="bg-amber-50 text-amber-800 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border border-amber-200">
                                    Non-Refundable
                                </span>
                            )}
                            <div className="flex items-center gap-1 text-orange-500 font-bold bg-orange-50 px-3 py-0.5 rounded-full text-xs">
                                <Star size={12} fill="currentColor" /> 4.8 ({reviews.length})
                            </div>
                        </div>

                        <h1 className="text-3xl md:text-4xl font-black text-slate-800 leading-tight mb-3">
                            {product.name}
                        </h1>
                        <div className="inline-flex items-center gap-1.5 bg-[#ecfeff] text-primary px-3 py-1.5 rounded-lg text-[10px] uppercase tracking-wider mb-4">
                            <Clock size={12} /> {product.deliveryTime || '8-15 MINS'}
                        </div>

                        {(() => {
                            // Commission-inclusive customer-facing price/original —
                            // falls back to raw price/salePrice only if
                            // customerPrice hasn't been backfilled yet.
                            const src = selectedVariant || product;
                            const mrp = Number(src.customerPrice ?? src.price) || 0;
                            const sale = Number(src.customerSalePrice ?? src.salePrice) || 0;
                            const displayPrice = sale > 0 && sale < mrp ? sale : (mrp || Number(product.price) || 0);
                            const displayOriginal = mrp || displayPrice;
                            const hasDiscount = displayPrice && displayOriginal && displayPrice < displayOriginal;
                            return (
                                <div className="flex items-baseline gap-4 mb-5">
                                    <span className="text-4xl font-black text-primary">₹{displayPrice}</span>
                                    {hasDiscount && (
                                        <span className="text-lg text-slate-400 line-through font-bold">₹{displayOriginal}</span>
                                    )}
                                    {hasDiscount && (
                                        <span className="text-xs bg-red-50 text-red-500 px-2 py-1 rounded-lg font-black uppercase">
                                            {Math.round(((displayOriginal - displayPrice) / displayOriginal) * 100)}% OFF
                                        </span>
                                    )}
                                </div>
                            );
                        })()}

                        {hasVariants && (
                            <div className="mb-5">
                                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Select Variant</h4>
                                <div className="flex flex-wrap gap-2">
                                    {product.variants.map((v, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => setSelectedVariant(v)}
                                            className={cn(
                                                "px-5 py-2.5 font-bold rounded-xl text-sm transition-all border-2 active:scale-95",
                                                isVariantSelected(v)
                                                    ? "bg-[#ecfeff] border-primary text-primary shadow-sm"
                                                    : "bg-slate-50 border-slate-100 text-slate-500",
                                                !(Number(v.stock) > 0) && "opacity-50"
                                            )}
                                        >
                                            {v.name}
                                            <span className="block text-xs mt-0.5">₹{variantPrice(v)}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        <p className="text-slate-500 text-sm leading-relaxed mb-6 max-w-2xl">
                            {product.description || "Fresh and premium quality product sourced directly from local vendors."}
                        </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-center gap-6 p-6 bg-slate-50 rounded-[2.5rem] border border-slate-100">
                        {quantity > 0 ? (
                            <div className="flex items-center bg-primary text-primary-foreground rounded-2xl h-16 w-full sm:w-auto px-2 shadow-xl shadow-brand-100">
                                <button
                                    onClick={() => updateQuantity(product.id, -1, variantKey)}
                                    className="w-12 h-12 flex items-center justify-center hover:bg-white/20 rounded-xl transition-all"
                                >
                                    <Minus size={24} strokeWidth={3} />
                                </button>
                                <span className="w-16 text-center font-black text-xl">{quantity}</span>
                                <button
                                    onClick={() => updateQuantity(product.id, 1, variantKey)}
                                    className="w-12 h-12 flex items-center justify-center hover:bg-white/20 rounded-xl transition-all"
                                >
                                    <Plus size={24} strokeWidth={3} />
                                </button>
                            </div>
                        ) : (
                            <Button
                                onClick={async () => {
                                    if (product.isCurrentlyAvailable === false || product.status === "inactive" || product.isHidden) {
                                        showToast("This product is currently unavailable", "error");
                                        return;
                                    }
                                    if (isOutOfStock) return;
                                    const res = await addToCart({ ...product, variantSku: variantKey });
                                    if (res?.ok !== false) {
                                        showToast(`${product.name} added to cart`, 'success');
                                    }
                                }}
                                disabled={isOutOfStock}
                                className="h-16 w-full sm:w-64 bg-primary hover:bg-[var(--brand-400)] text-white text-lg font-black rounded-2xl shadow-xl transition-all hover:-translate-y-1 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                            >
                                <Plus className="mr-2" size={24} strokeWidth={3} /> {isOutOfStock ? "OUT OF STOCK" : "ADD TO CART"}
                            </Button>
                        )}

                        <div className="flex flex-col gap-1 text-center sm:text-left">
                            <span className="text-xs font-black text-primary uppercase tracking-widest flex items-center justify-center sm:justify-start gap-1">
                                <ShieldCheck size={14} /> Quality Guaranteed
                            </span>
                        </div>
                    </div>

                    <div className="grid grid-cols-3 gap-4">
                        <div className="bg-white p-4 rounded-2xl border border-slate-100 text-center shadow-sm">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Weight</p>
                            <p className="text-sm font-black text-slate-800">{product.weight || '1 unit'}</p>
                        </div>
                        <div className="bg-white p-4 rounded-2xl border border-slate-100 text-center shadow-sm">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Stock</p>
                            <p className="text-sm font-black text-slate-800">{isOutOfStock ? 'Out of Stock' : 'In Stock'}</p>
                        </div>
                        <div className="bg-white p-4 rounded-2xl border border-slate-100 text-center shadow-sm">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Brand</p>
                            <p className="text-sm font-black text-slate-800">{product.brand || 'Premium'}</p>
                        </div>
                    </div>

                    <div className="rounded-[2rem] border border-slate-100 bg-white p-6">
                        <h3 className="text-sm font-black text-slate-800 uppercase tracking-widest mb-4">Product Information</h3>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {buildProductDetailRows(product, sellerProfile, settings?.supportEmail || 'support@example.com').map((d) => (
                                <div key={d.label} className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                                    <span className="text-[10px] text-slate-400 block mb-0.5 font-bold uppercase tracking-wider">{d.label}</span>
                                    <span className="font-black text-slate-800 text-xs">{d.value}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {sellerProfile && (() => {
                        const c = sellerProfile.location?.coordinates;
                        const km = c && currentLocation?.latitude
                            ? distanceKm(currentLocation.latitude, currentLocation.longitude, c[1], c[0])
                            : null;
                        return (
                            <div className="rounded-[2rem] border border-slate-100 bg-white p-6">
                                <h3 className="text-sm font-black text-slate-800 uppercase tracking-widest mb-4">Seller Information</h3>
                                <span className="font-bold text-slate-800 block mb-1">{sellerProfile.shopName || sellerProfile.name}</span>
                                {sellerProfile.description && <p className="text-sm text-slate-500">{sellerProfile.description}</p>}
                                {sellerProfile.locality && (
                                    <p className="mt-2 text-xs text-slate-400">
                                        📍 {sellerProfile.locality}{sellerProfile.city ? `, ${sellerProfile.city}` : ''}
                                        {km != null && ` · ${km.toFixed(1)} km away`}
                                    </p>
                                )}
                            </div>
                        );
                    })()}

                    <LocalizedNamesTable names={product.localizedNames} />
                </div>
            </div>

            {/* Frequently Paired Add-ons Section */}
            {product?.addons && Array.isArray(product.addons) && product.addons.length > 0 && (
                <div className="mt-12 bg-amber-50/60 border border-amber-200/70 rounded-[2.5rem] p-6 md:p-8 shadow-sm">
                    <div className="flex items-center gap-3 mb-6">
                        <Sparkles className="h-6 w-6 text-amber-600" />
                        <div>
                            <h3 className="text-xl md:text-2xl font-black text-slate-900">Frequently Paired Add-ons</h3>
                            <p className="text-xs text-amber-800/80 font-medium">Recommended by seller to pair with {product.name}</p>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                        {product.addons.map((addon) => {
                            const addonPrice = addon.effectivePrice ?? addon.customerSalePrice ?? addon.salePrice ?? addon.price;
                            const isAdded = cart.some((c) => String(c.id || c._id) === String(addon._id || addon.id));
                            return (
                                <div key={addon._id || addon.id} className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 flex flex-col justify-between group hover:shadow-md transition-shadow">
                                    <div>
                                        {addon.mainImage && (
                                            <div className="w-full h-28 overflow-hidden rounded-xl mb-3 bg-slate-50 flex items-center justify-center">
                                                <img src={applyCloudinaryTransform(addon.mainImage, "f_auto,q_auto,w_300")} alt={addon.name} className="w-full h-full object-contain group-hover:scale-105 transition-transform" />
                                            </div>
                                        )}
                                        <p className="text-xs font-black text-slate-800 line-clamp-2">{addon.name}</p>
                                        <p className="text-xs font-bold text-amber-600 mt-1">₹{addonPrice}</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleAddToCart(addon)}
                                        className={cn(
                                            "mt-3 w-full py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all active:scale-95",
                                            isAdded
                                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                                                : "bg-slate-900 text-white hover:bg-slate-800"
                                        )}
                                    >
                                        {isAdded ? "Added in cart" : "+ Add"}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            <div className="mt-20 border-t border-slate-100 pt-16">
                <div className="flex flex-col lg:flex-row gap-12">
                    <div className="lg:w-[40%]">
                        <div className="bg-white p-8 rounded-[2.5rem] border border-slate-100 shadow-sm sticky top-24">
                            <h3 className="text-2xl font-black text-slate-800 mb-2">Write a Review</h3>
                            <p className="text-slate-500 font-medium mb-6 text-sm">Share your experience with this product</p>

                            <form onSubmit={handleReviewSubmit} className="space-y-6">
                                <div className="space-y-3">
                                    <label className="text-xs font-black text-slate-400 uppercase tracking-widest">Your Rating</label>
                                    <div className="flex gap-2">
                                        {[1, 2, 3, 4, 5].map((star) => (
                                            <button
                                                key={star}
                                                type="button"
                                                onClick={() => setNewReview({ ...newReview, rating: star })}
                                                className={cn(
                                                    "h-12 w-12 rounded-xl flex items-center justify-center transition-all",
                                                    newReview.rating >= star ? "bg-orange-50 text-orange-500" : "bg-slate-50 text-slate-300"
                                                )}
                                            >
                                                <Star className={cn("h-6 w-6", newReview.rating >= star && "fill-current")} />
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="space-y-3">
                                    <label className="text-xs font-black text-slate-400 uppercase tracking-widest">Comment</label>
                                    <textarea
                                        value={newReview.comment}
                                        onChange={(e) => setNewReview({ ...newReview, comment: e.target.value })}
                                        placeholder="What did you like or dislike?"
                                        className="w-full bg-slate-50 border-none rounded-2xl p-4 text-sm font-bold min-h-[120px] outline-none ring-1 ring-transparent focus:ring-primary/20 transition-all"
                                    />
                                </div>

                                <Button
                                    type="submit"
                                    disabled={isSubmittingReview}
                                    className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white font-black rounded-2xl shadow-xl transition-all active:scale-95"
                                >
                                    {isSubmittingReview ? "SUBMITTING..." : "SUBMIT REVIEW"}
                                </Button>
                            </form>
                        </div>
                    </div>

                    <div className="lg:w-[60%] space-y-8">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-3xl font-black text-slate-800">Customer Reviews</h3>
                            <div className="flex items-center gap-2 px-4 py-2 bg-primary/5 rounded-xl border border-primary/10">
                                <MessageSquare size={18} className="text-primary" />
                                <span className="font-black text-primary">{reviews.length} Review{reviews.length === 1 ? "" : "s"}</span>
                            </div>
                        </div>

                        {reviewLoading ? (
                            <div className="flex justify-center p-20">
                                <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                            </div>
                        ) : reviews.length > 0 ? (
                            <div className="space-y-6">
                                {reviews.map((review) => (
                                    <div key={review._id} className="p-8 rounded-[2rem] bg-white border border-slate-100 shadow-sm">
                                        <div className="flex justify-between items-start mb-4">
                                            <div className="flex items-center gap-4">
                                                <div className="h-12 w-12 rounded-2xl bg-slate-50 flex items-center justify-center font-black text-slate-400 text-xl">
                                                    {review.userId?.name?.[0] || "?"}
                                                </div>
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <h4 className="font-black text-slate-800">{review.userId?.name || "Anonymous"}</h4>
                                                        {review.verifiedPurchase && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 text-[9px] font-black uppercase tracking-wider">
                                                                Verified Purchase
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="flex items-center gap-1">
                                                        {[...Array(5)].map((_, i) => (
                                                            <Star
                                                                key={i}
                                                                size={12}
                                                                className={cn(i < review.rating ? "text-orange-400 fill-orange-400" : "text-slate-200")}
                                                            />
                                                        ))}
                                                    </div>
                                                </div>
                                            </div>
                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{new Date(review.createdAt).toLocaleDateString()}</span>
                                        </div>
                                        <p className="text-slate-600 font-medium leading-relaxed">{review.comment}</p>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="p-20 text-center rounded-[3rem] bg-slate-50 border-2 border-dashed border-slate-200">
                                <p className="text-slate-400 font-black uppercase text-sm">No reviews yet. Be the first!</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <OtherSellersSection
                productId={productId}
                currentPrice={product?.customerSalePrice ?? product?.customerPrice ?? product?.salePrice ?? product?.price}
                lat={currentLocation?.latitude}
                lng={currentLocation?.longitude}
            />

            <SimilarProductsSection
                productId={productId}
                lat={currentLocation?.latitude}
                lng={currentLocation?.longitude}
            />
        </div>
    );
};

export default ProductDetailPage;
