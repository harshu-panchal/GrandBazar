import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Card from "@shared/components/ui/Card";
import StatCard from "@shared/components/ui/StatCard";
import Badge from "@shared/components/ui/Badge";
import Pagination from "@shared/components/ui/Pagination";
import {
  HiOutlineBuildingOffice2,
  HiOutlineMagnifyingGlass,
  HiOutlineFunnel,
  HiOutlineEnvelope,
  HiOutlinePhone,
  HiOutlineCalendarDays,
  HiOutlineArrowTrendingUp,
  HiOutlineMapPin,
  HiOutlineXMark,
  HiOutlineEye,
  HiOutlineClock,
  HiOutlineArrowPath,
  HiOutlineDocumentText,
  HiOutlinePlus,
  HiOutlineArrowUpTray,
  HiOutlinePencilSquare,
} from "react-icons/hi2";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { adminApi } from "../services/adminApi";
import { EditableCell, parseAmount, parsePercent } from "../components/RateControls";
import MapPicker from "@/shared/components/MapPicker";
import { getAvatarImageUrl, handleAvatarImageError, handleDocumentImageError } from "@core/utils/imageUtils";

const SORT_OPTIONS = [
  { value: "recent", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "name_asc", label: "Shop name A-Z" },
  { value: "name_desc", label: "Shop name Z-A" },
  { value: "revenue_desc", label: "Highest revenue" },
  { value: "orders_desc", label: "Most orders" },
  { value: "products_desc", label: "Most products" },
];

const currency = (value) =>
  `Rs. ${Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 0,
  })}`;

const safeNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatLocation = (loc) => {
  if (!loc || loc === "Location not set") return "Location not set";
  const coordsMatch = String(loc).match(/^\s*(-?\d+(\.\d+)?)\s*,\s*(-?\d+(\.\d+)?)\s*$/);
  if (coordsMatch) {
    const lat = Number(coordsMatch[1]).toFixed(3);
    const lng = Number(coordsMatch[3]).toFixed(3);
    return `GPS (${lat}, ${lng})`;
  }
  return loc;
};

const statClass = {
  blue: { bg: "bg-blue-50", color: "text-blue-600" },
  emerald: { bg: "bg-emerald-50", color: "text-emerald-600" },
  amber: { bg: "bg-amber-50", color: "text-amber-600" },
  rose: { bg: "bg-rose-50", color: "text-rose-600" },
};

const emptyStats = {
  totalActiveSellers: 0,
  totalOrders: 0,
  totalRevenue: 0,
  newThisMonth: 0,
  highVolume: 0,
  averageRevenuePerSeller: 0,
  averageOrdersPerSeller: 0,
};

const STANDARD_CATEGORY_OPTIONS = [
  "Grocery",
  "Fruits & Vegetables",
  "Bakery & Dairy",
  "Meat & Fish",
  "Beverages",
  "Snacks & Branded Foods",
  "Personal Care",
  "Household Care",
  "Electronics & Appliances",
  "Fashion & Apparel",
  "Pharmacy & Health",
  "Beauty & Cosmetics",
  "Pet Care",
  "Home & Kitchen",
  "General Store"
];

const normalizeSeller = (seller) => {
  const joinedAt = seller.joinedAt || seller.createdAt || null;

  return {
    ...seller,
    totalOrders: safeNumber(seller.totalOrders),
    deliveredOrders: safeNumber(seller.deliveredOrders),
    pendingOrders: safeNumber(seller.pendingOrders),
    totalRevenue: safeNumber(seller.totalRevenue),
    productCount: safeNumber(seller.productCount),
    avgOrderValue: safeNumber(seller.avgOrderValue),
    fulfillmentRate: safeNumber(seller.fulfillmentRate),
    serviceRadius: safeNumber(seller.serviceRadius) || 5,
    ownerAccountApproved: seller.ownerAccountApproved !== false,
    ownerAccountStatus: seller.ownerAccountStatus || "approved",
    ownerAccountId: seller.ownerAccountId || "",
    ownerRejectionReason: seller.ownerRejectionReason || "",
    joinedDate: joinedAt
      ? new Date(joinedAt).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "N/A",
    lastOrderLabel: seller.lastOrderAt
      ? new Date(seller.lastOrderAt).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "No orders yet",
    location: seller.location || "Location not set",
    avatar:
      seller.avatar ||
      `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
        seller.shopName || seller.ownerName || seller.email || "seller",
      )}`,
  };
};

