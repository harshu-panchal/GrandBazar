import mongoose from "mongoose";
import Store from "../../models/store.js";
import Seller from "../../models/seller.js";
import Order from "../../models/order.js";
import Product from "../../models/product.js";
import { buildKey, getOrSet } from "../cacheService.js";
import {
  computeMapBounds,
  computeMapCenter,
  escapeRegExp,
  extractSellerCity,
  getSellerDisplayLocation,
  hasValidSellerLocation,
  matchSellerLifecycleFilter,
  normalizeRadiusKm,
  resolveSellerLifecycleStatus,
  sortActiveSellerRows,
  buildOwnerAccountFields,
} from "./shared/sellerAdminUtils.js";

export async function getSellerLocationsData({
  q = "",
  category = "all",
  city = "all",
  lifecycle = "all",
  mapLimit: rawMapLimit = "500",
  sort = "orders_desc",
  page,
  limit,
  skip,
}) {
  const normalizedLifecycle = String(lifecycle || "all").trim().toLowerCase();
  const normalizedCategory = String(category || "all").trim();
  const normalizedCity = String(city || "all").trim();
  const normalizedSort = String(sort || "orders_desc").trim().toLowerCase();
  const search = String(q || "").trim();
  const requestedMapLimit = Number(rawMapLimit);
  const mapItemLimit = Number.isFinite(requestedMapLimit)
    ? Math.min(Math.max(requestedMapLimit, 0), 2000)
    : 500;

  const filters = [];
  if (normalizedCategory && normalizedCategory !== "all") {
    filters.push({
      category: new RegExp(`^${escapeRegExp(normalizedCategory)}$`, "i"),
    });
  }

  if (search) {
    const searchRegex = new RegExp(escapeRegExp(search), "i");
    filters.push({
      $or: [
        { shopName: searchRegex },
        { address: searchRegex },
        { category: searchRegex },
      ],
    });
  }

  const baseQuery = filters.length ? { $and: filters } : {};
  const stores = await Store.find(baseQuery)
    .select(
      "_id shopName category address description location serviceRadius isActive isVerified applicationStatus reviewedAt createdAt rejectionReason ownerId",
    )
    .populate("ownerId", "name email phone")
    .lean();

  const filteredByStatus = stores.filter((store) =>
    matchSellerLifecycleFilter(store, normalizedLifecycle),
  );

  const sellersWithDerivedFields = filteredByStatus.map((store) => {
    const coords = Array.isArray(store.location?.coordinates)
      ? store.location.coordinates
      : [];
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    const locationValid = hasValidSellerLocation(store);
    const radiusKm = normalizeRadiusKm(store.serviceRadius, 5);
    const cityLabel = extractSellerCity(store);
    const owner = store.ownerId || {};

    return {
      ...store,
      id: String(store._id),
      name: owner.name || "Unnamed Owner",
      email: owner.email || "",
      phone: owner.phone || "",
      city: cityLabel,
      lifecycle: resolveSellerLifecycleStatus(store),
      hasValidLocation: locationValid,
      lat: locationValid ? lat : null,
      lng: locationValid ? lng : null,
      serviceRadiusKm: radiusKm,
      locationLabel: store.address || "Location not set",
    };
  });

  const filteredByCity = sellersWithDerivedFields.filter((seller) => {
    if (!normalizedCity || normalizedCity === "all") {
      return true;
    }

    return seller.city.toLowerCase() === normalizedCity.toLowerCase();
  });

  const sellerIds = filteredByCity.map((seller) => seller._id);
  const activeStatuses = ["pending", "confirmed", "packed", "handed_over_to_logistics", "out_for_delivery"];
  const recentWindowStart = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const ordersBySeller = sellerIds.length
    ? await Order.aggregate([
        { $match: { seller: { $in: sellerIds } } },
        {
          $group: {
            _id: "$seller",
            totalOrders: { $sum: 1 },
            activeOrders: {
              $sum: {
                $cond: [{ $in: ["$status", activeStatuses] }, 1, 0],
              },
            },
            deliveredOrders: {
              $sum: {
                $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
              },
            },
            ordersLast24h: {
              $sum: {
                $cond: [{ $gte: ["$createdAt", recentWindowStart] }, 1, 0],
              },
            },
            lastOrderAt: { $max: "$createdAt" },
          },
        },
      ])
    : [];

  const orderMap = new Map(ordersBySeller.map((row) => [String(row._id), row]));

  const rows = filteredByCity.map((seller) => {
    const orderStats = orderMap.get(String(seller._id)) || {};
    const activeOrders = Number(orderStats.activeOrders || 0);
    const totalOrders = Number(orderStats.totalOrders || 0);
    const deliveredOrders = Number(orderStats.deliveredOrders || 0);
    const ordersLast24h = Number(orderStats.ordersLast24h || 0);
    const radiusKm = normalizeRadiusKm(seller.serviceRadiusKm, 5);

    let densityScore = 1;
    if (activeOrders >= 20) {
      densityScore = 4;
    } else if (activeOrders >= 10) {
      densityScore = 3;
    } else if (activeOrders >= 5) {
      densityScore = 2;
    }

    return {
      id: seller.id,
      shopName: seller.shopName || "Unnamed Store",
      ownerName: seller.name || "Unnamed Owner",
      email: seller.email || "",
      phone: seller.phone || "",
      category: seller.category || "General",
      city: seller.city,
      lifecycle: seller.lifecycle,
      hasValidLocation: seller.hasValidLocation,
      location: {
        lat: seller.lat,
        lng: seller.lng,
        label: seller.locationLabel,
      },
      serviceRadiusKm: radiusKm,
      serviceRadiusMeters: Math.round(radiusKm * 1000),
      activeOrders,
      totalOrders,
      deliveredOrders,
      ordersLast24h,
      densityScore,
      lastOrderAt: orderStats.lastOrderAt || null,
      description: seller.description || "",
      address: seller.address || seller.locationLabel || "",
      approvedAt: seller.reviewedAt || null,
      createdAt: seller.createdAt || null,
    };
  });

  const sorters = {
    recent: (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    name_asc: (a, b) => a.shopName.localeCompare(b.shopName),
    name_desc: (a, b) => b.shopName.localeCompare(a.shopName),
    radius_desc: (a, b) => b.serviceRadiusKm - a.serviceRadiusKm,
    radius_asc: (a, b) => a.serviceRadiusKm - b.serviceRadiusKm,
    orders_desc: (a, b) => b.activeOrders - a.activeOrders,
    orders_asc: (a, b) => a.activeOrders - b.activeOrders,
    city_asc: (a, b) => a.city.localeCompare(b.city),
    city_desc: (a, b) => b.city.localeCompare(a.city),
  };
  const sortedRows = [...rows].sort(sorters[normalizedSort] || sorters.orders_desc);

  const total = sortedRows.length;
  const pagedItems = sortedRows.slice(skip, skip + limit);
  const mapItems = sortedRows.filter((row) => row.hasValidLocation).slice(0, mapItemLimit);

  const allCities = [
    ...new Set(
      sellersWithDerivedFields
        .map((row) => row.city)
        .filter(Boolean)
        .map((value) => String(value).trim()),
    ),
  ].sort((a, b) => a.localeCompare(b));

  const allCategories = [
    ...new Set(
      sellersWithDerivedFields
        .map((row) => row.category || "General")
        .filter(Boolean)
        .map((value) => String(value).trim()),
    ),
  ].sort((a, b) => a.localeCompare(b));

  const mapPoints = mapItems.map((item) => ({
    lat: item.location.lat,
    lng: item.location.lng,
  }));
  const mappedCount = rows.filter((row) => row.hasValidLocation).length;
  const radiusValues = rows
    .filter((row) => row.hasValidLocation)
    .map((row) => row.serviceRadiusKm);
  const totalActiveOrders = rows.reduce((accumulator, row) => accumulator + row.activeOrders, 0);
  const totalDeliveredOrders = rows.reduce(
    (accumulator, row) => accumulator + row.deliveredOrders,
    0,
  );

  return {
    items: pagedItems,
    mapItems,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
    stats: {
      totalSellers: rows.length,
      mappedSellers: mappedCount,
      unmappedSellers: Math.max(0, rows.length - mappedCount),
      citiesCovered: new Set(rows.map((row) => row.city).filter(Boolean)).size,
      totalActiveOrders,
      totalDeliveredOrders,
      averageRadiusKm: radiusValues.length
        ? Number(
            (
              radiusValues.reduce((accumulator, value) => accumulator + value, 0) /
              radiusValues.length
            ).toFixed(2),
          )
        : 0,
      maxRadiusKm: radiusValues.length ? Math.max(...radiusValues) : 0,
    },
    filters: {
      categories: allCategories,
      cities: allCities,
      lifecycle: ["all", "active", "pending", "rejected", "inactive", "verified", "unverified"],
    },
    map: {
      center: computeMapCenter(mapPoints),
      bounds: computeMapBounds(mapPoints),
      itemLimit: mapItemLimit,
    },
    syncedAt: new Date().toISOString(),
  };
}

export async function getActiveSellersData({
  q = "",
  category = "all",
  owner = "all",
  sort = "recent",
  page,
  limit,
  skip,
}) {
  const baseQuery = { isVerified: true, isActive: true, applicationStatus: "approved" };

  const allActiveStores = await Store.find(baseQuery)
    .select(
      "_id code shopName category categories ownerId isVerified isActive applicationStatus reviewedAt createdAt serviceRadius avgRating reviewCount favoriteCount applyCommission adminCommissionType adminCommissionValue adminCommission adminCommissionFixedRule address city state pincode location",
    )
    .populate(
      "ownerId",
      "name email phone applicationStatus isVerified isActive rejectionReason businessModel",
    )
    .sort({ createdAt: -1 })
    .lean();
  const totalActiveCount = allActiveStores.length;

  const normalizedCategory = String(category || "all").trim();
  const categoryRegex =
    normalizedCategory && normalizedCategory !== "all"
      ? new RegExp(`^${escapeRegExp(normalizedCategory)}$`, "i")
      : null;

  const normalizedOwner = String(owner || "all").trim();
  const ownerIsId = normalizedOwner !== "all" && mongoose.Types.ObjectId.isValid(normalizedOwner);
  const ownerRegex =
    normalizedOwner && normalizedOwner !== "all" && !ownerIsId
      ? new RegExp(escapeRegExp(normalizedOwner), "i")
      : null;

  const search = String(q || "").trim();
  const searchRegex = search ? new RegExp(escapeRegExp(search), "i") : null;

  const stores = allActiveStores.filter((store) => {
    const ownerDoc = store.ownerId || {};

    if (categoryRegex && !categoryRegex.test(store.category || "")) {
      return false;
    }

    if (normalizedOwner !== "all") {
      if (ownerIsId) {
        if (String(ownerDoc._id || "") !== normalizedOwner) return false;
      } else if (ownerRegex) {
        if (!ownerRegex.test(ownerDoc.name || "") && !ownerRegex.test(ownerDoc.email || "")) {
          return false;
        }
      }
    }

    if (searchRegex) {
      const matchesStore =
        searchRegex.test(store.code || "") ||
        searchRegex.test(store.shopName || "") ||
        searchRegex.test(store.address || "") ||
        searchRegex.test(store.category || "");
      const matchesOwner =
        searchRegex.test(ownerDoc.name || "") ||
        searchRegex.test(ownerDoc.email || "") ||
        searchRegex.test(ownerDoc.phone || "");
      if (!matchesStore && !matchesOwner) return false;
    }

    return true;
  });

  const canPrePaginate = sort === "recent";
  const targetStores = canPrePaginate ? stores.slice(skip, skip + limit) : stores;
  const sellerIds = targetStores.map((store) => store._id);
  const allActiveSellerIds = allActiveStores.map((store) => store._id);

  const [ordersBySeller, productsBySeller, overallOrderStats] = await Promise.all([
    sellerIds.length
      ? Order.aggregate([
          { $match: { seller: { $in: sellerIds } } },
          {
            $group: {
              _id: "$seller",
              totalOrders: { $sum: 1 },
              deliveredOrders: {
                $sum: {
                  $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
                },
              },
              pendingOrders: {
                $sum: {
                  $cond: [
                    {
                      $in: [
                        "$status",
                        ["pending", "confirmed", "packed", "handed_over_to_logistics", "out_for_delivery"],
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              totalRevenue: {
                $sum: {
                  $cond: [
                    { $eq: ["$status", "delivered"] },
                    { $ifNull: ["$pricing.total", 0] },
                    0,
                  ],
                },
              },
              lastOrderAt: { $max: "$createdAt" },
            },
          },
        ])
      : Promise.resolve([]),
    sellerIds.length
      ? Product.aggregate([
          { $match: { sellerId: { $in: sellerIds } } },
          {
            $group: {
              _id: "$sellerId",
              productCount: { $sum: 1 },
              activeProductCount: {
                $sum: {
                  $cond: [{ $eq: ["$status", "active"] }, 1, 0],
                },
              },
            },
          },
        ])
      : Promise.resolve([]),
    allActiveSellerIds.length
      ? getOrSet(
          buildKey("admin", "active_sellers_overall_stats"),
          () =>
            Order.aggregate([
              { $match: { seller: { $in: allActiveSellerIds } } },
              {
                $group: {
                  _id: null,
                  totalOrders: { $sum: 1 },
                  totalRevenue: {
                    $sum: {
                      $cond: [
                        { $eq: ["$status", "delivered"] },
                        { $ifNull: ["$pricing.total", 0] },
                        0,
                      ],
                    },
                  },
                },
              },
            ]),
          60,
        )
      : Promise.resolve([]),
  ]);

  const orderMap = new Map(ordersBySeller.map((row) => [String(row._id), row]));
  const productMap = new Map(productsBySeller.map((row) => [String(row._id), row]));

  const enrichedSellers = targetStores.map((store) => {
    const owner = store.ownerId || {};
    const orderStats = orderMap.get(String(store._id)) || {};
    const productStats = productMap.get(String(store._id)) || {};
    const totalOrders = Number(orderStats.totalOrders || 0);
    const deliveredOrders = Number(orderStats.deliveredOrders || 0);
    const pendingOrders = Number(orderStats.pendingOrders || 0);
    const totalRevenue = Number(orderStats.totalRevenue || 0);
    const activeProductCount = Number(productStats.activeProductCount || 0);
    const productCount = Number(productStats.productCount || 0);
    const fulfillmentRate = totalOrders
      ? Math.round((deliveredOrders / totalOrders) * 100)
      : 0;
    const joinedAt = store.reviewedAt || store.createdAt || new Date();

    return {
      id: String(store._id),
      _id: store._id,
      code: store.code || "",
      shopName: store.shopName || "Unnamed Store",
      ownerId: owner._id ? String(owner._id) : "",
      ownerName: owner.name || "Unnamed Owner",
      email: owner.email || "",
      phone: owner.phone || "",
      category: store.category || "General",
      status: store.isVerified && store.isActive ? "active" : "inactive",
      verificationStatus: store.isVerified ? "verified" : "unverified",
      joinedAt,
      joinedDate: new Date(joinedAt).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      lastOrderAt: orderStats.lastOrderAt || null,
      lastOrderLabel: orderStats.lastOrderAt
        ? new Date(orderStats.lastOrderAt).toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : "No orders yet",
      totalOrders,
      deliveredOrders,
      pendingOrders,
      totalRevenue,
      avgOrderValue: totalOrders ? totalRevenue / totalOrders : 0,
      fulfillmentRate,
      productCount,
      activeProductCount,
      serviceRadius: Number(store.serviceRadius || 5),
      avgRating: Number(store.avgRating || 0),
      reviewCount: Number(store.reviewCount || 0),
      favoriteCount: Number(store.favoriteCount || 0),
      // Shop-level commission override (only charged for commission-model owners).
      businessModel: owner.businessModel || "commission",
      applyCommission: store.applyCommission === true,
      adminCommissionType: store.adminCommissionType || "percentage",
      adminCommissionValue: Number(store.adminCommissionValue ?? store.adminCommission ?? 0),
      adminCommissionFixedRule: store.adminCommissionFixedRule || "per_qty",
      location: getSellerDisplayLocation(store),
      city: store.address || "Location not set",
      latitude: Array.isArray(store.location?.coordinates)
        ? store.location.coordinates[1] ?? null
        : null,
      longitude: Array.isArray(store.location?.coordinates)
        ? store.location.coordinates[0] ?? null
        : null,
      avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
        store.shopName || owner.name || owner.email || "seller",
      )}`,
      ...buildOwnerAccountFields(owner),
    };
  });

  const filteredSortedSellers = canPrePaginate
    ? enrichedSellers
    : sortActiveSellerRows(enrichedSellers, sort);
  const total = canPrePaginate ? stores.length : filteredSortedSellers.length;
  const pagedItems = canPrePaginate
    ? filteredSortedSellers
    : filteredSortedSellers.slice(skip, skip + limit);

  const totalRevenue = overallOrderStats[0]?.totalRevenue || 0;
  const totalOrders = overallOrderStats[0]?.totalOrders || 0;
  const newThisMonth = allActiveStores.filter((store) => {
    const createdAt = store.createdAt ? new Date(store.createdAt) : null;
    if (!createdAt) {
      return false;
    }

    const monthStart = new Date();
    monthStart.setHours(0, 0, 0, 0);
    monthStart.setDate(1);
    return createdAt >= monthStart;
  }).length;

  const highVolume = filteredSortedSellers.filter(
    (seller) => seller.totalOrders >= 100 || seller.totalRevenue >= 100000,
  ).length;

  const uniqueCategories = [
    ...new Set(
      allActiveStores
        .map((store) => store.category)
        .filter(Boolean)
        .map((value) => String(value).trim()),
    ),
  ].sort((a, b) => a.localeCompare(b));

  const uniqueOwnerMap = new Map();
  for (const store of allActiveStores) {
    const ownerDoc = store.ownerId;
    if (ownerDoc && ownerDoc._id) {
      const ownerIdStr = String(ownerDoc._id);
      if (!uniqueOwnerMap.has(ownerIdStr)) {
        uniqueOwnerMap.set(ownerIdStr, {
          id: ownerIdStr,
          _id: ownerIdStr,
          name: ownerDoc.name || "Unnamed Owner",
          email: ownerDoc.email || "",
          phone: ownerDoc.phone || "",
        });
      }
    }
  }
  const uniqueOwners = Array.from(uniqueOwnerMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  return {
    items: pagedItems,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
    stats: {
      totalActiveSellers: totalActiveCount,
      totalOrders,
      totalRevenue,
      newThisMonth,
      highVolume,
      averageRevenuePerSeller: totalActiveCount ? totalRevenue / totalActiveCount : 0,
      averageOrdersPerSeller: totalActiveCount ? totalOrders / totalActiveCount : 0,
    },
    filters: {
      categories: uniqueCategories,
      owners: uniqueOwners,
    },
  };
}

export async function getActiveSellerByIdData(id) {
  const normalizedId = String(id || "").trim();
  if (!normalizedId) return null;

  let store = await Store.findOne({
    _id: normalizedId,
    isVerified: true,
    applicationStatus: "approved",
  })
    .populate(
      "ownerId",
      "name email phone applicationStatus isVerified isActive rejectionReason businessModel",
    )
    .lean();

  if (!store) {
    store = await Store.findOne({
      ownerId: normalizedId,
      isVerified: true,
      applicationStatus: "approved",
    })
      .populate(
        "ownerId",
        "name email phone applicationStatus isVerified isActive rejectionReason businessModel",
      )
      .lean();
  }

  if (!store) return null;

  const storeId = store._id;
  const [orderRows, productRows] = await Promise.all([
    Order.aggregate([
      { $match: { seller: storeId } },
      {
        $group: {
          _id: "$seller",
          totalOrders: { $sum: 1 },
          deliveredOrders: {
            $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
          },
          pendingOrders: {
            $sum: {
              $cond: [
                {
                  $in: [
                    "$status",
                    ["pending", "confirmed", "packed", "handed_over_to_logistics", "out_for_delivery"],
                  ],
                },
                1,
                0,
              ],
            },
          },
          totalRevenue: {
            $sum: {
              $cond: [
                { $eq: ["$status", "delivered"] },
                { $ifNull: ["$pricing.total", 0] },
                0,
              ],
            },
          },
          lastOrderAt: { $max: "$createdAt" },
        },
      },
    ]),
    Product.aggregate([
      { $match: { sellerId: storeId } },
      {
        $group: {
          _id: "$sellerId",
          productCount: { $sum: 1 },
          activeProductCount: {
            $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] },
          },
        },
      },
    ]),
  ]);

  const owner = store.ownerId || {};
  const ownerId = owner._id || store.ownerId;
  const allSellerStores = ownerId
    ? await Store.find({ ownerId })
        .select("_id shopName category address city isActive isVerified applicationStatus serviceRadius")
        .lean()
    : [store];
  const orderStats = orderRows[0] || {};
  const productStats = productRows[0] || {};
  const totalOrders = Number(orderStats.totalOrders || 0);
  const deliveredOrders = Number(orderStats.deliveredOrders || 0);
  const totalRevenue = Number(orderStats.totalRevenue || 0);
  const joinedAt = store.reviewedAt || store.createdAt || new Date();

  return {
    id: String(store._id),
    ownerId: owner._id ? String(owner._id) : "",
    shopName: store.shopName || "Unnamed Store",
    ownerName: owner.name || "Unnamed Owner",
    email: owner.email || "",
    phone: owner.phone || "",
    category: store.category || "General",
    status: store.isVerified && store.isActive ? "active" : "inactive",
    joinedDate: new Date(joinedAt).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    location: getSellerDisplayLocation(store),
    address: store.address || "",
    description: store.description || "",
    totalOrders,
    deliveredOrders,
    totalRevenue,
    fulfillmentRate: totalOrders
      ? Math.round((deliveredOrders / totalOrders) * 100)
      : 0,
    productCount: Number(productStats.productCount || 0),
    activeProductCount: Number(productStats.activeProductCount || 0),
    serviceRadius: Number(store.serviceRadius || 5),
    avgRating: Number(store.avgRating || 0),
    reviewCount: Number(store.reviewCount || 0),
    favoriteCount: Number(store.favoriteCount || 0),
    gstNumber: store.gstNumber || "",
    aadharNumber: store.aadharNumber || "",
    panNumber: store.panNumber || "",
    aadharDoc: store.aadharDoc || store.documents?.aadhar || "",
    panDoc: store.panDoc || store.documents?.pan || "",
    gstDoc: store.gstDoc || store.documents?.gstCertificate || "",
    businessModel: owner.businessModel || "commission",
    applyCommission: store.applyCommission,
    adminCommissionType: store.adminCommissionType,
    adminCommissionValue: store.adminCommissionValue,
    adminCommissionFixedRule: store.adminCommissionFixedRule,
    deliveryPolicy: store.deliveryPolicy || {},
    packagingCharge: store.packagingCharge || 0,
    packagingChargeEnabled: store.packagingChargeEnabled || false,
    logoUrl: store.logoUrl || "",
    banners: Array.isArray(store.banners) ? store.banners : [],
    storeVideo: store.storeVideo || "",
    excludeFromAlternatives: Boolean(store.excludeFromAlternatives),
    schedulingSettings: store.schedulingSettings || {
      enabled: false,
      maxDaysAhead: 30,
      rescheduleCutoffDays: 1,
      selfLogistics: false,
      deliveryWindows: [],
    },
    bankInfo: {
      bankName: store.bankName || "",
      accountNo: store.accountNumber || "",
      ifsc: store.ifsc || "",
      accountHolder: store.accountHolder || "",
    },
    image: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
      store.shopName || owner.name || "seller",
    )}`,
    stores: allSellerStores.map((s) => ({
      id: String(s._id),
      shopName: s.shopName || "Unnamed Store",
      category: s.category || "General",
      address: s.address || "",
      city: s.city || "",
      isActive: Boolean(s.isActive),
      isVerified: Boolean(s.isVerified),
      applicationStatus: s.applicationStatus || "pending",
      serviceRadius: s.serviceRadius || 5,
    })),
    ...buildOwnerAccountFields(owner),
  };
}

export async function getSellerOptions() {
  return Store.find({ isVerified: true, isActive: true, applicationStatus: "approved" })
    .select("_id shopName category")
    .sort({ shopName: 1 })
    .lean();
}

export async function getSellerOwnerOptions() {
  const owners = await Seller.find({
    accountType: { $ne: "staff" },
    applicationStatus: { $ne: "rejected" },
    $or: [{ parentId: { $exists: false } }, { parentId: null }],
  })
    .select("_id name email phone businessModel applicationStatus isVerified isActive")
    .sort({ name: 1 })
    .lean();

  if (!owners.length) return [];

  const counts = await Store.aggregate([
    { $match: { ownerId: { $in: owners.map((o) => o._id) } } },
    {
      $group: {
        _id: "$ownerId",
        shopCount: { $sum: 1 },
        shopNames: { $push: "$shopName" },
        shopCodes: { $push: "$code" },
      },
    },
  ]);
  const storeMetaMap = new Map(counts.map((c) => [String(c._id), c]));

  return owners.map((o) => {
    const meta = storeMetaMap.get(String(o._id));
    return {
      id: String(o._id),
      name: o.name || "Unnamed Seller",
      email: o.email || "",
      phone: o.phone || "",
      businessModel: o.businessModel || null,
      applicationStatus: o.applicationStatus || (o.isVerified ? "approved" : "pending"),
      isVerified: o.isVerified === true,
      isActive: o.isActive !== false,
      shopCount: meta?.shopCount || 0,
      shopNames: Array.isArray(meta?.shopNames) ? meta.shopNames.filter(Boolean) : [],
      shopCodes: Array.isArray(meta?.shopCodes) ? meta.shopCodes.filter(Boolean) : [],
    };
  });
}
