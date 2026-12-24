import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useInViewAnimation } from "@/core/hooks/useInViewAnimation";
import { Sparkles, Heart, Snowflake, ChevronLeft, ChevronRight } from "lucide-react";

// MUI Icons (shared with admin & icon selector)
import HomeIcon from "@mui/icons-material/Home";
import DevicesIcon from "@mui/icons-material/Devices";
import LocalGroceryStoreIcon from "@mui/icons-material/LocalGroceryStore";
import KitchenIcon from "@mui/icons-material/Kitchen";
import ChildCareIcon from "@mui/icons-material/ChildCare";
import PetsIcon from "@mui/icons-material/Pets";
import SportsSoccerIcon from "@mui/icons-material/SportsSoccer";
import CardGiftcardIcon from "@mui/icons-material/CardGiftcard";
import VerifiedIcon from "@mui/icons-material/Verified";

import { motion, useScroll, useTransform } from "framer-motion";
import { isMobileOrWebView } from "@/core/utils/deviceUtils";
import { customerApi } from "../services/customerApi";
import { toast } from "sonner";
import ProductCard from "../components/shared/ProductCard";
import MainLocationHeader from "../components/shared/MainLocationHeader";
import { useProductDetail } from "../context/ProductDetailContext";
import { cn } from "@/lib/utils";
import CardBanner from "@/assets/CardBanner.jpg";
import SectionRenderer from "../components/experience/SectionRenderer";
import ExperienceBannerCarousel from "../components/experience/ExperienceBannerCarousel";
import { useLocation } from "../context/LocationContext";
import { useSettings } from "@core/context/SettingsContext";
import Lottie from "lottie-react";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";
import { useSeoMeta } from "@core/seo/useSeoMeta";

import {
  MARQUEE_MESSAGES,
  ICON_COMPONENTS,
} from "../constants/homeConstants";
import PromoMarquee from "../components/home/PromoMarquee";
import QuickCategorySlider from "../components/home/QuickCategorySlider";
import LowestPriceSection from "../components/home/LowestPriceSection";
import FlashDeals from "../components/home/FlashDeals";
import TrendingProductsSection from "../components/home/TrendingProductsSection";
import NearbyStoresMapTeaser from "../components/home/NearbyStoresMapTeaser";
import OfferSections from "../components/home/OfferSections";
import RecommendedStoresSection from "../components/home/RecommendedStoresSection";
import AdvanceBookingSection from "../components/home/AdvanceBookingSection";
import BecomeSellerButton from "../components/shared/BecomeSellerButton";

const DEFAULT_CATEGORY_THEME = {
  gradient: "linear-gradient(to bottom, var(--primary), var(--brand-400))",
  shadow: "shadow-brand-500/20",
  accent: "text-[#1A1A1A]",
};

const CATEGORY_METADATA = {
  All: {
    icon: HomeIcon,
    theme: DEFAULT_CATEGORY_THEME,
    banner: {
      title: "HOUSEFULL",
      subtitle: "SALE",
      floatingElements: "sparkles",
    },
  },
  Grocery: {
    icon: LocalGroceryStoreIcon,
    theme: {
      gradient: "linear-gradient(to bottom, #FF9F1C, #FFBF69)",
      shadow: "shadow-orange-500/20",
      accent: "text-orange-900",
    },
    banner: {
      title: "SUPERSAVER",
      subtitle: "FRESH & FAST",
      floatingElements: "leaves",
    },
  },
  Wedding: {
    icon: CardGiftcardIcon,
    theme: {
      gradient: "linear-gradient(to bottom, #FF4D6D, #FF8FA3)",
      shadow: "shadow-rose-500/20",
      accent: "text-rose-900",
    },
    banner: { title: "WEDDING", subtitle: "BLISS", floatingElements: "hearts" },
  },
  "Home & Kitchen": {
    icon: KitchenIcon,
    theme: {
      gradient: "linear-gradient(to bottom, #BC6C25, #DDA15E)",
      shadow: "shadow-amber-500/20",
      accent: "text-amber-900",
    },
    banner: { title: "HOME", subtitle: "KITCHEN", floatingElements: "smoke" },
  },
  Electronics: {
    icon: DevicesIcon,
    theme: {
      gradient: "linear-gradient(to bottom, #7209B7, #B5179E)",
      shadow: "shadow-purple-500/20",
      accent: "text-purple-900",
    },
    banner: {
      title: "TECH FEST",
      subtitle: "GADGETS",
      floatingElements: "tech",
    },
  },
  Kids: {
    icon: ChildCareIcon,
    theme: {
      gradient: "linear-gradient(to bottom, #4CC9F0, #A0E7E5)",
      shadow: "shadow-brand-500/20",
      accent: "text-brand-900",
    },
    banner: {
      title: "LITTLE ONE",
      subtitle: "CARE",
      floatingElements: "bubbles",
    },
  },
  "Pet Supplies": {
    icon: PetsIcon,
    theme: {
      gradient: "linear-gradient(to bottom, #FB8500, #FFB703)",
      shadow: "shadow-yellow-500/20",
      accent: "text-yellow-900",
    },
    banner: { title: "PAWSOME", subtitle: "DEALS", floatingElements: "bones" },
  },
  Sports: {
    icon: SportsSoccerIcon,
    theme: {
      gradient: "linear-gradient(to bottom, #4361EE, #4895EF)",
      shadow: "shadow-brand-500/20",
      accent: "text-brand-900",
    },
    banner: { title: "SPORTS", subtitle: "GEAR", floatingElements: "confetti" },
  },
};