const ActiveSellers = () => {
  const navigate = useNavigate();
  const requestSeq = useRef(0);

  const [sellers, setSellers] = useState([]);

  // Sets (or clears, when blank) this shop's own commission straight from the
  // table. Clearing keeps the stored rate but stops applying it, so category
  // rates take over again. Returns true on success.
  const saveShopCommission = async (seller, raw) => {
    const isFixed = seller.applyCommission && seller.adminCommissionType === "fixed";
    const blank = String(raw ?? "").trim() === "";
    let value = Number(seller.adminCommissionValue) || 0;
    if (!blank) {
      const parsed = isFixed ? parseAmount(raw) : parsePercent(raw);
      if (parsed === null) {
        toast.error(isFixed ? "Commission must be 0 or more" : "Commission must be between 0 and 100");
        return false;
      }
      value = parsed;
    }
    const payload = {
      applyCommission: !blank,
      adminCommissionType: isFixed ? "fixed" : "percentage",
      adminCommissionValue: value,
      adminCommissionFixedRule: seller.adminCommissionFixedRule || "per_qty",
    };
    try {
      await adminApi.updateStoreCommission(seller._id || seller.id, payload);
      setSellers((prev) =>
        prev.map((row) =>
          (row._id || row.id) === (seller._id || seller.id)
            ? {
                ...row,
                applyCommission: payload.applyCommission,
                adminCommissionType: payload.adminCommissionType,
                adminCommissionValue: payload.adminCommissionValue,
                adminCommissionFixedRule: payload.adminCommissionFixedRule,
              }
            : row,
        ),
      );
      toast.success(blank ? "Shop commission cleared — category rates apply" : "Shop commission updated");
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update shop commission");
      return false;
    }
  };
  const [stats, setStats] = useState(emptyStats);
  const [categories, setCategories] = useState([]);
  const [owners, setOwners] = useState([]);
  const [dbCategories, setDbCategories] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [ownerFilter, setOwnerFilter] = useState("all");
  const [sortBy, setSortBy] = useState("recent");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastSyncAt, setLastSyncAt] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedSeller, setSelectedSeller] = useState(null);
  const [selectedSellerDetails, setSelectedSellerDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [isReactivatingOwner, setIsReactivatingOwner] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isCreatingVendor, setIsCreatingVendor] = useState(false);
  const [isMapOpen, setIsMapOpen] = useState(false);
  const [sellerMode, setSellerMode] = useState("new");
  const [existingOwnerId, setExistingOwnerId] = useState("");
  const [registeredOwners, setRegisteredOwners] = useState([]);
  const [loadingRegisteredOwners, setLoadingRegisteredOwners] = useState(false);
  const [ownerSearch, setOwnerSearch] = useState("");

  const INITIAL_CREATE_FORM = {
    name: "",
    email: "",
    phone: "",
    password: "",
    shopName: "",
    category: "Grocery",
    categories: "",
    description: "",
    address: "",
    locality: "",
    city: "Mumbai",
    state: "Maharashtra",
    pincode: "",
    serviceRadius: 5,
    lat: null,
    lng: null,
    aadharNumber: "",
    aadharDoc: "",
    panNumber: "",
    panDoc: "",
    gstNumber: "",
    gstDoc: "",
    businessModel: "commission",
    applyCommission: true,
    adminCommissionType: "percentage",
    adminCommissionValue: 10,
    adminCommissionFixedRule: "per_qty",
    subscriptionPlanId: "",
    accountHolder: "",
    accountNumber: "",
    ifsc: "",
    bankName: "",
    packagingCharge: 0,
    packagingChargeEnabled: false,
    deliveryPolicy: {
      customerPickup: false,
      sellerDelivery: false,
      platformLogistics: true,
      autoSwitchToPlatform: false,
    },
  };

  const [createForm, setCreateForm] = useState(INITIAL_CREATE_FORM);

  const handleLocationSelect = (location) => {
    setCreateForm((prev) => ({
      ...prev,
      lat: location.lat,
      lng: location.lng,
      serviceRadius: location.radius || prev.serviceRadius,
      locality: location.locality || prev.locality,
      city: location.city || prev.city,
      state: location.state || prev.state,
      pincode: location.pincode || prev.pincode,
      address: location.address || prev.address,
    }));
    toast.success("Store location pinned & address details auto-filled from Google Maps!");
  };

  const handleCreateVendorSubmit = async (e) => {
    e.preventDefault();
    const isExisting = sellerMode === "existing";
    if (isExisting) {
      if (!existingOwnerId) {
        toast.error("Please select an already registered seller");
        return;
      }
      if (!createForm.shopName.trim()) {
        toast.error("Shop name is required");
        return;
      }
    } else if (!createForm.name || !createForm.email || !createForm.phone) {
      toast.error("Owner name, email, and phone are required");
      return;
    }

    const payload = isExisting
      ? {
          ...createForm,
          existingOwnerId,
          subscriptionPlanId: "",
        }
      : {
          ...createForm,
          subscriptionPlanId:
            createForm.businessModel === "subscription" ? createForm.subscriptionPlanId : "",
        };

    setIsCreatingVendor(true);
    try {
      const res = await adminApi.createVendorAccount(payload);
      toast.success(
        res.data?.message ||
          (isExisting
            ? "New shop added to existing seller account!"
            : "Seller account & shop created successfully! Credentials emailed."),
      );
      setIsCreateModalOpen(false);
      setCreateForm(INITIAL_CREATE_FORM);
      setSellerMode("new");
      setExistingOwnerId("");
      setOwnerSearch("");
      setRefreshTick((v) => v + 1);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || "Failed to create vendor account");
    } finally {
      setIsCreatingVendor(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 300);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [categoryFilter, ownerFilter, sortBy, pageSize]);

  useEffect(() => {
    const loadDbCategories = async () => {
      try {
        const res = await adminApi.getCategories({ type: "header" });
        const rawPayload = res.data?.result || res.data?.results || res.data?.data || res.data;
        const items = Array.isArray(rawPayload?.items)
          ? rawPayload.items
          : Array.isArray(rawPayload)
          ? rawPayload
          : [];

        if (Array.isArray(items) && items.length > 0) {
          const headerNames = items
            .filter((c) => !c.type || c.type === "header")
            .map((c) => (typeof c === "string" ? c : c.name))
            .filter(Boolean);
          if (headerNames.length > 0) {
            setDbCategories(headerNames);
          }
        }
      } catch (err) {
        // Fallback gracefully to standard categories
      }
    };
    loadDbCategories();
  }, []);

  const [subscriptionPlans, setSubscriptionPlans] = useState([]);

  useEffect(() => {
    const fetchSubscriptionPlans = async () => {
      try {
        const res = await adminApi.getSubscriptionPlans();
        const list = res.data?.result || res.data?.results || res.data?.data || res.data || [];
        if (Array.isArray(list)) {
          setSubscriptionPlans(list);
          if (list.length > 0) {
            setCreateForm((prev) => ({ ...prev, subscriptionPlanId: list[0]._id || list[0].id }));
          }
        }
      } catch (err) {
        // Fallback
      }
    };
    fetchSubscriptionPlans();
  }, []);

  useEffect(() => {
    if (!isCreateModalOpen) return;
    let active = true;
    const loadRegisteredOwners = async () => {
      setLoadingRegisteredOwners(true);
      try {
        const res = await adminApi.getSellerOwners();
        const list = res.data?.results || res.data?.result || [];
        if (active && Array.isArray(list)) {
          setRegisteredOwners(list);
        }
      } catch (err) {
        if (active) {
          toast.error("Failed to load registered sellers");
        }
      } finally {
        if (active) setLoadingRegisteredOwners(false);
      }
    };
    loadRegisteredOwners();
    return () => {
      active = false;
    };
  }, [isCreateModalOpen]);

  const filteredRegisteredOwners = useMemo(() => {
    const q = ownerSearch.trim().toLowerCase();
    if (!q) return registeredOwners;
    return registeredOwners.filter((o) => {
      const fields = [
        o.name,
        o.email,
        o.phone,
        ...(Array.isArray(o.shopNames) ? o.shopNames : []),
        ...(Array.isArray(o.shopCodes) ? o.shopCodes : []),
      ];
      return fields.some((val) => String(val || "").toLowerCase().includes(q));
    });
  }, [registeredOwners, ownerSearch]);

  const selectedExistingOwner = useMemo(
    () => registeredOwners.find((o) => o.id === existingOwnerId) || null,
    [registeredOwners, existingOwnerId],
  );

  useEffect(() => {
    if (!selectedSeller) {
      setSelectedSellerDetails(null);
      return;
    }
    const fetchSellerDetails = async () => {
      setLoadingDetails(true);
      try {
        const res = await adminApi.getActiveSellerById(selectedSeller.id || selectedSeller._id);
        const data = res.data?.result || res.data?.results || res.data || null;
        setSelectedSellerDetails(data);
      } catch (err) {
        console.error("Failed to load seller details:", err);
      } finally {
        setLoadingDetails(false);
      }
    };
    fetchSellerDetails();
  }, [selectedSeller]);

  const allCategoryOptions = useMemo(() => {
    if (dbCategories && dbCategories.length > 0) {
      return Array.from(new Set(dbCategories)).filter(Boolean);
    }
    return STANDARD_CATEGORY_OPTIONS;
  }, [dbCategories]);

  useEffect(() => {
    const currentSeq = ++requestSeq.current;

    const loadSellers = async () => {
      setLoading(true);
      setError("");

      try {
        const response = await adminApi.getActiveSellers({
          q: debouncedSearch || undefined,
          category: categoryFilter !== "all" ? categoryFilter : undefined,
          owner: ownerFilter !== "all" ? ownerFilter : undefined,
          sort: sortBy,
          page,
          limit: pageSize,
        });

        if (currentSeq !== requestSeq.current) return;

        const payload = response.data?.result || {};
        const items = Array.isArray(payload.items) ? payload.items : [];
        const normalizedItems = items.map(normalizeSeller);

        setSellers(normalizedItems);
        setStats({
          ...emptyStats,
          ...payload.stats,
        });
        setCategories(
          Array.isArray(payload.filters?.categories) ? payload.filters.categories : [],
        );
        setOwners(
          Array.isArray(payload.filters?.owners) ? payload.filters.owners : [],
        );
        setTotal(safeNumber(payload.total) || normalizedItems.length);
        setTotalPages(safeNumber(payload.totalPages) || 1);
        setLastSyncAt(new Date());

        if (safeNumber(payload.totalPages) > 0 && page > payload.totalPages) {
          setPage(payload.totalPages);
        }
      } catch (err) {
        if (currentSeq !== requestSeq.current) return;
        console.error("Failed to load active sellers", err);
        const message =
          err.response?.data?.message || "Failed to load active sellers";
        setError(message);
        toast.error(message);
      } finally {
        if (currentSeq === requestSeq.current) {
          setLoading(false);
        }
      }
    };

    loadSellers();
  }, [debouncedSearch, categoryFilter, ownerFilter, sortBy, page, pageSize, refreshTick]);

  const handleReactivateOwner = async (seller) => {
    const ownerAccountId = seller?.ownerAccountId;
    if (!ownerAccountId) {
      toast.error("Owner account ID not found for this store.");
      return;
    }

    if (!window.confirm(`Reactivate seller admin account for ${seller.ownerName}? They will regain dashboard access.`)) {
      return;
    }

    setIsReactivatingOwner(true);
    try {
      await adminApi.reactivateSellerAccount(ownerAccountId);
      toast.success("Seller admin account reactivated successfully");
      setSelectedSeller(null);
      setRefreshTick((value) => value + 1);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to reactivate seller account");
    } finally {
      setIsReactivatingOwner(false);
    }
  };

  const summaryCards = useMemo(
    () => [
      {
        label: "Active Sellers",
        value: stats.totalActiveSellers.toLocaleString("en-IN"),
        icon: HiOutlineBuildingOffice2,
        color: "blue",
        note: "Verified and live",
      },
      {
        label: "Gross Revenue",
        value: currency(stats.totalRevenue),
        icon: HiOutlineArrowTrendingUp,
        color: "emerald",
        note: "Delivered order value",
      },
      {
        label: "Total Orders",
        value: stats.totalOrders.toLocaleString("en-IN"),
        icon: HiOutlineDocumentText,
        color: "amber",
        note: "Lifetime order volume",
      },
      {
        label: "New This Month",
        value: stats.newThisMonth.toLocaleString("en-IN"),
        icon: HiOutlineCalendarDays,
        color: "rose",
        note: "Recently approved",
      },
    ],
    [stats],
  );

  return (
    <div className="ds-section-spacing animate-in fade-in slide-in-from-bottom-2 duration-700 pb-16">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="ds-h1 flex items-center gap-2">
            Active Sellers
            <Badge
              variant="success"
              className="admin-tiny px-1.5 py-0 font-bold uppercase tracking-wider"
            >
              Live
            </Badge>
          </h1>
          <p className="ds-description mt-0.5">
            Review every verified seller, their performance, and current store health.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-slate-50 px-4 py-2 rounded-xl ring-1 ring-slate-100">
            <HiOutlineClock className="h-4 w-4 text-slate-500" />
            <span className="text-[10px] font-bold text-slate-600 uppercase tracking-widest">
              {lastSyncAt
                ? `Synced ${lastSyncAt.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}`
                : "Sync pending"}
            </span>
          </div>
          <button
            onClick={() => setIsCreateModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-brand-600 text-white rounded-xl text-xs font-bold shadow-md hover:bg-brand-700 transition-all"
          >
            <HiOutlinePlus className="h-4 w-4" />
            Create Seller & Shop
          </button>
          <button
            onClick={() => setRefreshTick((value) => value + 1)}
            className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold shadow-xl hover:bg-slate-800 transition-all"
          >
            <HiOutlineArrowPath className={cn("h-4 w-4", loading && "animate-spin")} />
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {summaryCards.map((card) => (
          <StatCard
            key={card.label}
            label={card.label}
            value={card.value}
            icon={card.icon}
            color={statClass[card.color]?.color}
            bg={statClass[card.color]?.bg}
            description={card.note}
          />
        ))}
      </div>

      <Card className="border-none shadow-xl ring-1 ring-slate-100 p-4 bg-white/80 backdrop-blur-xl">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <HiOutlineMagnifyingGlass className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search by shop ID, store name, owner, email, phone or location..."
              className="w-full pl-11 pr-4 py-3 bg-slate-50 border-none rounded-2xl text-xs font-semibold outline-none ring-1 ring-transparent focus:ring-primary/20"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 w-full lg:w-auto">
            <select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              className="px-4 py-3 bg-white ring-1 ring-slate-200 rounded-2xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">All categories</option>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>

            <select
              value={ownerFilter}
              onChange={(event) => setOwnerFilter(event.target.value)}
              className="px-4 py-3 bg-white ring-1 ring-slate-200 rounded-2xl text-xs font-bold text-slate-700 outline-none cursor-pointer max-w-full truncate"
              title="Filter by shop owner"
            >
              <option value="all">All shop owners</option>
              {owners.map((owner) => (
                <option key={owner.id || owner._id} value={owner.id || owner._id}>
                  {owner.name}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value)}
              className="px-4 py-3 bg-white ring-1 ring-slate-200 rounded-2xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <button
              onClick={() => setRefreshTick((value) => value + 1)}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-white ring-1 ring-slate-200 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all"
            >
              <HiOutlineFunnel className="h-4 w-4" />
              Filter
            </button>
          </div>
        </div>
      </Card>

      <Card className="border-none shadow-xl ring-1 ring-slate-100 overflow-hidden rounded-xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1180px] table-fixed text-left border-collapse">
            <colgroup>
              <col className="w-[20%]" />
              <col className="w-[17%]" />
              <col className="w-[17%]" />
              <col className="w-[15%]" />
              <col className="w-[9%]" />
              <col className="w-[11%]" />
              <col className="w-[11%]" />
            </colgroup>
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/80">
                <th className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">Store</th>
                <th className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">Shop Owner</th>
                <th className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">Inventory & Location</th>
                <th className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">Performance</th>
                <th className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap text-center">Commission</th>
                <th className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">Status</th>
                <th className="px-4 py-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="7" className="px-4 py-24 text-center">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <HiOutlineArrowPath className="h-8 w-8 text-slate-300 animate-spin" />
                      <p className="text-slate-500 font-bold text-sm">
                        Loading active sellers...
                      </p>
                    </div>
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan="7" className="px-4 py-24 text-center">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <div className="h-16 w-16 rounded-full bg-rose-50 flex items-center justify-center">
                        <HiOutlineXMark className="h-8 w-8 text-rose-400" />
                      </div>
                      <p className="text-sm font-bold text-slate-600">{error}</p>
                      <button
                        onClick={() => setRefreshTick((value) => value + 1)}
                        className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold"
                      >
                        Retry
                      </button>
                    </div>
                  </td>
                </tr>
              ) : sellers.length > 0 ? (
                sellers.map((seller) => (
                  <tr key={seller.id} className="hover:bg-slate-50/60 transition-colors">
                    {/* Store Column */}
                    <td className="px-4 py-3.5 align-top">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          onClick={() => setSelectedSeller(seller)}
                          className="relative h-10 w-10 shrink-0 rounded-xl overflow-hidden bg-slate-100 border border-slate-200/80 shadow-xs flex items-center justify-center cursor-pointer hover:ring-2 hover:ring-primary/30 transition-all mt-0.5"
                          title="View seller profile"
                        >
                          <img
                            src={getAvatarImageUrl(seller.avatar)}
                            alt={seller.shopName}
                            className="h-full w-full object-cover"
                            onError={handleAvatarImageError}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <button
                            onClick={() => setSelectedSeller(seller)}
                            className="text-sm font-semibold text-slate-900 hover:text-primary transition-colors truncate block text-left max-w-full cursor-pointer leading-tight"
                            title={seller.shopName}
                          >
                            {seller.shopName}
                          </button>
                          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                            {seller.code && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                                {seller.code}
                              </span>
                            )}
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200/60">
                              {seller.category || "General"}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200/60">
                              ★ {Number(seller.avgRating || 0).toFixed(1)}
                              {Number(seller.reviewCount || 0) > 0 && (
                                <span className="text-amber-600/70 font-normal">({seller.reviewCount})</span>
                              )}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Shop Owner Column */}
                    <td className="px-4 py-3.5 align-top">
                      <div className="space-y-1 min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate leading-tight" title={seller.ownerName || "Unnamed Owner"}>
                          {seller.ownerName || "Unnamed Owner"}
                        </p>
                        {seller.email ? (
                          <div className="flex items-center gap-1.5 text-slate-500 min-w-0">
                            <HiOutlineEnvelope className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <a
                              href={`mailto:${seller.email}`}
                              className="text-xs text-slate-600 hover:text-primary transition-colors truncate"
                              title={seller.email}
                            >
                              {seller.email}
                            </a>
                          </div>
                        ) : null}
                        {seller.phone ? (
                          <div className="flex items-center gap-1.5 text-slate-500 min-w-0">
                            <HiOutlinePhone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <a
                              href={`tel:${seller.phone}`}
                              className="text-xs text-slate-600 hover:text-primary transition-colors truncate"
                              title={seller.phone}
                            >
                              {seller.phone}
                            </a>
                          </div>
                        ) : null}
                        {!seller.email && !seller.phone && (
                          <span className="text-[11px] text-slate-400 italic">No contact details</span>
                        )}
                      </div>
                    </td>

                    {/* Inventory & Location Column */}
                    <td className="px-4 py-3.5 align-top">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-slate-800">
                          <HiOutlineDocumentText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span className="text-xs font-semibold">
                            {(seller.productCount || 0).toLocaleString("en-IN")}{" "}
                            <span className="font-normal text-slate-500 text-[11px]">products</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-500 min-w-0">
                          <HiOutlineMapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span
                            className="text-xs text-slate-600 truncate"
                            title={seller.location || "Location not set"}
                          >
                            {formatLocation(seller.location)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-400">
                          <HiOutlineCalendarDays className="h-3.5 w-3.5 shrink-0" />
                          <span className="text-[11px] text-slate-500">
                            Joined {seller.joinedDate || "N/A"}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Performance Column */}
                    <td className="px-4 py-3.5 align-top">
                      <div className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 max-w-[150px]">
                          <span className="text-xs font-semibold text-slate-800">
                            {(seller.totalOrders || 0).toLocaleString("en-IN")}{" "}
                            <span className="font-normal text-slate-500 text-[11px]">orders</span>
                          </span>
                          <span className="text-xs font-bold text-slate-900">
                            {currency(seller.totalRevenue)}
                          </span>
                        </div>
                        <div className="max-w-[150px]">
                          <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
                            <span>Fulfillment</span>
                            <span
                              className={cn(
                                "font-bold",
                                (seller.fulfillmentRate || 0) >= 80
                                  ? "text-emerald-600"
                                  : (seller.fulfillmentRate || 0) >= 40
                                  ? "text-amber-600"
                                  : "text-slate-500",
                              )}
                            >
                              {seller.fulfillmentRate || 0}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all duration-300",
                                (seller.fulfillmentRate || 0) >= 80
                                  ? "bg-emerald-500"
                                  : (seller.fulfillmentRate || 0) >= 40
                                  ? "bg-amber-500"
                                  : (seller.fulfillmentRate || 0) > 0
                                  ? "bg-rose-400"
                                  : "bg-slate-300",
                              )}
                              style={{
                                width: `${Math.min(100, Math.max(seller.fulfillmentRate || 0, 0))}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Commission Column */}
                    <td className="px-4 py-3.5 align-top text-center">
                      <div className="flex justify-center">
                        {seller.businessModel === "subscription" ? (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span
                              className="inline-flex items-center rounded-full bg-indigo-50 border border-indigo-200/70 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700"
                              title="This seller is on a subscription plan, no commission charged."
                            >
                              Subscription
                            </span>
                            <span className="text-[10px] text-slate-400 font-medium">0% fee</span>
                          </div>
                        ) : (
                          <EditableCell
                            centered
                            initialValue={seller.applyCommission ? seller.adminCommissionValue : ""}
                            prefix={seller.applyCommission && seller.adminCommissionType === "fixed" ? "₹" : undefined}
                            suffix={seller.applyCommission && seller.adminCommissionType === "fixed" ? undefined : "%"}
                            max={seller.applyCommission && seller.adminCommissionType === "fixed" ? undefined : "100"}
                            onSave={(v) => saveShopCommission(seller, v)}
                            display={
                              seller.applyCommission ? (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <span
                                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                                    title={
                                      seller.adminCommissionType === "fixed"
                                        ? `Fixed ₹${seller.adminCommissionValue} (${String(seller.adminCommissionFixedRule || "per_qty").replace("_", " ")}) - Click to edit`
                                        : `${seller.adminCommissionValue}% Custom Rate - Click to edit`
                                    }
                                  >
                                    {seller.adminCommissionType === "fixed"
                                      ? `₹${seller.adminCommissionValue}`
                                      : `${seller.adminCommissionValue}%`}
                                    <HiOutlinePencilSquare className="h-3 w-3 text-emerald-600 opacity-60 hover:opacity-100" />
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-medium">Custom</span>
                                </div>
                              ) : (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <span
                                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 border border-slate-200/80 hover:bg-slate-200 transition-colors cursor-pointer"
                                    title="No custom rate: category default rates apply. Click to customize."
                                  >
                                    Category
                                    <HiOutlinePencilSquare className="h-3 w-3 text-slate-400 opacity-60" />
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-medium">Default</span>
                                </div>
                              )
                            }
                          />
                        )}
                      </div>
                    </td>

                    {/* Status Column */}
                    <td className="px-4 py-3.5 align-top">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                            Active
                          </span>
                          {seller.ownerAccountApproved ? (
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200/60"
                              title="Owner account is approved and verified"
                            >
                              Verified
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200"
                              title={seller.ownerRejectionReason || "Owner account is restricted"}
                            >
                              {seller.ownerAccountStatus === "rejected" ? "Rejected" : "Blocked"}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          Last order:{" "}
                          <span className={cn(
                            seller.lastOrderLabel === "No orders yet" ? "text-slate-400 italic" : "text-slate-600 font-medium"
                          )}>
                            {seller.lastOrderLabel || "No orders yet"}
                          </span>
                        </p>
                      </div>
                    </td>

                    {/* Actions Column */}
                    <td className="px-4 py-3.5 align-top text-right">
                      <div className="flex items-center justify-end gap-1.5 pt-0.5">
                        <button
                          onClick={() => setSelectedSeller(seller)}
                          title="View seller profile"
                          className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-medium whitespace-nowrap transition-colors shadow-xs flex items-center gap-1 cursor-pointer"
                        >
                          <HiOutlineEye className="h-3.5 w-3.5" />
                          View
                        </button>
                        <button
                          onClick={() => navigate(`/admin/sellers/active/${seller.id}`)}
                          title="Edit shop details"
                          className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium whitespace-nowrap transition-colors shadow-xs flex items-center gap-1 cursor-pointer"
                        >
                          <HiOutlinePencilSquare className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="7" className="px-6 py-24 text-center">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <div className="h-16 w-16 bg-slate-50 rounded-full flex items-center justify-center">
                        <HiOutlineBuildingOffice2 className="h-8 w-8 text-slate-200" />
                      </div>
                      <p className="text-slate-500 font-bold text-sm">
                        No active sellers found.
                      </p>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                        Try a different search or filter.
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="mt-4">
        <Pagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          loading={loading}
        />
      </div>

      <AnimatePresence>
        {selectedSeller && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto" data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/75 backdrop-blur-md"
              onClick={() => setSelectedSeller(null)}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 24 }}
              data-lenis-prevent
              data-lenis-prevent-wheel
              data-lenis-prevent-touch
              className="relative z-10 w-full max-w-4xl bg-white rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            >
              <div className="flex items-start justify-between p-5 border-b border-slate-100">
                <div className="flex items-center gap-4">
                  <div className="h-16 w-16 rounded-2xl overflow-hidden bg-slate-100 ring-4 ring-white shadow-lg">
                    <img
                      src={getAvatarImageUrl(selectedSeller.avatar)}
                      alt={selectedSeller.shopName}
                      onError={handleAvatarImageError}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div>
                    <h3 className="text-2xl font-black text-slate-900">
                      {selectedSeller.shopName}
                    </h3>
                    <p className="text-sm font-semibold text-slate-500">
                      Owned by {selectedSeller.ownerName}
                    </p>
                    <div className="mt-2 flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                        Store Active
                      </span>
                      {selectedSeller.ownerAccountApproved ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200/60">
                          Owner Approved
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200/80">
                          Owner {selectedSeller.ownerAccountStatus === "rejected" ? "Rejected" : "Blocked"}
                        </span>
                      )}
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200/60 uppercase tracking-wide">
                        {selectedSeller.category || "General"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => navigate(`/admin/sellers/active/${selectedSeller.id}`)}
                    className="px-4 py-2.5 bg-slate-900 text-white rounded-xl text-[10px] font-bold hover:bg-slate-800 transition-all shadow-lg flex items-center gap-2"
                  >
                    <HiOutlinePencilSquare className="h-3.5 w-3.5" />
                    EDIT SHOP
                  </button>
                  <button
                    onClick={() => setSelectedSeller(null)}
                    className="p-2 hover:bg-slate-100 rounded-full transition-colors"
                  >
                    <HiOutlineXMark className="h-6 w-6 text-slate-400" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 overflow-y-auto min-h-0 custom-scrollbar">
                <div className="lg:col-span-4 bg-slate-50 p-5 border-r border-slate-100">
                  <div className="space-y-5">
                    <div className="space-y-3">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">
                        Contact
                      </p>
                      <div className="space-y-3">
                        <div className="flex items-center gap-3 text-slate-700">
                          <HiOutlineEnvelope className="h-4 w-4 text-slate-400" />
                          <span className="text-xs font-semibold break-all">
                            {selectedSeller.email || "N/A"}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-slate-700">
                          <HiOutlinePhone className="h-4 w-4 text-slate-400" />
                          <span className="text-xs font-semibold">
                            {selectedSeller.phone || "N/A"}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-slate-700">
                          <HiOutlineMapPin className="h-4 w-4 text-slate-400" />
                          <span className="text-xs font-semibold leading-relaxed">
                            {formatLocation(selectedSeller.location)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {(selectedSellerDetails?.description || selectedSeller.description) && (
                      <div className="space-y-2">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">
                          About Store
                        </p>
                        <div className="p-3.5 bg-white rounded-2xl ring-1 ring-slate-100 text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                          {selectedSellerDetails?.description || selectedSeller.description}
                        </div>
                      </div>
                    )}

                    <div className="space-y-3">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">
                        Store Health
                      </p>
                      <div className="p-4 bg-white rounded-2xl ring-1 ring-slate-100">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                          <span>Verification</span>
                          <span className="text-brand-600">Verified</span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold text-slate-600 mt-3">
                          <span>Joined</span>
                          <span>{selectedSeller.joinedDate || "N/A"}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold text-slate-600 mt-3">
                          <span>Service radius</span>
                          <span>{selectedSeller.serviceRadius || 5} km</span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold text-slate-600 mt-3">
                          <span>Store rating</span>
                          <span className="text-amber-600">
                            {Number(selectedSeller.avgRating || 0).toFixed(1)}/5
                            {Number(selectedSeller.reviewCount || 0) > 0
                              ? ` · ${selectedSeller.reviewCount} reviews`
                              : ""}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold text-slate-600 mt-3">
                          <span>Favorites</span>
                          <span>{Number(selectedSeller.favoriteCount || 0)}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold text-slate-600 mt-3">
                          <span>Last order</span>
                          <span>{selectedSeller.lastOrderLabel || "No orders yet"}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-8 p-5 bg-white">
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-6">
                    {[
                      {
                        label: "Orders",
                        value: (selectedSeller.totalOrders || 0).toLocaleString("en-IN"),
                      },
                      { label: "Revenue", value: currency(selectedSeller.totalRevenue) },
                      {
                        label: "Products",
                        value: (selectedSeller.productCount || 0).toLocaleString("en-IN"),
                      },
                      {
                        label: "Rating",
                        value: `${Number(selectedSeller.avgRating || 0).toFixed(1)}/5`,
                      },
                      {
                        label: "Delivered",
                        value: (selectedSeller.deliveredOrders || 0).toLocaleString("en-IN"),
                      },
                      {
                        label: "Pending",
                        value: (selectedSeller.pendingOrders || 0).toLocaleString("en-IN"),
                      },
                      {
                        label: "Fulfillment",
                        value: `${selectedSeller.fulfillmentRate || 0}%`,
                      },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="p-4 rounded-2xl bg-slate-50 border border-slate-100"
                      >
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                          {item.label}
                        </p>
                        <p className="text-lg font-black text-slate-900">{item.value}</p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-brand-50 border border-brand-100">
                      <p className="text-[10px] font-black text-brand-600 uppercase tracking-widest mb-1">
                        Performance
                      </p>
                      <p className="text-sm font-semibold text-slate-700 leading-relaxed">
                        {(selectedSeller.fulfillmentRate || 0)}% of the orders for this seller have been completed successfully.
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100">
                      <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">
                        Average order value
                      </p>
                      <p className="text-sm font-semibold text-slate-700 leading-relaxed">
                        {currency(selectedSeller.avgOrderValue)}
                      </p>
                    </div>
                  </div>

                  {/* Expanded Custom Details Cards */}
                  {selectedSellerDetails && (
                    <div className="mt-6 space-y-6 pt-6 border-t border-slate-100">
                      {/* Store Hierarchy & Outlets */}
                      {Array.isArray(selectedSellerDetails.stores) && selectedSellerDetails.stores.length > 0 && (
                        <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-full bg-indigo-600" />
                              Store Hierarchy & Outlets ({selectedSellerDetails.stores.length})
                            </h4>
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                              Account: {selectedSellerDetails.ownerName || "Seller"}
                            </span>
                          </div>
                          <div className="space-y-2 pt-1">
                            {selectedSellerDetails.stores.map((st) => (
                              <div
                                key={st.id}
                                className="p-3 bg-white rounded-xl border border-slate-100 flex items-center justify-between text-xs"
                              >
                                <div className="space-y-0.5 min-w-0 pr-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-slate-800 truncate">{st.shopName}</span>
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 font-semibold text-slate-600">
                                      {st.category}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-400 truncate">{st.address || st.city || "Location not set"}</p>
                                </div>
                                <div className="flex items-center gap-2 flex-shrink-0">
                                  <span className={cn(
                                    "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                    st.isActive ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
                                  )}>
                                    {st.isActive ? "Active" : "Inactive"}
                                  </span>
                                  <span className={cn(
                                    "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                    st.isVerified ? "bg-blue-50 text-blue-600" : "bg-amber-50 text-amber-600"
                                  )}>
                                    {st.isVerified ? "Verified" : "Pending"}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Row 1: Monetization Plan & Bank Settlement Details */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Plan & Monetization Model Details */}
                        <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                          <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-brand-600" />
                            Monetization Plan
                          </h4>
                          <div className="space-y-2 pt-1">
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">Business Model:</span>
                              <span className="text-slate-900 font-bold capitalize">
                                {selectedSellerDetails.businessModel || "Commission"}
                              </span>
                            </div>
                            {selectedSellerDetails.businessModel === "commission" ? (
                              <>
                                <div className="flex justify-between text-xs font-semibold">
                                  <span className="text-slate-500">Apply Commission:</span>
                                  <span className={cn("font-bold", selectedSellerDetails.applyCommission ? "text-brand-600" : "text-slate-500")}>
                                    {selectedSellerDetails.applyCommission ? "Shop-Wise Custom Rate" : "Global Categories Rate"}
                                  </span>
                                </div>
                                {selectedSellerDetails.applyCommission && (
                                  <>
                                    <div className="flex justify-between text-xs font-semibold">
                                      <span className="text-slate-500">Rate/Value:</span>
                                      <span className="text-slate-900 font-bold">
                                        {selectedSellerDetails.adminCommissionType === "fixed" ? "₹" : ""}
                                        {selectedSellerDetails.adminCommissionValue}
                                        {selectedSellerDetails.adminCommissionType === "percentage" ? "%" : ""}
                                      </span>
                                    </div>
                                    {selectedSellerDetails.adminCommissionType === "fixed" && (
                                      <div className="flex justify-between text-xs font-semibold">
                                        <span className="text-slate-500">Rule Precedence:</span>
                                        <span className="text-slate-900 font-bold capitalize">
                                          {String(selectedSellerDetails.adminCommissionFixedRule || "per_qty").replace("_", " ")}
                                        </span>
                                      </div>
                                    )}
                                  </>
                                )}
                              </>
                            ) : (
                              <div className="flex justify-between text-xs font-semibold">
                                <span className="text-slate-500">Active Subscription:</span>
                                <span className="text-slate-900 font-bold text-emerald-600">Operational (Active)</span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Settlement Bank Account Details */}
                        <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                          <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-indigo-600" />
                            Settlement Bank Details
                          </h4>
                          <div className="space-y-2 pt-1">
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">Bank Name:</span>
                              <span className="text-slate-900 font-bold">
                                {selectedSellerDetails.bankInfo?.bankName || "Not Set"}
                              </span>
                            </div>
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">Account Holder:</span>
                              <span className="text-slate-900 font-bold">
                                {selectedSellerDetails.bankInfo?.accountHolder || "Not Set"}
                              </span>
                            </div>
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">Account Number:</span>
                              <span className="text-slate-900 font-bold">
                                {selectedSellerDetails.bankInfo?.accountNo || "Not Set"}
                              </span>
                            </div>
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">IFSC Code:</span>
                              <span className="text-slate-900 font-bold uppercase">
                                {selectedSellerDetails.bankInfo?.ifsc || "Not Set"}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Row 2: KYC Documents Verification Details */}
                      <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3.5">
                        <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-emerald-600" />
                          KYC Documents & Verification Details
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {/* Aadhaar Details Card */}
                          <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between space-y-2">
                            <div>
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Aadhaar Card</span>
                              <p className="text-xs font-bold text-slate-800 mt-0.5">
                                {selectedSellerDetails.aadharNumber || "Not Provided"}
                              </p>
                            </div>
                            {selectedSellerDetails.aadharDoc && (
                              <a
                                href={selectedSellerDetails.aadharDoc}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] font-bold text-brand-600 hover:text-brand-700 underline mt-2 flex items-center gap-1 w-fit"
                              >
                                View Aadhaar Doc Document
                              </a>
                            )}
                          </div>

                          {/* PAN Details Card */}
                          <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between space-y-2">
                            <div>
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">PAN Card</span>
                              <p className="text-xs font-bold text-slate-800 uppercase mt-0.5">
                                {selectedSellerDetails.panNumber || "Not Provided"}
                              </p>
                            </div>
                            {selectedSellerDetails.panDoc && (
                              <a
                                href={selectedSellerDetails.panDoc}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] font-bold text-brand-600 hover:text-brand-700 underline mt-2 flex items-center gap-1 w-fit"
                              >
                                View PAN Doc Document
                              </a>
                            )}
                          </div>

                          {/* GST Details Card */}
                          <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between space-y-2">
                            <div>
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">GSTIN Number</span>
                              <p className="text-xs font-bold text-slate-800 uppercase mt-0.5">
                                {selectedSellerDetails.gstNumber || "Not Provided"}
                              </p>
                            </div>
                            {selectedSellerDetails.gstDoc && (
                              <a
                                href={selectedSellerDetails.gstDoc}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] font-bold text-brand-600 hover:text-brand-700 underline mt-2 flex items-center gap-1 w-fit"
                              >
                                View GST Doc Document
                              </a>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Row 3: Logistics Policy & Packaging Charges */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Logistics Policy Details */}
                        <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                          <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-amber-600" />
                            Logistics & Delivery Policy
                          </h4>
                          <div className="space-y-2 pt-1">
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">Customer Pickup:</span>
                              <span className={cn("font-bold", selectedSellerDetails.deliveryPolicy?.customerPickup ? "text-emerald-600" : "text-slate-400")}>
                                {selectedSellerDetails.deliveryPolicy?.customerPickup ? "Enabled" : "Disabled"}
                              </span>
                            </div>
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">Seller Self Delivery:</span>
                              <span className={cn("font-bold", selectedSellerDetails.deliveryPolicy?.sellerDelivery ? "text-emerald-600" : "text-slate-400")}>
                                {selectedSellerDetails.deliveryPolicy?.sellerDelivery ? "Enabled" : "Disabled"}
                              </span>
                            </div>
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">Platform Logistics:</span>
                              <span className={cn("font-bold", selectedSellerDetails.deliveryPolicy?.platformLogistics ? "text-emerald-600" : "text-slate-400")}>
                                {selectedSellerDetails.deliveryPolicy?.platformLogistics ? "Enabled" : "Disabled"}
                              </span>
                            </div>
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">Auto-Switch to Platform:</span>
                              <span className={cn("font-bold", selectedSellerDetails.deliveryPolicy?.autoSwitchToPlatform ? "text-emerald-600" : "text-slate-400")}>
                                {selectedSellerDetails.deliveryPolicy?.autoSwitchToPlatform ? "Enabled" : "Disabled"}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Packaging Charge Details */}
                        <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                          <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-rose-600" />
                            Packaging Charges
                          </h4>
                          <div className="space-y-2 pt-1">
                            <div className="flex justify-between text-xs font-semibold">
                              <span className="text-slate-500">Status:</span>
                              <span className={cn("font-bold", selectedSellerDetails.packagingChargeEnabled ? "text-emerald-600" : "text-slate-400")}>
                                {selectedSellerDetails.packagingChargeEnabled ? "Enabled" : "Disabled"}
                              </span>
                            </div>
                            {selectedSellerDetails.packagingChargeEnabled && (
                              <div className="flex justify-between text-xs font-semibold">
                                <span className="text-slate-500">Packaging Fee Amount:</span>
                                <span className="text-slate-900 font-bold">
                                  ₹{selectedSellerDetails.packagingCharge || 0}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {loadingDetails && (
                    <div className="mt-6 py-12 flex flex-col items-center justify-center gap-3 border-t border-slate-100 animate-pulse">
                      <HiOutlineArrowPath className="h-6 w-6 animate-spin text-brand-600" />
                      <span className="text-xs font-bold text-slate-500">Loading complete shop setup data...</span>
                    </div>
                  )}

                  {!selectedSeller.ownerAccountApproved && (
                    <div className="mt-6 rounded-2xl border border-rose-100 bg-rose-50 p-4">
                      <p className="text-sm font-bold text-rose-800">
                        Seller admin account is blocked
                      </p>
                      <p className="text-xs font-medium text-rose-700 mt-1 leading-relaxed">
                        This store is active, but the owner cannot access the seller dashboard.
                        {selectedSeller.ownerRejectionReason
                          ? ` Reason: ${selectedSeller.ownerRejectionReason}`
                          : ""}
                      </p>
                    </div>
                  )}

                  <div className="mt-6 flex items-center justify-end gap-3">
                    {!selectedSeller.ownerAccountApproved && selectedSeller.ownerAccountId ? (
                      <button
                        onClick={() => handleReactivateOwner(selectedSeller)}
                        disabled={isReactivatingOwner}
                        className="px-5 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 transition-all flex items-center gap-2 disabled:opacity-60"
                      >
                        <HiOutlineArrowPath className={cn("h-4 w-4", isReactivatingOwner && "animate-spin")} />
                        {isReactivatingOwner ? "Reactivating..." : "Reactivate Owner Account"}
                      </button>
                    ) : null}
                    <button
                      onClick={() => setSelectedSeller(null)}
                      className="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-200 transition-all"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create Seller & Shop Account Modal */}
      <AnimatePresence>
        {isCreateModalOpen && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-900/60 backdrop-blur-sm overflow-y-auto" data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              data-lenis-prevent
              data-lenis-prevent-wheel
              data-lenis-prevent-touch
              className="bg-white rounded-3xl shadow-2xl border border-slate-100 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 custom-scrollbar"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-6">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <HiOutlineBuildingOffice2 className="h-5 w-5 text-brand-600" />
                    {sellerMode === "existing"
                      ? "Add Shop for Registered Seller"
                      : "Create Seller Account & Setup Shop"}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {sellerMode === "existing"
                      ? "Select an already registered seller account and configure a new shop under them."
                      : "Super Admin can create a new seller account and configure their store on their behalf."}
                  </p>
                </div>
                <button
                  onClick={() => setIsCreateModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-50"
                >
                  <HiOutlineXMark className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleCreateVendorSubmit} className="space-y-6">
                {/* 1. Seller Owner Information */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 mb-3 bg-brand-50/60 px-3 py-1.5 rounded-lg inline-block">
                    1. Seller Owner Credentials & Account
                  </h4>

                  <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl mb-4">
                    <button
                      type="button"
                      onClick={() => setSellerMode("new")}
                      className={cn(
                        "py-2 px-3 rounded-lg text-xs font-bold transition-all text-center cursor-pointer",
                        sellerMode === "new"
                          ? "bg-white text-brand-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900",
                      )}
                    >
                      New Seller Account
                    </button>
                    <button
                      type="button"
                      onClick={() => setSellerMode("existing")}
                      className={cn(
                        "py-2 px-3 rounded-lg text-xs font-bold transition-all text-center cursor-pointer",
                        sellerMode === "existing"
                          ? "bg-white text-brand-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900",
                      )}
                    >
                      Existing Registered Seller
                    </button>
                  </div>

                  {sellerMode === "existing" ? (
                    <div className="space-y-3 p-4 bg-slate-50 border border-slate-200/80 rounded-2xl">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Search & Select Registered Seller <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <HiOutlineMagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                          <input
                            type="text"
                            value={ownerSearch}
                            onChange={(e) => setOwnerSearch(e.target.value)}
                            placeholder="Search by owner name, shop name, email, phone or shop ID..."
                            className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-brand-500 outline-none"
                          />
                          {ownerSearch && (
                            <button
                              type="button"
                              onClick={() => setOwnerSearch("")}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                              title="Clear search"
                            >
                              <HiOutlineXMark className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 custom-scrollbar">
                        {loadingRegisteredOwners ? (
                          <div className="px-3.5 py-4 text-xs font-medium text-slate-500 text-center">
                            Loading registered sellers...
                          </div>
                        ) : filteredRegisteredOwners.length === 0 ? (
                          <div className="px-3.5 py-4 text-xs font-medium text-slate-500 text-center">
                            No matching sellers found
                          </div>
                        ) : (
                          filteredRegisteredOwners.map((owner) => {
                            const eligible =
                              owner.isVerified &&
                              owner.applicationStatus === "approved" &&
                              owner.isActive !== false;
                            const isSelected = existingOwnerId === owner.id;
                            const shopsLabel =
                              Array.isArray(owner.shopNames) && owner.shopNames.length
                                ? owner.shopNames.join(", ")
                                : "No shops yet";
                            return (
                              <button
                                key={owner.id}
                                type="button"
                                disabled={!eligible}
                                onClick={() => setExistingOwnerId(owner.id)}
                                className={cn(
                                  "w-full px-3.5 py-2.5 text-left transition-colors flex items-start justify-between gap-2",
                                  eligible ? "cursor-pointer hover:bg-slate-50" : "opacity-55 cursor-not-allowed bg-slate-50/60",
                                  isSelected && "bg-emerald-50 hover:bg-emerald-50 ring-1 ring-inset ring-emerald-300",
                                )}
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {owner.name}
                                  </p>
                                  <p className="text-[11px] text-slate-600 truncate">
                                    {shopsLabel}
                                  </p>
                                  <p className="text-[10px] text-slate-400 truncate">
                                    {owner.email || "No email"}
                                    {owner.phone ? ` · ${owner.phone}` : ""}
                                  </p>
                                </div>
                                <div className="flex flex-col items-end gap-1 shrink-0">
                                  <Badge
                                    variant={eligible ? "success" : "warning"}
                                    className="text-[10px] font-bold"
                                  >
                                    {eligible
                                      ? `${owner.shopCount} ${owner.shopCount === 1 ? "shop" : "shops"}`
                                      : owner.applicationStatus !== "approved"
                                      ? "Pending"
                                      : "Blocked"}
                                  </Badge>
                                  {isSelected && (
                                    <span className="text-[10px] font-bold text-emerald-700">
                                      Selected
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>

                      {selectedExistingOwner && (
                        <div className="p-3 bg-white border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">
                              {selectedExistingOwner.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {selectedExistingOwner.email}
                              {selectedExistingOwner.phone ? ` · ${selectedExistingOwner.phone}` : ""}
                            </p>
                            {selectedExistingOwner.shopNames?.length > 0 && (
                              <p className="text-[10px] text-slate-500 truncate mt-0.5">
                                Existing shops: {selectedExistingOwner.shopNames.join(", ")}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Badge variant="success" className="text-[10px] font-bold">
                              {selectedExistingOwner.shopCount}{" "}
                              {selectedExistingOwner.shopCount === 1 ? "shop" : "shops"}
                            </Badge>
                            <Badge className="text-[10px] font-bold capitalize">
                              {selectedExistingOwner.businessModel || "Model unset"}
                            </Badge>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Owner Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={createForm.name}
                          onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                          placeholder="e.g. Ramesh Kumar"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Login Email <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="email"
                          required
                          value={createForm.email}
                          onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                          placeholder="seller@example.com"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Phone Number <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="tel"
                          required
                          value={createForm.phone}
                          onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                          placeholder="+91 9876543210"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Password (Optional)
                        </label>
                        <input
                          type="text"
                          value={createForm.password}
                          onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                          placeholder="Auto-generated if empty"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Shop Profile & Categories */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 mb-3 bg-brand-50/60 px-3 py-1.5 rounded-lg inline-block">
                    2. Shop Profile & Category Setup
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Shop Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={createForm.shopName}
                        onChange={(e) => setCreateForm({ ...createForm, shopName: e.target.value })}
                        placeholder="e.g. Fresh Daily Organics"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Primary Category <span className="text-rose-500">*</span>
                      </label>
                      <select
                        required
                        value={createForm.category}
                        onChange={(e) => setCreateForm({ ...createForm, category: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none cursor-pointer"
                      >
                        <option value="" disabled>Select Primary Category</option>
                        {allCategoryOptions.map((catName) => (
                          <option key={catName} value={catName}>
                            {catName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Additional Categories</label>
                      <div className="space-y-2">
                        <select
                          value=""
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) return;
                            const currentArr = createForm.categories ? createForm.categories.split(",").map(s => s.trim()).filter(Boolean) : [];
                            if (!currentArr.includes(val)) {
                              const updated = [...currentArr, val].join(", ");
                              setCreateForm({ ...createForm, categories: updated });
                            }
                          }}
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none cursor-pointer"
                        >
                          <option value="" disabled>+ Select additional category from list...</option>
                          {allCategoryOptions
                            .filter((c) => c !== createForm.category)
                            .map((catName) => (
                              <option key={catName} value={catName}>
                                + {catName}
                              </option>
                            ))}
                        </select>

                        <input
                          type="text"
                          value={createForm.categories}
                          onChange={(e) => setCreateForm({ ...createForm, categories: e.target.value })}
                          placeholder="Or type comma separated categories (e.g. Grocery, Organic Produce, Dairy)"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                        />
                      </div>
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Shop Description</label>
                      <textarea
                        rows={2}
                        value={createForm.description}
                        onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                        placeholder="Brief overview of products and store specialization"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none resize-none"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Shop Location & Address Details */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 bg-brand-50/60 px-3 py-1.5 rounded-lg inline-block">
                      3. Shop Location & Address Details
                    </h4>
                    <button
                      type="button"
                      onClick={() => setIsMapOpen(true)}
                      className="px-3.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm group cursor-pointer"
                    >
                      <HiOutlineMapPin className="h-4 w-4 text-emerald-600 group-hover:scale-110 transition-transform" />
                      <span>{createForm.lat ? "Re-pin on Google Maps" : "Pin / Auto-Search on Google Maps"}</span>
                    </button>
                  </div>

                  {createForm.lat && (
                    <div className="mb-4 p-3 bg-emerald-50/80 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <Badge variant="success" className="text-[10px] font-black uppercase tracking-wider">Pinned</Badge>
                        <span className="font-semibold text-emerald-900 truncate">
                          Lat: {createForm.lat?.toFixed(5)}, Lng: {createForm.lng?.toFixed(5)}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-emerald-700">Radius: {createForm.serviceRadius} km</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Street Address / Line 1</label>
                      <input
                        type="text"
                        value={createForm.address}
                        onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
                        placeholder="Store full street address"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Locality / Area</label>
                      <input
                        type="text"
                        value={createForm.locality}
                        onChange={(e) => setCreateForm({ ...createForm, locality: e.target.value })}
                        placeholder="e.g. Bandra West"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                      <input
                        type="text"
                        value={createForm.city}
                        onChange={(e) => setCreateForm({ ...createForm, city: e.target.value })}
                        placeholder="Mumbai, Delhi, Bangalore..."
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
                      <input
                        type="text"
                        value={createForm.state}
                        onChange={(e) => setCreateForm({ ...createForm, state: e.target.value })}
                        placeholder="Maharashtra, Delhi, Karnataka..."
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Pincode (6 digits)</label>
                      <input
                        type="text"
                        maxLength={6}
                        value={createForm.pincode}
                        onChange={(e) => setCreateForm({ ...createForm, pincode: e.target.value })}
                        placeholder="400001"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Service Radius (km)</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={createForm.serviceRadius}
                        onChange={(e) => setCreateForm({ ...createForm, serviceRadius: Number(e.target.value) })}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* 4. KYC & Verification (Aadhaar, PAN, GSTIN & Document Images) */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 mb-3 bg-brand-50/60 px-3 py-1.5 rounded-lg inline-block">
                    4. KYC & Verification (Aadhaar, PAN, GSTIN & Document Images)
                  </h4>
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {/* Aadhaar Card */}
                    <div className="p-3.5 bg-slate-50/80 border border-slate-200/80 rounded-2xl space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1">
                          Aadhaar Number (12 digits)
                        </label>
                        <input
                          type="text"
                          maxLength={12}
                          value={createForm.aadharNumber}
                          onChange={(e) => setCreateForm({ ...createForm, aadharNumber: e.target.value })}
                          placeholder="12-digit Aadhaar number"
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-brand-500 outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Aadhaar Card Document Image
                        </label>
                        {createForm.aadharDoc ? (
                          <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-white p-2 flex items-center justify-between shadow-sm">
                            <div className="flex items-center gap-2 overflow-hidden">
                              {createForm.aadharDoc.startsWith("data:image") || createForm.aadharDoc.startsWith("http") ? (
                                <img src={createForm.aadharDoc} alt="Aadhaar preview" onError={handleDocumentImageError} className="h-9 w-9 object-cover rounded-lg border border-slate-100 shrink-0" />
                              ) : (
                                <div className="h-9 w-9 bg-brand-50 text-brand-600 font-bold text-[10px] flex items-center justify-center rounded-lg shrink-0">DOC</div>
                              )}
                              <span className="text-[11px] font-semibold text-slate-700 truncate">Aadhaar Document</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setCreateForm({ ...createForm, aadharDoc: "" })}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                              title="Remove document"
                            >
                              <HiOutlineXMark className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <label className="flex items-center justify-center gap-2 p-2.5 bg-white border-2 border-dashed border-slate-200 hover:border-brand-500 rounded-xl cursor-pointer transition-colors text-center group">
                            <HiOutlineArrowUpTray className="h-4 w-4 text-slate-400 group-hover:text-brand-600 transition-colors" />
                            <span className="text-[11px] font-semibold text-slate-600 group-hover:text-brand-600">Upload Aadhaar Image/PDF</span>
                            <input
                              type="file"
                              accept="image/*,.pdf"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files[0];
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onloadend = () => {
                                    setCreateForm({ ...createForm, aadharDoc: reader.result });
                                  };
                                  reader.readAsDataURL(file);
                                }
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>

                    {/* PAN Card */}
                    <div className="p-3.5 bg-slate-50/80 border border-slate-200/80 rounded-2xl space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1">
                          PAN Number (10 chars)
                        </label>
                        <input
                          type="text"
                          maxLength={10}
                          value={createForm.panNumber}
                          onChange={(e) => setCreateForm({ ...createForm, panNumber: e.target.value.toUpperCase() })}
                          placeholder="ABCDE1234F"
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold uppercase focus:ring-2 focus:ring-brand-500 outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          PAN Card Document Image
                        </label>
                        {createForm.panDoc ? (
                          <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-white p-2 flex items-center justify-between shadow-sm">
                            <div className="flex items-center gap-2 overflow-hidden">
                              {createForm.panDoc.startsWith("data:image") || createForm.panDoc.startsWith("http") ? (
                                <img src={createForm.panDoc} alt="PAN preview" onError={handleDocumentImageError} className="h-9 w-9 object-cover rounded-lg border border-slate-100 shrink-0" />
                              ) : (
                                <div className="h-9 w-9 bg-brand-50 text-brand-600 font-bold text-[10px] flex items-center justify-center rounded-lg shrink-0">DOC</div>
                              )}
                              <span className="text-[11px] font-semibold text-slate-700 truncate">PAN Document</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setCreateForm({ ...createForm, panDoc: "" })}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                              title="Remove document"
                            >
                              <HiOutlineXMark className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <label className="flex items-center justify-center gap-2 p-2.5 bg-white border-2 border-dashed border-slate-200 hover:border-brand-500 rounded-xl cursor-pointer transition-colors text-center group">
                            <HiOutlineArrowUpTray className="h-4 w-4 text-slate-400 group-hover:text-brand-600 transition-colors" />
                            <span className="text-[11px] font-semibold text-slate-600 group-hover:text-brand-600">Upload PAN Image/PDF</span>
                            <input
                              type="file"
                              accept="image/*,.pdf"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files[0];
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onloadend = () => {
                                    setCreateForm({ ...createForm, panDoc: reader.result });
                                  };
                                  reader.readAsDataURL(file);
                                }
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>

                    {/* GSTIN Certificate */}
                    <div className="p-3.5 bg-slate-50/80 border border-slate-200/80 rounded-2xl space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1">
                          GSTIN Number (15 chars)
                        </label>
                        <input
                          type="text"
                          maxLength={15}
                          value={createForm.gstNumber}
                          onChange={(e) => setCreateForm({ ...createForm, gstNumber: e.target.value.toUpperCase() })}
                          placeholder="22AAAAA0000A1Z5"
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold uppercase focus:ring-2 focus:ring-brand-500 outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          GST Certificate Image / Doc
                        </label>
                        {createForm.gstDoc ? (
                          <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-white p-2 flex items-center justify-between shadow-sm">
                            <div className="flex items-center gap-2 overflow-hidden">
                              {createForm.gstDoc.startsWith("data:image") || createForm.gstDoc.startsWith("http") ? (
                                <img src={createForm.gstDoc} alt="GST preview" onError={handleDocumentImageError} className="h-9 w-9 object-cover rounded-lg border border-slate-100 shrink-0" />
                              ) : (
                                <div className="h-9 w-9 bg-brand-50 text-brand-600 font-bold text-[10px] flex items-center justify-center rounded-lg shrink-0">DOC</div>
                              )}
                              <span className="text-[11px] font-semibold text-slate-700 truncate">GST Document</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setCreateForm({ ...createForm, gstDoc: "" })}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                              title="Remove document"
                            >
                              <HiOutlineXMark className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <label className="flex items-center justify-center gap-2 p-2.5 bg-white border-2 border-dashed border-slate-200 hover:border-brand-500 rounded-xl cursor-pointer transition-colors text-center group">
                            <HiOutlineArrowUpTray className="h-4 w-4 text-slate-400 group-hover:text-brand-600 transition-colors" />
                            <span className="text-[11px] font-semibold text-slate-600 group-hover:text-brand-600">Upload GST Doc Image/PDF</span>
                            <input
                              type="file"
                              accept="image/*,.pdf"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files[0];
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onloadend = () => {
                                    setCreateForm({ ...createForm, gstDoc: reader.result });
                                  };
                                  reader.readAsDataURL(file);
                                }
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5. Plan & Monetization Setup (Subscription vs Shop-wise Commission) */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 mb-3 bg-brand-50/60 px-3 py-1.5 rounded-lg inline-block">
                    5. Monetization & Plan Setup (Subscription vs Commission)
                  </h4>
                  
                  <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-4">
                    {sellerMode === "existing" ? (
                      <p className="text-xs text-slate-600">
                        Account-level business model{" "}
                        <span className="font-bold text-slate-900 capitalize">
                          ({selectedExistingOwner?.businessModel || "not chosen yet"})
                        </span>{" "}
                        is preserved for this seller. You can optionally set a shop-wise commission
                        override below.
                      </p>
                    ) : (
                      /* Model Type Selector Tabs */
                      <div className="grid grid-cols-2 gap-2 bg-slate-200/60 p-1 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setCreateForm((prev) => ({ ...prev, businessModel: "commission" }))}
                          className={cn(
                            "py-2 px-3 rounded-lg text-xs font-bold transition-all text-center",
                            createForm.businessModel === "commission"
                              ? "bg-white text-brand-700 shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          )}
                        >
                          Commission Based
                        </button>
                        <button
                          type="button"
                          onClick={() => setCreateForm((prev) => ({ ...prev, businessModel: "subscription" }))}
                          className={cn(
                            "py-2 px-3 rounded-lg text-xs font-bold transition-all text-center",
                            createForm.businessModel === "subscription"
                              ? "bg-white text-brand-700 shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          )}
                        >
                          Subscription Plan
                        </button>
                      </div>
                    )}

                    {sellerMode === "existing" || createForm.businessModel === "commission" ? (
                      <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-3">
                        <div className="flex items-center justify-between">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={createForm.applyCommission}
                              onChange={(e) => setCreateForm((prev) => ({ ...prev, applyCommission: e.target.checked }))}
                              className="h-4 w-4 rounded text-brand-600 focus:ring-brand-500 border-slate-300"
                            />
                            <span className="text-xs font-bold text-slate-800">Apply Shop-wise Custom Commission Rate</span>
                          </label>
                          <span className="text-[10px] font-semibold text-slate-500">Overrides Global Defaults</span>
                        </div>

                        {createForm.applyCommission && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Commission Type</label>
                              <select
                                value={createForm.adminCommissionType}
                                onChange={(e) => setCreateForm((prev) => ({ ...prev, adminCommissionType: e.target.value }))}
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
                              >
                                <option value="percentage">Percentage (%)</option>
                                <option value="fixed">Fixed Amount (₹)</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Rate ({createForm.adminCommissionType === "percentage" ? "%" : "₹"})
                              </label>
                              <input
                                type="number"
                                min={0}
                                step={createForm.adminCommissionType === "percentage" ? 0.5 : 1}
                                value={createForm.adminCommissionValue}
                                onChange={(e) => setCreateForm((prev) => ({ ...prev, adminCommissionValue: Number(e.target.value) }))}
                                placeholder="e.g. 10"
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:ring-2 focus:ring-brand-500"
                              />
                            </div>

                            {createForm.adminCommissionType === "fixed" && (
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Rule Precedence</label>
                                <select
                                  value={createForm.adminCommissionFixedRule}
                                  onChange={(e) => setCreateForm((prev) => ({ ...prev, adminCommissionFixedRule: e.target.value }))}
                                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
                                >
                                  <option value="per_qty">Per Item Qty</option>
                                  <option value="per_order">Per Entire Order</option>
                                </select>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-2">
                        <label className="block text-xs font-bold text-slate-800 mb-1">Choose Active Subscription Plan</label>
                        <select
                          value={createForm.subscriptionPlanId}
                          onChange={(e) => setCreateForm((prev) => ({ ...prev, subscriptionPlanId: e.target.value }))}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-brand-500 outline-none cursor-pointer"
                        >
                          <option value="" disabled>-- Select Subscription Plan --</option>
                          {subscriptionPlans.map((plan) => (
                            <option key={plan._id || plan.id} value={plan._id || plan.id}>
                              {plan.name} — ₹{plan.price} / {plan.billingCycle || `${plan.durationDays} days`} ({plan.shopCount} shops, {plan.productCountPerShop} products/shop)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                {/* 5. Settlement Bank Account Details */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 mb-3 bg-brand-50/60 px-3 py-1.5 rounded-lg inline-block">
                    5. Settlement Bank Account Details
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Bank Name</label>
                      <input
                        type="text"
                        value={createForm.bankName}
                        onChange={(e) => setCreateForm({ ...createForm, bankName: e.target.value })}
                        placeholder="e.g. State Bank of India, HDFC"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Account Holder Name</label>
                      <input
                        type="text"
                        value={createForm.accountHolder}
                        onChange={(e) => setCreateForm({ ...createForm, accountHolder: e.target.value })}
                        placeholder="Name as per bank account"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Account Number</label>
                      <input
                        type="text"
                        value={createForm.accountNumber}
                        onChange={(e) => setCreateForm({ ...createForm, accountNumber: e.target.value })}
                        placeholder="Bank account number"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">IFSC Code (11 chars)</label>
                      <input
                        type="text"
                        maxLength={11}
                        value={createForm.ifsc}
                        onChange={(e) => setCreateForm({ ...createForm, ifsc: e.target.value.toUpperCase() })}
                        placeholder="SBIN0001234"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium uppercase focus:bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* 6. Logistics & Fulfillment Options */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 mb-3 bg-brand-50/60 px-3 py-1.5 rounded-lg inline-block">
                    6. Logistics & Delivery Mode Options
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createForm.deliveryPolicy.customerPickup}
                        onChange={(e) => setCreateForm({
                          ...createForm,
                          deliveryPolicy: { ...createForm.deliveryPolicy, customerPickup: e.target.checked }
                        })}
                        className="h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-800">Customer Pickup</span>
                        <p className="text-[10px] text-slate-500">Allow customers to collect orders from shop</p>
                      </div>
                    </label>

                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createForm.deliveryPolicy.sellerDelivery}
                        onChange={(e) => setCreateForm({
                          ...createForm,
                          deliveryPolicy: { ...createForm.deliveryPolicy, sellerDelivery: e.target.checked }
                        })}
                        className="h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-800">Seller Self Delivery</span>
                        <p className="text-[10px] text-slate-500">Deliver with store's own delivery riders</p>
                      </div>
                    </label>

                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createForm.deliveryPolicy.platformLogistics}
                        onChange={(e) => setCreateForm({
                          ...createForm,
                          deliveryPolicy: { ...createForm.deliveryPolicy, platformLogistics: e.target.checked }
                        })}
                        className="h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-800">Platform Logistics</span>
                        <p className="text-[10px] text-slate-500">Use platform delivery partners</p>
                      </div>
                    </label>

                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createForm.deliveryPolicy.autoSwitchToPlatform}
                        onChange={(e) => setCreateForm({
                          ...createForm,
                          deliveryPolicy: { ...createForm.deliveryPolicy, autoSwitchToPlatform: e.target.checked }
                        })}
                        className="h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-800">Auto-Switch to Platform</span>
                        <p className="text-[10px] text-slate-500">Fallback to platform if seller unavailable</p>
                      </div>
                    </label>
                  </div>
                </div>

                {/* 7. Packaging Charges */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 mb-3 bg-brand-50/60 px-3 py-1.5 rounded-lg inline-block">
                    7. Packaging Charge Options
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center bg-slate-50 p-4 rounded-2xl border border-slate-100">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Packaging Charge (₹)</label>
                      <input
                        type="number"
                        min={0}
                        value={createForm.packagingCharge}
                        onChange={(e) => setCreateForm({ ...createForm, packagingCharge: Number(e.target.value) })}
                        className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-brand-500 outline-none"
                      />
                    </div>
                    <div className="pt-4">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={createForm.packagingChargeEnabled}
                          onChange={(e) => setCreateForm({ ...createForm, packagingChargeEnabled: e.target.checked })}
                          className="h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
                        />
                        <span className="text-xs font-bold text-slate-700">Enable Packaging Charge for Customers</span>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsCreateModalOpen(false)}
                    className="px-5 py-2.5 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingVendor}
                    className="px-6 py-2.5 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl shadow-md transition-all disabled:opacity-60 flex items-center gap-2"
                  >
                    {isCreatingVendor
                      ? sellerMode === "existing"
                        ? "Adding Shop..."
                        : "Creating & Emailing..."
                      : sellerMode === "existing"
                      ? "Add Shop to Seller"
                      : "Create Seller & Send Credentials"}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {isMapOpen && (
        <MapPicker
          isOpen={isMapOpen}
          onClose={() => setIsMapOpen(false)}
          onConfirm={handleLocationSelect}
          initialLocation={
            createForm.lat ? { lat: createForm.lat, lng: createForm.lng } : null
          }
          initialRadius={createForm.serviceRadius || 5}
        />
      )}
    </div>
  );
};

export default ActiveSellers;
