import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { 
  Store, MapPin, Clock, ArrowRight, Search, 
  Sparkles, Mail, Compass, Shield, ArrowUpRight, HelpCircle, Map, List, Filter, ChevronDown, Heart, Star
} from "lucide-react";
import { GoogleMap, useJsApiLoader, Marker } from "@react-google-maps/api";
import { customerApi } from "../services/customerApi";
import { useLocation as useAppLocation } from "../context/LocationContext";
import { useFavoriteStores } from "../context/FavoriteStoresContext";
import { useAuth } from "@core/context/AuthContext";
import { toast } from "sonner";
import Lottie from "lottie-react";
import storePin from "@/assets/store-pin.png";
import customerPin from "@/assets/customer-pin.png";
import BecomeSellerButton from "../components/shared/BecomeSellerButton";
import { getGoogleMapsJsApiLoaderOptions } from "@/core/services/googleMapsLoader";
import { cn } from "@/lib/utils";
import { buildStorePath } from "@core/seo/url";

const STORE_THEMES = {
  grocery: {
    gradient: "from-emerald-50/70 to-teal-50/20",
    border: "border-emerald-100/80 hover:border-emerald-300",
    accent: "text-emerald-700 bg-emerald-50/80 border border-emerald-100/30",
    badge: "from-emerald-500 to-teal-600",
    bannerBg: "bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700",
    dot: "bg-emerald-500",
    accentGlow: "shadow-emerald-100",
    titleHover: "group-hover:text-emerald-600",
    btnBg: "group-hover:bg-emerald-600 group-hover:text-white"
  },
  electronics: {
    gradient: "from-violet-50/70 to-indigo-50/20",
    border: "border-violet-100/80 hover:border-violet-300",
    accent: "text-violet-700 bg-violet-50/80 border border-violet-100/30",
    badge: "from-violet-500 to-indigo-600",
    bannerBg: "bg-gradient-to-br from-violet-600 via-indigo-600 to-fuchsia-700",
    dot: "bg-violet-500",
    accentGlow: "shadow-violet-100",
    titleHover: "group-hover:text-violet-600",
    btnBg: "group-hover:bg-violet-600 group-hover:text-white"
  },
  wedding: {
    gradient: "from-rose-50/70 to-pink-50/20",
    border: "border-rose-100/80 hover:border-rose-300",
    accent: "text-rose-700 bg-rose-50/80 border border-rose-100/30",
    badge: "from-rose-500 to-pink-600",
    bannerBg: "bg-gradient-to-br from-rose-500 via-pink-500 to-rose-700",
    dot: "bg-rose-500",
    accentGlow: "shadow-rose-100",
    titleHover: "group-hover:text-rose-600",
    btnBg: "group-hover:bg-rose-600 group-hover:text-white"
  },
  default: {
    gradient: "from-amber-50/70 to-pink-50/20",
    border: "border-amber-100/80 hover:border-amber-300",
    accent: "text-amber-700 bg-amber-50/80 border border-amber-100/30",
    badge: "from-amber-400 to-rose-400",
    bannerBg: "bg-gradient-to-br from-amber-400 via-orange-400 to-rose-400",
    dot: "bg-amber-400",
    accentGlow: "shadow-amber-100",
    titleHover: "group-hover:text-amber-600",
    btnBg: "group-hover:bg-gradient-to-br group-hover:from-amber-400 group-hover:to-rose-400 group-hover:text-white"
  }
};

const getStoreTheme = (category) => {
  const cat = String(category || "").toLowerCase();
  if (cat.includes("grocery") || cat.includes("fresh") || cat.includes("food") || cat.includes("dairy")) return STORE_THEMES.grocery;
  if (cat.includes("electronic") || cat.includes("phone") || cat.includes("tech")) return STORE_THEMES.electronics;
  if (cat.includes("wed") || cat.includes("gift") || cat.includes("jewel") || cat.includes("rose") || cat.includes("bliss")) return STORE_THEMES.wedding;
  return STORE_THEMES.default;
};