const ALL_CATEGORY = {
  id: "all",
  _id: "all",
  name: "All",
  icon: HomeIcon,
  theme: DEFAULT_CATEGORY_THEME,
  headerColor: "#0e7490",
  headerFontColor: "#111111",
  headerIconColor: "#111111",
  banner: {
    title: "HOUSEFULL",
    subtitle: "SALE",
    floatingElements: "sparkles",
    textColor: "text-white",
  },
};

const EMPTY_HERO_CONFIG = {
  banners: { items: [] },
  categoryIds: [],
};

const homePageDataCache = new Map();
const headerSectionsMemoryCache = {};
const heroConfigMemoryCache = {};

const getHomePageDataCacheKey = (location, categoryId) => {
  const lat = Number(location?.latitude);
  const lng = Number(location?.longitude);
  const base = !Number.isFinite(lat) || !Number.isFinite(lng) ? "home:no-location" : `home:${lat.toFixed(5)}:${lng.toFixed(5)}`;
  return categoryId ? `${base}:cat:${categoryId}` : base;
};

const getCachedHomePageData = (location, categoryId) => {
  const cached = homePageDataCache.get(getHomePageDataCacheKey(location, categoryId));
  if (cached && Array.isArray(cached.products) && cached.products.length > 0) {
    return cached;
  }
  return null;
};