const getCategoryGlow = (category) => {
  const cat = String(category || "").toLowerCase();
  if (cat.includes("grocery") || cat.includes("fresh") || cat.includes("food") || cat.includes("dairy")) return "hover:shadow-[0_20px_50px_rgba(16,185,129,0.18)] hover:border-emerald-300";
  if (cat.includes("electronic") || cat.includes("phone") || cat.includes("tech")) return "hover:shadow-[0_20px_50px_rgba(139,92,246,0.18)] hover:border-violet-300";
  if (cat.includes("wed") || cat.includes("gift") || cat.includes("jewel") || cat.includes("rose") || cat.includes("bliss")) return "hover:shadow-[0_20px_50px_rgba(244,63,94,0.18)] hover:border-rose-300";
  return "hover:shadow-[0_20px_50px_rgba(249,115,22,0.18)] hover:border-orange-300";
};

const getCategoryPillStyle = (cat, isActive) => {
  const category = String(cat).toLowerCase();
  if (!isActive) return "bg-white border-slate-200 hover:border-slate-300 text-slate-600 shadow-none";

  if (category === "all") return "bg-slate-900 border-slate-900 text-white shadow-sm";
  if (category.includes("grocery") || category.includes("fresh") || category.includes("food") || category.includes("dairy")) return "bg-emerald-600 border-emerald-600 text-white shadow-sm";
  if (category.includes("electronic") || cat.includes("phone") || cat.includes("tech")) return "bg-violet-600 border-violet-600 text-white shadow-sm";
  if (category.includes("wed") || category.includes("gift") || category.includes("jewel") || category.includes("rose") || category.includes("bliss")) return "bg-rose-600 border-rose-600 text-white shadow-sm";

  return "bg-slate-900 border-slate-900 text-white shadow-sm";
};