const Home = () => {
  const canonicalUrl = `${window.location.origin}/`;
  useSeoMeta({
    title: "Zinto - Fresh Grocery Delivery",
    description:
      "Discover nearby stores, categories, offers, and fast doorstep delivery with Zinto.",
    canonicalUrl,
    keywords: ["quick commerce", "grocery delivery", "nearby stores", "Zinto"],
    jsonLdId: "home-page",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Zinto",
      url: canonicalUrl,
      potentialAction: {
        "@type": "SearchAction",
        target: `${window.location.origin}/search?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
  });
  const { scrollY } = useScroll();
  const { isOpen: isProductDetailOpen } = useProductDetail();
  const { currentLocation, needsLocationSetup, openLocationPicker, hasHydratedLocation } = useLocation();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const quickCatsRef = useRef(null);
  const homeRequestIdRef = useRef(0);
  const cachedHomePageData = getCachedHomePageData(currentLocation);

  const { ref: particleContainerRef, isVisible: particlesVisible } = useInViewAnimation();
  const heroRef = useRef(null);
  const [heroVisible, setHeroVisible] = useState(true);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setHeroVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setHeroVisible(entry.isIntersecting), { rootMargin: "0px" });
    const el = heroRef.current;
    if (el) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const [categories, setCategories] = useState(() => cachedHomePageData?.categories || [ALL_CATEGORY]);
  const [activeCategory, setActiveCategory] = useState(() => cachedHomePageData?.activeCategory || ALL_CATEGORY);
  const [products, setProducts] = useState(() => cachedHomePageData?.products || []);
  const productsRef = useRef(cachedHomePageData?.products || []);
  const [quickCategories, setQuickCategories] = useState(() => cachedHomePageData?.quickCategories || []);
  const [isLoading, setIsLoading] = useState(() => !cachedHomePageData);
  const [experienceSections, setExperienceSections] = useState(() => cachedHomePageData?.experienceSections || []);
  const [headerSections, setHeaderSections] = useState([]);
  const [heroConfig, setHeroConfig] = useState(() => cachedHomePageData?.heroConfig || heroConfigMemoryCache.__home__ || EMPTY_HERO_CONFIG);
  const [mobileBannerIndex, setMobileBannerIndex] = useState(0);
  const [isInstantBannerJump, setIsInstantBannerJump] = useState(false);
  const [categoryMap, setCategoryMap] = useState(() => cachedHomePageData?.categoryMap || {});
  const [subcategoryMap, setSubcategoryMap] = useState(() => cachedHomePageData?.subcategoryMap || {});
  const [pendingReturn, setPendingReturn] = useState(null);
  const [offerSections, setOfferSections] = useState(() => cachedHomePageData?.offerSections || []);
  const [recommendedStores, setRecommendedStores] = useState(() => cachedHomePageData?.recommendedStores || []);
  const [noServiceData, setNoServiceData] = useState(null);
  const [hasFetchError, setHasFetchError] = useState(false);

  useEffect(() => {
    productsRef.current = products || [];
  }, [products]);

  useEffect(() => {
    const color = activeCategory?.headerColor;
    if (typeof color !== 'string' || !color) return;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', color);
  }, [activeCategory?.headerColor]);

  useEffect(() => {
    if (products.length === 0 && !isLoading) {
      import("@/assets/lottie/animation.json").then((m) => setNoServiceData(m.default)).catch(() => {});
    }
  }, [products.length, isLoading]);

  const applyHomePageData = (data, { cacheKey, persist = true } = {}) => {
    if (!data) return;
    setCategoryMap(data.categoryMap || {});
    setSubcategoryMap(data.subcategoryMap || {});
    setCategories(data.categories || [ALL_CATEGORY]);
    setQuickCategories(data.quickCategories || []);
    setProducts(data.products || []);
    if (Array.isArray(data.experienceSections)) setExperienceSections(data.experienceSections);
    if (Array.isArray(data.offerSections)) setOfferSections(data.offerSections);
    if (Array.isArray(data.recommendedStores)) setRecommendedStores(data.recommendedStores);
    if (data.heroConfig) setHeroConfig(data.heroConfig);
    setActiveCategory((prev) => {
      const stored = window.sessionStorage.getItem("experienceReturn");
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed?.headerId) {
            const match = (data.formattedHeaders || []).find((h) => h._id === parsed.headerId);
            if (match) return match;
          }
        } catch (e) {}
      }
      if (!prev || prev._id === "all") return data.activeCategory || data.categories?.[0] || ALL_CATEGORY;
      return (data.categories || []).find((cat) => cat._id === prev._id) || data.activeCategory || prev;
    });
    if (persist && cacheKey && Array.isArray(data.products) && data.products.length > 0) {
      homePageDataCache.set(cacheKey, data);
    }
  };

  const fetchData = async ({ forceRefresh = false } = {}) => {
    if (!hasHydratedLocation) return;
    const requestId = ++homeRequestIdRef.current;
    const activeHeaderId = activeCategory && activeCategory._id !== ALL_CATEGORY._id ? activeCategory._id : undefined;
    const cacheKey = getHomePageDataCacheKey(currentLocation, activeHeaderId);
    if (!forceRefresh) {
      const cached = getCachedHomePageData(currentLocation, activeHeaderId);
      if (cached) {
        applyHomePageData(cached, { cacheKey, persist: false });
        setIsLoading(false);
        return;
      }
    }
    setIsLoading(true);
    setHasFetchError(false);
    try {
      const hasValidLocation = Number.isFinite(currentLocation?.latitude) && Number.isFinite(currentLocation?.longitude);
      const productParams = { limit: 20 };
      if (hasValidLocation) {
        productParams.lat = currentLocation.latitude;
        productParams.lng = currentLocation.longitude;
      }
      if (activeHeaderId) {
        productParams.headerId = activeHeaderId;
      }
      const secondaryDataPromise = Promise.all([
        (hasValidLocation
          ? customerApi.getExperienceSections({ pageType: "home", lat: currentLocation.latitude, lng: currentLocation.longitude })
          : customerApi.getExperienceSections({ pageType: "home" })
        ).catch(() => null),
        (hasValidLocation
          ? customerApi.getOfferSections({ lat: currentLocation.latitude, lng: currentLocation.longitude })
          : Promise.resolve({ data: { results: [] } })
        ).catch(() => ({ data: {} })),
        (hasValidLocation
          ? customerApi.getRecommendedStores({ lat: currentLocation.latitude, lng: currentLocation.longitude })
          : customerApi.getRecommendedStores()
        ).catch(() => ({ data: {} })),
      ]);
      const [catRes, prodRes] = await Promise.all([
        customerApi.getCategories(),
        hasValidLocation ? customerApi.getProducts(productParams) : Promise.resolve({ data: { success: true, result: { items: [] } } }),
      ]);
      const nextHomeData = {
        categories: [ALL_CATEGORY],
        activeCategory: ALL_CATEGORY,
        products: [],
        quickCategories: [],
        categoryMap: {},
        subcategoryMap: {},
        formattedHeaders: [],
        heroConfig: heroConfigMemoryCache.__home__ || EMPTY_HERO_CONFIG,
      };
      if (catRes.data.success) {
        const dbCats = catRes.data.results || catRes.data.result || [];
        const catMap = {};
        const subMap = {};
        dbCats.forEach((c) => { if (c.type === "category") catMap[c._id] = c; else if (c.type === "subcategory") subMap[c._id] = c; });
        nextHomeData.categoryMap = catMap;
        nextHomeData.subcategoryMap = subMap;
        const formattedHeaders = dbCats.filter((cat) => cat.type === "header").map((cat) => {
          const catName = cat.name;
          const meta = CATEGORY_METADATA[catName] || CATEGORY_METADATA[catName.toUpperCase()] || { icon: Sparkles, theme: DEFAULT_CATEGORY_THEME, banner: { title: catName.toUpperCase(), subtitle: "TOP PICKS", floatingElements: "sparkles" } };
          const IconComp = (cat.iconId && ICON_COMPONENTS[cat.iconId]) || meta.icon || Sparkles;
          return { ...cat, id: cat._id, icon: IconComp, theme: meta.theme, banner: { ...meta.banner, textColor: "text-white" } };
        });
        nextHomeData.formattedHeaders = formattedHeaders;
        const allHeaderFromAdmin = formattedHeaders.find((h) => (h.slug?.toLowerCase() === "all") || (h.name?.toLowerCase() === "all"));
        const mergedAllCategory = allHeaderFromAdmin ? { ...ALL_CATEGORY, headerColor: allHeaderFromAdmin.headerColor || ALL_CATEGORY.headerColor, headerFontColor: allHeaderFromAdmin.headerFontColor || ALL_CATEGORY.headerFontColor, headerIconColor: allHeaderFromAdmin.headerIconColor || ALL_CATEGORY.headerIconColor, icon: allHeaderFromAdmin.icon || ALL_CATEGORY.icon, image: allHeaderFromAdmin.image || ALL_CATEGORY.image } : ALL_CATEGORY;
        nextHomeData.categories = [mergedAllCategory, ...formattedHeaders.filter((h) => !((h.slug?.toLowerCase() === "all") || (h.name?.toLowerCase() === "all")))];
        nextHomeData.activeCategory = mergedAllCategory;
        nextHomeData.quickCategories = dbCats.filter((cat) => cat.type === "category").map((cat) => ({ id: cat._id, name: cat.name, image: cat.image, priorityStartTime: cat.priorityStartTime, priorityEndTime: cat.priorityEndTime }));
      }
      if (prodRes.data.success) {
        const rawResult = prodRes.data.result;
        const dbProds = Array.isArray(prodRes.data.results) ? prodRes.data.results : Array.isArray(rawResult?.items) ? rawResult.items : Array.isArray(rawResult) ? rawResult : [];
        nextHomeData.products = dbProds.map((p) => ({ ...p, id: p._id, image: p.mainImage || p.image || "https://images.unsplash.com/photo-1550989460-0adf9ea622e2?auto=format&fit=crop&q=80&w=400&h=400", price: p.customerSalePrice ?? p.customerPrice ?? p.salePrice ?? p.price, originalPrice: p.customerPrice ?? p.price, weight: p.weight || "1 unit", deliveryTime: p.deliveryEta?.label || "8-15 mins" }));
      }
      if (requestId !== homeRequestIdRef.current) return;
      applyHomePageData(nextHomeData, { cacheKey });
      setIsLoading(false);

      const [expRes, sectionsRes, recommendedStoresRes] = await secondaryDataPromise;
      if (requestId !== homeRequestIdRef.current) return;
      const experienceSections = expRes?.data?.success
        ? Array.isArray(expRes.data.result || expRes.data.results)
          ? expRes.data.result || expRes.data.results
          : []
        : [];
      const sectionsList = sectionsRes?.data?.results || sectionsRes?.data?.result || sectionsRes?.data;
      const offerSections = Array.isArray(sectionsList) ? sectionsList : [];
      const recommendedStoresList = recommendedStoresRes?.data?.results || recommendedStoresRes?.data?.result;
      const recommendedStores = Array.isArray(recommendedStoresList) ? recommendedStoresList : [];

      setExperienceSections(experienceSections);
      setOfferSections(offerSections);
      setRecommendedStores(recommendedStores);
      const cachedData = homePageDataCache.get(cacheKey);
      if (cachedData) {
        homePageDataCache.set(cacheKey, {
          ...cachedData,
          experienceSections,
          offerSections,
          recommendedStores,
        });
      }
    } catch (error) {
      if (requestId === homeRequestIdRef.current) {
        console.error("Error:", error);
        setHasFetchError(true);
      }
    } finally {
      if (requestId === homeRequestIdRef.current) setIsLoading(false);
    }
  };

  const hydrateSelectedSectionProducts = async (sections = []) => {
    const selectedProductIds = Array.from(new Set(sections.flatMap((s) => s?.displayType === "products" ? (s?.config?.products?.productIds || []) : []).map((id) => String(id || "").trim()).filter(Boolean)));
    if (!selectedProductIds.length) return;
    const existingIds = new Set(productsRef.current.map((p) => String(p?._id || p?.id || "").trim()));
    const missingIds = selectedProductIds.filter((id) => !existingIds.has(id));
    if (!missingIds.length) return;
    try {
      const locationParams = Number.isFinite(currentLocation?.latitude) ? { lat: currentLocation.latitude, lng: currentLocation.longitude } : undefined;
      const missingResults = await Promise.allSettled(missingIds.map((id) => customerApi.getProductById(id, locationParams)));
      // getProductById intentionally doesn't 404 on out-of-stock (a direct
      // product-page visit — e.g. from cart/wishlist/reorder — should still
      // show the page with an out-of-stock state). But this call is for
      // curating a home section's product grid, a discovery surface, so an
      // out-of-stock product picked up here must be dropped client-side.
      const fetchedMissing = missingResults.filter((r) => r.status === "fulfilled").flatMap((r) => { const p = r.value?.data?.result || r.value?.data?.results; return Array.isArray(p) ? p : (p ? [p] : []); }).filter((p) => Number(p?.stock || 0) > 0).map((p) => ({ ...p, id: p._id, image: p.mainImage || p.image || "https://images.unsplash.com/photo-1550989460-0adf9ea622e2?auto=format&fit=crop&q=80&w=400&h=400", price: p.customerSalePrice ?? p.customerPrice ?? p.salePrice ?? p.price, originalPrice: p.customerPrice ?? p.price, weight: p.weight || "1 unit", deliveryTime: p.deliveryEta?.label || "8-15 mins" }));
      if (fetchedMissing.length) setProducts((prev) => { const merged = [...prev]; const mergedIds = new Set(merged.map((p) => String(p?._id || p?.id || "").trim())); fetchedMissing.forEach((p) => { const key = String(p?._id || p?.id || "").trim(); if (!mergedIds.has(key)) { merged.push(p); mergedIds.add(key); } }); return merged; });
    } catch (e) {}
  };

  useEffect(() => {
    if (hasHydratedLocation) {
      fetchData();
    }
  }, [hasHydratedLocation, currentLocation?.latitude, currentLocation?.longitude, activeCategory?._id]);
  const headerSectionsCache = useRef(headerSectionsMemoryCache);
  const heroConfigCache = useRef(heroConfigMemoryCache);

  useEffect(() => {
    const fetchHeaderSections = async () => {
      if (!activeCategory || activeCategory._id === "all") { setHeaderSections([]); return; }
      const cacheKey = activeCategory._id;
      if (headerSectionsCache.current[cacheKey]) { setHeaderSections(headerSectionsCache.current[cacheKey]); return; }
      try {
        const expParams = { pageType: "header", headerId: activeCategory._id };
        const hasValidLocation = Number.isFinite(currentLocation?.latitude) && Number.isFinite(currentLocation?.longitude);
        if (hasValidLocation) {
          expParams.lat = currentLocation.latitude;
          expParams.lng = currentLocation.longitude;
        }
        const res = await customerApi.getExperienceSections(expParams);
        if (res.data.success) { const sections = Array.isArray(res.data.result || res.data.results) ? (res.data.result || res.data.results) : []; headerSectionsCache.current[cacheKey] = sections; setHeaderSections(sections); await hydrateSelectedSectionProducts(sections); }
        else setHeaderSections([]);
      } catch (e) { setHeaderSections([]); }
    };
    fetchHeaderSections();
  }, [activeCategory]);

  useEffect(() => {
    const fetchHeroConfig = async () => {
      try {
        const isHeader = activeCategory && activeCategory._id !== "all";
        const cacheKey = isHeader ? activeCategory._id : "__home__";
        if (heroConfigCache.current[cacheKey]) { setHeroConfig(heroConfigCache.current[cacheKey]); return; }
        let payload = null;
        if (isHeader) { const res = await customerApi.getHeroConfig({ pageType: "header", headerId: activeCategory._id }); if (res.data?.success && res.data?.result) payload = res.data.result; }
        if (!payload || (payload.banners?.items?.length === 0 && !payload.categoryIds?.length)) { const homeRes = await customerApi.getHeroConfig({ pageType: "home" }); if (homeRes.data?.success && homeRes.data?.result) payload = homeRes.data.result; }
        const resolved = payload && (payload.banners?.items?.length > 0 || payload.categoryIds?.length > 0) ? { banners: payload.banners || { items: [] }, categoryIds: payload.categoryIds || [] } : { banners: { items: [] }, categoryIds: [] };
        heroConfigCache.current[cacheKey] = resolved;
        if (cacheKey === "__home__") { const homeCacheKey = getHomePageDataCacheKey(currentLocation); const cachedHomeData = homePageDataCache.get(homeCacheKey); if (cachedHomeData) homePageDataCache.set(homeCacheKey, { ...cachedHomeData, heroConfig: resolved }); }
        setHeroConfig(resolved);
      } catch (e) { setHeroConfig(EMPTY_HERO_CONFIG); }
    };
    fetchHeroConfig();
  }, [activeCategory, currentLocation?.latitude, currentLocation?.longitude]);

  useEffect(() => {
    const firstUrl = heroConfig?.banners?.items?.[0]?.imageUrl;
    if (!firstUrl) return;
    const link = document.createElement("link");
    link.rel = "preload"; link.as = "image"; link.href = applyCloudinaryTransform(firstUrl, "f_auto,q_auto,c_fill,g_auto,w_824,h_380");
    link.setAttribute("fetchpriority", "high"); document.head.appendChild(link);
    return () => { if (link.parentNode) link.parentNode.removeChild(link); };
  }, [heroConfig?.banners?.items?.[0]?.imageUrl]);

  useEffect(() => {
    const totalSlides = 3;
    const intervalId = setInterval(() => { setMobileBannerIndex((prev) => prev >= totalSlides - 1 ? prev : prev + 1); }, 3500);
    return () => clearInterval(intervalId);
  }, []);

  const handleBannerTransitionEnd = () => { if (mobileBannerIndex === 2) { setIsInstantBannerJump(true); setMobileBannerIndex(0); } };
  useEffect(() => { if (!isInstantBannerJump) return; const id = requestAnimationFrame(() => setIsInstantBannerJump(false)); return () => cancelAnimationFrame(id); }, [isInstantBannerJump]);

  const productsById = useMemo(() => { const map = {}; products.forEach((p) => { map[p._id || p.id] = p; }); return map; }, [products]);
  const effectiveQuickCategories = useMemo(() => {
    const ids = heroConfig.categoryIds || [];
    let baseCategories = [];
    if (ids.length > 0) { 
      const resolved = ids.map((id) => categoryMap[id]).filter(Boolean).map((c) => ({ id: c._id, name: c.name, image: c.image, priorityStartTime: c.priorityStartTime, priorityEndTime: c.priorityEndTime }));
      if (resolved.length > 0) baseCategories = resolved; 
    }
    if (baseCategories.length === 0) {
      baseCategories = quickCategories;
    }

    // Dynamic Time-based sorting using admin configured times
    const now = new Date();
    const currentHour = now.getHours();
    const currentMinute = now.getMinutes();
    const currentTimeInMinutes = currentHour * 60 + currentMinute;

    const parseTime = (timeStr) => {
      if (!timeStr) return null;
      const [hours, minutes] = timeStr.split(':').map(Number);
      if (isNaN(hours) || isNaN(minutes)) return null;
      return hours * 60 + minutes;
    };

    const isCategoryPriorityNow = (cat) => {
      const startTime = parseTime(cat.priorityStartTime);
      const endTime = parseTime(cat.priorityEndTime);
      
      if (startTime !== null && endTime !== null) {
        if (startTime <= endTime) {
          // Standard range e.g. 05:00 to 11:00
          return currentTimeInMinutes >= startTime && currentTimeInMinutes <= endTime;
        } else {
          // Overnight range e.g. 22:00 to 05:00
          return currentTimeInMinutes >= startTime || currentTimeInMinutes <= endTime;
        }
      }
      return false; // No priority times set
    };

    return [...baseCategories].sort((a, b) => {
      const aPriority = isCategoryPriorityNow(a) ? 1 : 0;
      const bPriority = isCategoryPriorityNow(b) ? 1 : 0;
      if (aPriority !== bPriority) {
        return bPriority - aPriority; // Priority categories come first
      }
      return 0; // Maintain original order for rest
    });
  }, [heroConfig.categoryIds, categoryMap, quickCategories]);

  const sectionsForRenderer = headerSections.length ? headerSections : experienceSections;
  const isMobile = useMemo(() => isMobileOrWebView(), []);
  const opacity = useTransform(scrollY, (heroVisible && !isMobile) ? [0, 300] : [0, 0], [1, 0.6]);
  const y = useTransform(scrollY, (heroVisible && !isMobile) ? [0, 300] : [0, 0], [0, 80]);
  const scale = useTransform(scrollY, (heroVisible && !isMobile) ? [0, 300] : [0, 0], [1, 0.95]);
  const pointerEvents = useTransform(scrollY, (heroVisible && !isMobile) ? [0, 100] : [0, 0], ["auto", "none"]);

  useEffect(() => {
    if (!pendingReturn?.sectionId) return;
    const allSections = headerSections.length ? headerSections : experienceSections;
    if (!allSections.length) return;
    if (allSections.some((s) => s._id === pendingReturn.sectionId)) { const el = document.getElementById(`section-${pendingReturn.sectionId}`); if (el) { el.scrollIntoView({ behavior: "instant", block: "start" }); window.sessionStorage.removeItem("experienceReturn"); setPendingReturn(null); } }
  }, [headerSections, experienceSections, pendingReturn]);

  const renderFloatingElements = (type, isVisible = true) => {
    if (isMobile) return null;
    return null; // Particles were already simplified out earlier
  };

  return (
    <div className={`min-h-screen pt-[190px] md:pt-[160px] ${(needsLocationSetup || (!hasHydratedLocation || isLoading) || products.length === 0) ? "bg-white" : "bg-[#F5F7F8]"}`}>
      <h1 className="sr-only">Zinto - Fresh Grocery Delivery</h1>
      <div className={cn("contents", isProductDetailOpen && "hidden md:contents")}>
        <MainLocationHeader categories={categories} activeCategory={activeCategory} onCategorySelect={setActiveCategory} />
      </div>

      {needsLocationSetup ? (
        <div className="flex flex-col items-center justify-center pt-16 pb-48 px-6">
          <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mb-6">
            <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-primary"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
          </div>
          <h3 className="text-2xl md:text-4xl font-black text-slate-800 text-center">
            Select your location
          </h3>
          <p className="text-slate-500 font-semibold max-w-md text-center mt-3 text-sm md:text-base">
            Tell us where you are so we can show products and stores available near you.
          </p>
          <button
            type="button"
            onClick={openLocationPicker}
            className="mt-10 px-10 py-4 bg-primary text-white font-black rounded-[24px] uppercase text-[13px] tracking-widest transition-all active:scale-95 shadow-lg shadow-primary/20"
          >
            Choose location
          </button>
        </div>
      ) : (!hasHydratedLocation || isLoading) ? (
        <div className="flex flex-col items-center justify-center pt-24 pb-48">
          <div className="animate-pulse flex flex-col items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-slate-200" />
            <div className="h-6 w-48 bg-slate-200 rounded" />
            <div className="h-4 w-32 bg-slate-200 rounded" />
          </div>
        </div>
      ) : products.length === 0 && hasFetchError ? (
        <div className="flex flex-col items-center justify-center pt-24 pb-48">
          <h3 className="text-2xl md:text-4xl font-black text-slate-800 text-center uppercase">Something <span className="text-primary">went wrong</span></h3>
          <p className="text-slate-500 font-bold max-w-md text-center px-10 text-sm md:text-lg opacity-80">We couldn't load products right now. Please check your connection and try again.</p>
          <div className="flex flex-col gap-4 mt-12 w-full max-w-xs">
            <button onClick={() => fetchData({ forceRefresh: true })} className="w-full py-4 bg-primary text-white font-black rounded-xl uppercase text-[13px] tracking-widest transition-all active:scale-95">Retry</button>
          </div>
        </div>
      ) : products.length === 0 ? (
        <div className="flex flex-col items-center justify-center pt-24 pb-48">
          <div className="w-64 h-64 md:w-96 md:h-96 mb-8">{noServiceData && <Lottie animationData={noServiceData} loop={true} />}</div>
          <h3 className="text-3xl md:text-5xl font-black text-slate-800 text-center uppercase">Service <span className="text-primary">Unavailable</span></h3>
          <p className="text-slate-500 font-bold max-w-md text-center px-10 text-sm md:text-lg opacity-80">Ah! We haven't reached your neighborhood yet.</p>
          <div className="flex flex-col gap-4 mt-12 w-full max-w-xs">
            <button onClick={() => openLocationPicker()} className="w-full py-4 bg-primary text-white font-black rounded-xl uppercase text-[13px] tracking-widest transition-all active:scale-95">Change location</button>
            <BecomeSellerButton fullWidth />
          </div>
        </div>
      ) : (
        <>
          <motion.div ref={heroRef} className="block will-change-transform" style={isMobile ? { opacity: 1 } : { opacity, y, scale, pointerEvents }}>
            <div className="relative w-full overflow-hidden">
              {heroConfig.banners?.items?.length ? (
                <ExperienceBannerCarousel section={{ title: "" }} items={heroConfig.banners.items} fullWidth edgeToEdge />
              ) : (
                <div className="w-full h-[190px] md:h-[260px] lg:h-[320px] bg-[#ecfeff] p-6 md:p-10 lg:p-14 relative overflow-hidden flex items-center border-y border-primary/10 shadow-sm">
                  <div className="relative z-10 w-3/5 md:w-1/2 flex flex-col items-start gap-2 md:gap-4">
                    <h4 className="text-2xl md:text-4xl lg:text-5xl font-black text-[#1A1A1A] tracking-tight">Get <span className="text-primary">Products</span></h4>
                    <button onClick={() => navigate('/stores')} className="bg-[#FF1E56] text-white px-6 py-2.5 md:px-8 md:py-3.5 rounded-2xl font-black text-xs md:text-sm tracking-wide active:scale-95 transition-transform">Order now</button>
                  </div>
                  <div className="absolute top-0 right-0 w-24 h-24 md:w-56 md:h-56 bg-primary/5 rounded-full blur-2xl -mt-12 -mr-12" />
                </div>
              )}
            </div>
          </motion.div>

          <PromoMarquee />
          <QuickCategorySlider categories={effectiveQuickCategories} onCategoryClick={(id) => navigate(`/category/${id}`)} />
          <div className="container mx-auto px-4 md:px-8 lg:px-[50px] pt-0 pb-3 md:pb-4 relative z-30 -translate-y-4 flex justify-center sm:justify-start">
            <BecomeSellerButton />
          </div>
          <LowestPriceSection products={products} onSeeAll={() => navigate("/category/all")} />
          <FlashDeals products={products.slice(0, 6)} />
          {(!activeCategory || activeCategory._id === ALL_CATEGORY._id) && (
            <>
              <TrendingProductsSection />
              <AdvanceBookingSection />
              <OfferSections sections={offerSections} />
              <RecommendedStoresSection stores={recommendedStores} />
              <NearbyStoresMapTeaser />
            </>
          )}

          {sectionsForRenderer.length > 0 && (
            <div className="container mx-auto px-4 md:px-8 lg:px-[50px] py-10 md:py-16">
              <SectionRenderer sections={sectionsForRenderer} productsById={productsById} categoriesById={categoryMap} subcategoriesById={subcategoryMap} />
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default Home;