const StoresPage = () => {
  const navigate = useNavigate();
  const { currentLocation, refreshLocation, isFetchingLocation } = useAppLocation();
  const { isAuthenticated } = useAuth();
  const { isFavoriteStore, toggleFavoriteStore } = useFavoriteStores();
  const [sellers, setSellers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("all");
  const [expandedSellerId, setExpandedSellerId] = useState(null);
  const [noServiceData, setNoServiceData] = useState(null);
  const [searchParams] = useSearchParams();
  const [filterDistance, setFilterDistance] = useState("all");
  const [isMapView, setIsMapView] = useState(() => searchParams.get("view") === "map");

  useEffect(() => {
    if (searchParams.get("view") === "map") {
      setIsMapView(true);
    }
  }, [searchParams]);

  const { isLoaded } = useJsApiLoader(
    getGoogleMapsJsApiLoaderOptions(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ""),
  );

  const storeMarkerIcon = useMemo(() => {
    return isLoaded && window.google ? {
      url: storePin,
      scaledSize: new window.google.maps.Size(40, 40),
    } : null;
  }, [isLoaded]);

  const customerMarkerIcon = useMemo(() => {
    return isLoaded && window.google ? {
      url: customerPin,
      scaledSize: new window.google.maps.Size(40, 40),
    } : null;
  }, [isLoaded]);

  // Custom Welcome Splash State
  const [showWelcomeSplash, setShowWelcomeSplash] = useState(false);
  const [isExitingSplash, setIsExitingSplash] = useState(false);

  const getGreetingText = () => {
    const hour = new Date().getHours();
    if (hour < 12) return { text: "Good Morning", emoji: "🌅" };
    if (hour < 17) return { text: "Good Afternoon", emoji: "☀️" };
    return { text: "Good Evening", emoji: "🌆" };
  };

  const greeting = useMemo(() => getGreetingText(), []);

  const handleDismissSplash = () => {
    setIsExitingSplash(true);
    setTimeout(() => {
      setShowWelcomeSplash(false);
    }, 600);
  };

  // Dynamically load Lottie on mount
  useEffect(() => {
    import("@/assets/lottie/animation.json")
      .then((m) => setNoServiceData(m.default))
      .catch(() => {});
  }, []);

  const loadSellers = async () => {
    const hasValidLocation =
      Number.isFinite(currentLocation?.latitude) &&
      Number.isFinite(currentLocation?.longitude);
    
    if (!hasValidLocation) {
      setIsLoading(false);
      setSellers([]);
      return;
    }

    setIsLoading(true);
    try {
      const res = await customerApi.getNearbySellers({
        lat: currentLocation.latitude,
        lng: currentLocation.longitude
      });
      const list = res.data?.results || res.data?.result || res.data || [];
      setSellers(Array.isArray(list) ? list : []);
    } catch (e) {
      console.error("Failed to load nearby sellers", e);
      setSellers([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSellers();
  }, [currentLocation?.latitude, currentLocation?.longitude]);

  // Unique categories of nearby stores for dynamic filters
  const categoriesList = useMemo(() => {
    const set = new Set(["Grocery", "Electronics", "Pharmacy", "Fashion", "General Store"]);
    sellers.forEach(s => {
      if (s.category && String(s.category).trim()) {
        set.add(String(s.category).trim());
      }
      if (Array.isArray(s.productCategories)) {
        s.productCategories.forEach(cat => {
          if (cat && String(cat).trim()) {
            set.add(String(cat).trim());
          }
        });
      }
    });
    return ["all", ...Array.from(set)];
  }, [sellers]);

  // Filtered sellers
  const filteredSellers = useMemo(() => {
    return sellers.filter(s => {
      const matchesSearch = 
        String(s.shopName || s.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(s.category || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(s.locality || "").toLowerCase().includes(searchQuery.toLowerCase());
      
      const sCat = String(s.category || "General Store").toLowerCase();
      const tabCat = activeTab.toLowerCase();
      
      let matchesTab = activeTab === "all" || sCat === tabCat;
      
      if (!matchesTab && Array.isArray(s.productCategories)) {
        matchesTab = s.productCategories.some(cat => String(cat).toLowerCase() === tabCat);
      }

      const matchesDistance = filterDistance === "all" || (s.distance !== undefined && s.distance <= Number(filterDistance));
      
      return matchesSearch && matchesTab && matchesDistance;
    }).sort((a, b) => {
      const favDiff = Number(b.favoriteCount || 0) - Number(a.favoriteCount || 0);
      if (favDiff !== 0) return favDiff;
      if (a.distance !== undefined && b.distance !== undefined) {
        return a.distance - b.distance;
      }
      return 0;
    });
  }, [sellers, searchQuery, activeTab, filterDistance]);

  const toggleExpand = (e, sellerId) => {
    e.preventDefault();
    e.stopPropagation();
    setExpandedSellerId(prev => (prev === sellerId ? null : sellerId));
  };

  return (
    <div className="min-h-screen bg-slate-50/50 pb-24 pt-4 md:pt-0">
      <style>{`
        @keyframes floatElement {
          0% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-15px) rotate(5deg); }
          100% { transform: translateY(0px) rotate(0deg); }
        }
        @keyframes splashExit {
          0% { opacity: 1; transform: scale(1); filter: blur(0px); }
          100% { opacity: 0; transform: scale(0.95); filter: blur(15px); }
        }
        .animate-splash-exit {
          animation: splashExit 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes waveShift {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }
        .animate-gradient-shift {
          background-size: 200% 200%;
          animation: waveShift 8s ease infinite;
        }
      `}</style>
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-[50px]">
        
        {/* Page Heading & Map Toggle */}
        <div className="flex items-center justify-between mb-6 md:mb-8">
          <div className="flex items-center gap-3">
            <Store size={28} className="text-brand-500" />
            <h1 className="text-2xl md:text-3xl font-black text-slate-800 tracking-tight">Stores Near You</h1>
          </div>
          <div className="flex items-center gap-2">
            <BecomeSellerButton className="hidden sm:inline-flex" />
            <button
              onClick={() => setIsMapView(true)}
              className="flex items-center gap-2 bg-white border-2 border-slate-100 hover:border-slate-200 px-4 py-2 rounded-xl shadow-sm text-sm font-bold text-slate-700 transition-all active:scale-95"
            >
              <Map className="text-brand-500" size={18} />
              <span className="hidden sm:inline">Map View</span>
            </button>
          </div>
        </div>

        <div className="sm:hidden mb-6 flex justify-center">
          <BecomeSellerButton fullWidth />
        </div>

        {/* Main Hero Header Section */}
        <div className="relative mb-5 flex flex-col md:flex-row md:items-center gap-6 md:gap-10 py-2">
          <div className="max-w-xl flex flex-col items-start gap-3">
            <span className="text-xs font-medium text-slate-500">Hyperlocal shopping</span>
            <h2 className="text-2xl md:text-4xl font-semibold tracking-tight leading-tight text-slate-900">
              Discover local artisans <span className="text-brand-600">&amp; shops</span>
            </h2>
            <p className="text-slate-500 text-sm leading-relaxed max-w-2xl">
              Explore hand-picked, verified shops in your neighborhood. Directly browse their products, add to your cart, and support local business with super-fast doorstep deliveries.
            </p>
            <div className="flex flex-wrap gap-2 mt-1">
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-600">
                <Shield size={13} className="text-slate-400" />
                <span>100% verified sellers</span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-600">
                <MapPin size={13} className="text-slate-400" />
                <span className="max-w-[200px] truncate">{currentLocation?.name || "Locating..."}</span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-600">
                <div className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                </div>
                <span className="text-slate-600">Delivering live</span>
              </div>
            </div>
          </div>

          {/* The one rich moment: real open shops near the customer, not decoration */}
          {sellers.length > 0 && (
            <div className="shrink-0 flex items-center gap-4 md:ml-auto md:pl-8 md:border-l md:border-slate-200">
              <div className="flex -space-x-3">
                {sellers.slice(0, 4).map((s, i) => {
                  const logoUrl = s.logoUrl || s.logo || s.shopLogo || s.logoImage || s.avatarImage || s.avatar || s.image || "";
                  const letter = String(s.shopName || s.name || "S").charAt(0).toUpperCase();
                  return logoUrl ? (
                    <img
                      key={s._id || i}
                      src={logoUrl}
                      alt=""
                      className="h-11 w-11 rounded-full border-2 border-white object-cover bg-slate-100 shadow-sm"
                      onError={(e) => { e.currentTarget.style.display = "none"; }}
                    />
                  ) : (
                    <div
                      key={s._id || i}
                      className="h-11 w-11 rounded-full border-2 border-white bg-slate-100 text-slate-500 text-sm font-semibold flex items-center justify-center shadow-sm"
                    >
                      {letter}
                    </div>
                  );
                })}
                {sellers.length > 4 && (
                  <div className="h-11 w-11 rounded-full border-2 border-white bg-brand-600 text-white text-xs font-semibold flex items-center justify-center shadow-sm">
                    +{sellers.length - 4}
                  </div>
                )}
              </div>
              <div className="leading-tight">
                <p className="text-lg font-semibold text-slate-900">{sellers.length}</p>
                <p className="text-xs text-slate-500">shops open near you</p>
              </div>
            </div>
          )}
        </div>

        {/* Filters and Search Strip */}
        <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          {/* Categories Pill Nav */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4 md:mx-0 md:px-0">
            {categoriesList.map(cat => (
              <button
                key={cat}
                onClick={() => setActiveTab(cat)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold uppercase tracking-wide transition-colors duration-150 border whitespace-nowrap active:scale-95 ${getCategoryPillStyle(cat, activeTab === cat)}`}
              >
                {cat === "all" ? "All Shops" : cat}
              </button>
            ))}
          </div>

          {/* Search & Distance Filter */}
          <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:max-w-md">
            <div className="relative w-full flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors" size={16} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search shop name, category..."
                className="w-full bg-white border border-slate-200 hover:border-slate-300 focus:border-slate-400 pl-9 pr-4 py-2.5 rounded-lg text-sm font-medium text-slate-800 transition-colors outline-none"
              />
            </div>
            
            <div className="relative w-full sm:w-[160px] shrink-0">
              <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 z-10" size={16} />
              <select
                value={filterDistance}
                onChange={(e) => setFilterDistance(e.target.value)}
                className="w-full appearance-none bg-white border border-slate-200 hover:border-slate-300 focus:border-slate-400 px-4 py-2.5 pl-9 pr-9 rounded-lg text-sm font-medium text-slate-800 outline-none transition-colors cursor-pointer relative z-0"
              >
                <option value="all">Any Distance</option>
                <option value="2">Within 2 km</option>
                <option value="5">Within 5 km</option>
                <option value="10">Within 10 km</option>
                <option value="20">Within 20 km</option>
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-10" size={15} />
            </div>
          </div>
        </div>

        {/* Sellers Grid */}
        {isLoading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-4">
            <div className="h-10 w-10 border-4 border-slate-200 border-t-slate-900 rounded-full animate-spin" />
            <p className="text-sm font-bold text-slate-500 uppercase tracking-widest animate-pulse">Searching nearby stores...</p>
          </div>
        ) : filteredSellers.length === 0 ? (
          <div className="bg-white rounded-[2.5rem] border-2 border-slate-100 p-8 md:p-16 flex flex-col items-center text-center justify-center max-w-2xl mx-auto shadow-sm">
            <div className="w-64 h-64 mb-6">
              {noServiceData ? (
                <Lottie animationData={noServiceData} loop={true} />
              ) : (
                <div className="w-64 h-64 rounded-full bg-slate-50 animate-pulse" />
              )}
            </div>
            <h3 className="text-2xl md:text-3xl font-[1000] text-slate-800 tracking-tight leading-none mb-3">
              NO SHOPS <span className="text-brand-500">AVAILABLE</span>
            </h3>
            <p className="text-slate-500 font-bold text-sm md:text-base max-w-sm mb-8 leading-relaxed">
              We couldn't find any active sellers within coordinates range of your address. Try updating your delivery location!
            </p>
            <div className="flex flex-col sm:flex-row gap-3 w-full max-w-xs">
              <button 
                onClick={refreshLocation}
                disabled={isFetchingLocation}
                className="flex-1 px-6 py-4 bg-slate-900 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-slate-800 disabled:opacity-50 transition-all active:scale-95"
              >
                {isFetchingLocation ? "Locating..." : "Use Current GPS"}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-8">
            {filteredSellers.map(s => {
              const theme = getStoreTheme(s.category);
              const isExpanded = expandedSellerId === s._id;
              const glowClass = getCategoryGlow(s.category);
              
              // Custom inline banner design
              const initialLetter = String(s.shopName || s.name || "S").charAt(0).toUpperCase();
              const bannerUrl = (Array.isArray(s.banners) && s.banners.length > 0 && s.banners[0]) || s.bannerImage || s.banner || s.coverImage || s.heroImage || "";
              const logoUrl = s.logoUrl || s.logo || s.shopLogo || s.logoImage || s.avatarImage || s.avatar || s.image || "";

              return (
                <div
                  key={s._id}
                  onClick={() => navigate(buildStorePath(s))}
                  className={`relative flex flex-col rounded-[1.5rem] border border-slate-100/80 bg-gradient-to-b ${theme.gradient} ${theme.border} ${glowClass} transition-all duration-500 hover:-translate-y-1 shadow-[0_8px_30px_rgba(0,0,0,0.02)] cursor-pointer group overflow-hidden`}
                >
                  {/* Shop Banner Graphic Card */}
                  <div className={`h-28 w-full relative ${theme.bannerBg} flex items-center justify-center p-4 overflow-hidden`}>
                    {bannerUrl ? (
                      <>
                        <img
                          src={bannerUrl}
                          alt={`${s.shopName || s.name || "Store"} banner`}
                          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-900/25 to-slate-900/40 pointer-events-none" />
                      </>
                    ) : (
                      <>
                        <div className="absolute inset-0 opacity-15 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-white via-transparent to-transparent scale-150 pointer-events-none" />
                        <span className="absolute right-0 bottom-0 text-[8rem] font-black text-white/5 leading-none select-none translate-y-8 translate-x-2">
                          {initialLetter}
                        </span>
                      </>
                    )}

                    {/* Glowing Category Badge */}
                    <div className="absolute top-3 left-3 z-10 px-2.5 py-0.5 rounded-full bg-slate-900/50 backdrop-blur-md border border-white/20 text-[9px] font-black uppercase tracking-widest text-white shadow-sm flex items-center gap-1">
                      <div className={`h-1.5 w-1.5 rounded-full ${theme.dot}`} />
                      <span>{s.category || "General Store"}</span>
                    </div>

                    {/* Proximity / Distance Tag */}
                    <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-1">
                      {Number(s.favoriteCount || 0) >= 5 && (
                        <div className="px-2.5 py-0.5 rounded-full bg-amber-500/90 backdrop-blur-md border border-white/20 text-[9px] font-black uppercase tracking-widest text-white flex items-center gap-1 shadow-sm">
                          <Sparkles size={10} />
                          Popular
                        </div>
                      )}
                      {s.distance !== undefined && (
                        <div className="px-2.5 py-0.5 rounded-full bg-slate-900/60 backdrop-blur-md border border-white/20 text-[9px] font-black uppercase tracking-widest text-amber-200 shadow-sm">
                          📍 {s.distance < 0.1 ? "Very close" : `${s.distance.toFixed(1)} km`}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Shop Profile Icon (Floating overlay) */}
                  <div className="px-5 relative -mt-8 flex items-end justify-between z-10">
                    <div className="h-15 w-15 rounded-xl bg-white border border-slate-100/60 p-0.5 flex items-center justify-center shadow-md transform group-hover:scale-105 group-hover:rotate-3 transition-transform duration-300 overflow-hidden shrink-0">
                      {logoUrl ? (
                        <img
                          src={logoUrl}
                          alt={`${s.shopName || s.name || "Store"} logo`}
                          className="h-full w-full rounded-lg object-cover bg-white"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                            const fallback = e.currentTarget.nextElementSibling;
                            if (fallback) fallback.style.display = "flex";
                          }}
                        />
                      ) : null}
                      <div
                        className={`h-full w-full rounded-lg flex items-center justify-center font-black text-xl text-white bg-gradient-to-br ${theme.badge} shadow-inner`}
                        style={{ display: logoUrl ? "none" : "flex" }}
                      >
                        {initialLetter}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!isAuthenticated) {
                            toast.info("Please login to favorite sellers");
                            navigate("/login");
                            return;
                          }
                          try {
                            const result = await toggleFavoriteStore({
                              ...s,
                              id: s._id,
                              _id: s._id,
                            });
                            const nextCount =
                              typeof result?.favoriteCount === "number"
                                ? result.favoriteCount
                                : Math.max(
                                    0,
                                    Number(s.favoriteCount || 0) +
                                      (result?.isFavorite ? 1 : -1),
                                  );
                            setSellers((prev) =>
                              prev.map((row) =>
                                String(row._id) === String(s._id)
                                  ? { ...row, favoriteCount: nextCount }
                                  : row,
                              ),
                            );
                            toast.success(
                              result?.isFavorite
                                ? "Added to favorite sellers"
                                : "Removed from favorite sellers",
                            );
                          } catch (error) {
                            toast.error(
                              error?.response?.data?.message ||
                                "Could not update favorite",
                            );
                          }
                        }}
                        className={cn(
                          "h-8.5 w-8.5 rounded-full shadow-md border flex items-center justify-center transition-all",
                          isFavoriteStore(s._id)
                            ? "bg-rose-50 border-rose-100 text-rose-500"
                            : "bg-white border-slate-100 text-slate-500 hover:text-rose-500",
                        )}
                        aria-label={
                          isFavoriteStore(s._id)
                            ? "Remove from favorites"
                            : "Add to favorites"
                        }
                        title={
                          isFavoriteStore(s._id)
                            ? "Unlike / remove favorite"
                            : "Like / add favorite"
                        }
                      >
                        <Heart
                          size={14}
                          className={cn(isFavoriteStore(s._id) && "fill-current")}
                        />
                      </button>
                      <div className={`h-8.5 w-8.5 rounded-full bg-white shadow-md border border-slate-100 flex items-center justify-center text-slate-800 transition-all duration-300 group-hover:translate-x-1 ${theme.btnBg}`}>
                        <ArrowRight size={14} />
                      </div>
                    </div>
                  </div>

                  {/* Shop Details */}
                  <div className="p-5 flex-1 flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-2 mt-0.5">
                      <h3 className={`text-lg font-black text-slate-800 tracking-tight leading-tight transition-colors duration-300 ${theme.titleHover}`}>
                        {s.shopName || s.name}
                      </h3>
                      <span
                        className={`shrink-0 text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full border ${
                          s.isOpen === false
                            ? "bg-rose-50 text-rose-700 border-rose-100"
                            : "bg-emerald-50 text-emerald-700 border-emerald-100"
                        }`}
                      >
                        {s.isOpen === false ? "Off" : "Open"}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap mt-1">
                      <span className="inline-flex items-center gap-1 text-[11px] font-black text-amber-600 bg-amber-50 border border-amber-100 px-2 py-0.5 rounded-full">
                        <Star size={11} className="fill-current" />
                        {Number(s.avgRating || 0) > 0
                          ? `${Number(s.avgRating).toFixed(1)}/5`
                          : "0/5"}
                        {Number(s.reviewCount || 0) > 0
                          ? ` · ${s.reviewCount}`
                          : ""}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-black text-rose-600 bg-rose-50 border border-rose-100 px-2 py-0.5 rounded-full">
                        <Heart size={11} className="fill-current" />
                        {Number(s.favoriteCount || 0)}{" "}
                        {Number(s.favoriteCount || 0) === 1
                          ? "favorite"
                          : "favorites"}
                      </span>
                    </div>

                    <p className="text-slate-500 text-xs font-semibold line-clamp-2 leading-relaxed">
                      {s.description || `Fresh collections and quality products directly delivered from ${s.shopName || s.name}.`}
                    </p>

                    {(s.address || s.locality || s.city) && (
                      <div className="mt-2 flex items-start gap-1.5 text-slate-500">
                        <MapPin size={13} className="mt-0.5 shrink-0 text-slate-400" />
                        <span className="text-[11px] font-semibold leading-snug line-clamp-2">
                          {s.address ||
                            [s.locality, s.city].filter(Boolean).join(", ")}
                        </span>
                      </div>
                    )}

                    {/* Quick Stats Grid */}
                    <div className="mt-3 grid grid-cols-2 gap-2.5 pt-3 border-t border-slate-100/60">
                      <div className="flex items-center gap-2 group-hover:translate-y-[-2px] transition-transform duration-300">
                        <div className={`h-7.5 w-7.5 rounded-lg flex items-center justify-center transition-all duration-300 ${theme.accent} group-hover:scale-110`}>
                          <Clock size={13} />
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wide">Time</span>
                          <span className="text-xs font-black text-slate-700">{s.deliveryEta?.label || (s.distance < 2 ? "10-15 mins" : "15-25 mins")}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 group-hover:translate-y-[-2px] transition-transform duration-300">
                        <div className={`h-7.5 w-7.5 rounded-lg flex items-center justify-center transition-all duration-300 ${theme.accent} group-hover:scale-110`}>
                          <Compass size={13} />
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wide">Service</span>
                          <span className="text-xs font-black text-slate-700">Within {s.serviceRadius || 5} km</span>
                        </div>
                      </div>
                    </div>
                    {/* Expandable details panel toggler */}
                    <div className="mt-3 pt-2 border-t border-slate-100/60 flex flex-col">
                      <button
                        onClick={(e) => toggleExpand(e, s._id)}
                        className="text-left text-[10px] font-black text-slate-400 hover:text-slate-600 flex items-center gap-1 transition-colors uppercase tracking-widest py-1 mt-1"
                      >
                        <span>{isExpanded ? "Hide Store Info" : "View Store Info"}</span>
                        <span className={`transition-transform duration-300 ${isExpanded ? "rotate-180" : ""}`}>▼</span>
                      </button>

                      {/* Expandable Details Container */}
                      {isExpanded && (
                        <div 
                          className="mt-3 space-y-2 text-xs text-slate-600 bg-slate-100/30 border border-slate-100/50 p-3 rounded-2xl animate-in slide-in-from-top-4 duration-300"
                          onClick={(e) => e.stopPropagation()} // block navigation
                        >
                          {s.email && (
                            <div className="flex items-center gap-2">
                              <Mail size={13} className="text-slate-400 shrink-0" />
                              <span className="font-semibold truncate">{s.email}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                  </div>
                </div>
              );
            })}
          </div>
        )}

      </div>
      
      {/* Full Screen Map Overlay */}
      {isMapView && (
        <div className="fixed inset-0 z-[100] bg-white flex flex-col">
          {/* Map Header */}
          <div className="flex items-center justify-between px-4 py-4 md:px-8 shadow-sm bg-white border-b border-slate-100 z-10">
            <div className="flex items-center gap-3">
              <Store size={24} className="text-brand-500" />
              <h2 className="text-lg md:text-xl font-black text-slate-800 tracking-tight">Stores on Map</h2>
            </div>
            <button 
              onClick={() => setIsMapView(false)}
              className="flex items-center gap-1 bg-slate-100 hover:bg-slate-200 px-4 py-2 rounded-full text-xs font-bold text-slate-700 transition-all active:scale-95 shadow-sm"
            >
              <List size={16} className="text-slate-500" />
              Close Map
            </button>
          </div>

          {/* Map Container */}
          <div className="flex-1 relative bg-slate-50">
            {isLoaded ? (
              <GoogleMap
                mapContainerStyle={{ width: "100%", height: "100%" }}
                center={{ lat: currentLocation.latitude, lng: currentLocation.longitude }}
                zoom={14}
                options={{ disableDefaultUI: true, zoomControl: true }}
              >
                {/* User Location */}
                <Marker position={{ lat: currentLocation.latitude, lng: currentLocation.longitude }} icon={customerMarkerIcon} />
                
                {/* Store Locations */}
                {filteredSellers.map(s => {
                  if (s.location?.coordinates && s.location.coordinates.length === 2) {
                    return (
                      <Marker 
                        key={s._id} 
                        position={{ lat: s.location.coordinates[1], lng: s.location.coordinates[0] }} 
                        onClick={() => navigate(buildStorePath(s))}
                        title={s.shopName || s.name}
                        icon={storeMarkerIcon}
                      />
                    );
                  }
                  return null;
                })}
              </GoogleMap>
            ) : (
              <div className="flex items-center justify-center h-full">
                <div className="h-10 w-10 border-4 border-slate-200 border-t-slate-900 rounded-full animate-spin" />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default StoresPage;
