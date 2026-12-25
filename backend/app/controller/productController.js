import mongoose from "mongoose";
import Product from "../models/product.js";
import Category from "../models/category.js";
import Store from "../models/store.js";
import CityCommission from "../models/cityCommission.js";
import { handleResponse } from "../utils/helper.js";
import { resolveEffectiveCommissionForLineItem } from "../services/finance/pricingService.js";
import { normalizeCityKey } from "../services/cityCommissionService.js";
import { slugify } from "../utils/slugify.js";
import getPagination from "../utils/pagination.js";
import {
  parseCustomerCoordinates,
  getNearbySellerIdsForCustomer,
  getNearbySellersWithDistanceForCustomer,
} from "../services/customerVisibilityService.js";
import {
  enqueueProductIndex,
  enqueueProductRemoval,
} from "../services/searchSyncService.js";
import { buildKey, getOrSet, getTTL, invalidate } from "../services/cacheService.js";
import { uploadMedia } from "../services/mediaService.js";
import { emitNotificationEvent } from "../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";
import {
  computeCustomerPriceFieldsForWrite,
  PRICE_AFFECTING_FIELDS,
} from "../services/finance/customerPriceService.js";
import {
  PRODUCT_APPROVAL_STATUS,
  getProductApprovalConfig,
  getApprovedOrLegacyFilter,
  getCustomerVisibleProductFilter,
  buildApprovalStatusFilter,
  normalizeProductModerationFields,
  sanitizeApprovalNote,
  resolveProductApprovalStatus,
} from "../services/productModerationService.js";
import { attachAdvanceBookingMetaToProducts } from "../services/preOrderCampaignService.js";
import { logSearchQuery, getTrendingSearches } from "../services/searchTrendingService.js";
import { getTrendingProducts } from "../services/trendingProductsService.js";
import {
  resolveProductAddons,
  getProductAddonMappings,
  syncProductAddonMappings,
  getSuggestedAddons,
} from "../services/productAddonService.js";
import { recordAuditLog } from "../services/auditTrailService.js";
import { getDeliveryEtaSettings, computeEtaFromDistance } from "../services/deliveryEtaService.js";
import { assertCanAddProduct, assertCanCreateFreeTierProduct } from "../services/subscriptionService.js";
import {
  normalizeProductFormPayload,
  stripAdminOnlyProductFields,
  validateProductFormPayload,
} from "../services/productFormService.js";

function buildProductListKey(queryParams) {
  const sorted = Object.keys(queryParams)
    .sort()
    .reduce((acc, k) => {
      acc[k] = String(queryParams[k] ?? "").trim().toLowerCase();
      return acc;
    }, {});
  // Same 4-decimal bucket as the nearby-seller cache, so GPS jitter reuses one entry
  // (the seller set for a bucket is already shared via that cache).
  if (sorted.lat !== undefined && sorted.lng !== undefined) {
    const lat = Number(sorted.lat);
    const lng = Number(sorted.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      sorted.lat = lat.toFixed(4);
      sorted.lng = lng.toFixed(4);
    }
  }
  return buildKey("catalog", "productList", JSON.stringify(sorted));
}

function isCustomerVisibilityRequest(req) {
  const role = String(req.user?.role || "").toLowerCase();
  // Admin and seller should not be subject to location filtering
  return !role || (role !== "admin" && role !== "seller" && role !== "delivery");
}

function normalizeProductCommissionFields(data = {}) {
  const apply =
    data.applyCommission === true || data.applyCommission === "true";
  const rawValue = Number(
    data.adminCommissionValue ?? data.adminCommission ?? 0,
  );
  const value = Number.isFinite(rawValue) ? Math.max(rawValue, 0) : 0;
  const type =
    data.adminCommissionType === "fixed" ? "fixed" : "percentage";
  const fixedRule =
    data.adminCommissionFixedRule === "per_item" ? "per_item" : "per_qty";

  return {
    applyCommission: apply,
    adminCommission: apply ? value : 0,
    adminCommissionType: type,
    adminCommissionValue: apply ? value : 0,
    adminCommissionFixedRule: fixedRule,
  };
}

function stripCommissionFields(data = {}) {
  delete data.applyCommission;
  delete data.adminCommission;
  delete data.adminCommissionType;
  delete data.adminCommissionValue;
  delete data.adminCommissionFixedRule;
}

async function enforceSellerTaxStatus(productData, storeId) {
  if (!storeId) return;
  const store = await Store.findById(storeId).select("gstNumber gstExempt").lean();
  if (!store) return;
  if (store.gstExempt === true) {
    productData.gstStatus = "exempt";
    productData.gstSlabOverride = 0;
  } else if (!String(store.gstNumber || "").trim()) {
    productData.gstStatus = "non_gst";
    productData.gstSlabOverride = 0;
  }
}

function isV2ProductForm(data = {}) {
  return data.formVersion === "v2" || data.formVersion === 2;
}

function removeTransportFields(data = {}) {
  delete data.formVersion;
  delete data.saveIntent;
  delete data.retainedGalleryImages;
}

function parseSellerIdFilters({ sellerId, sellerIds }) {
  if (typeof sellerIds === "string" && sellerIds.trim()) {
    return sellerIds
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
      .map(String);
  }

  if (sellerId) {
    return [String(sellerId)];
  }

  return [];
}

function makeProductSku(name, index = 1) {
  const prefix = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 5) || "item";
  return `${prefix}-${String(index).padStart(3, "0")}`;
}

// "" / null / undefined / invalid -> null (explicitly unset, falls back to
// category/store packaging); anything else -> a non-negative number.
// A sale price is a discount, so it has to sit below the base price. Nothing
// used to enforce this, and an inverted pair (sale 100 on a base of 80) made
// the listing card show the HIGHER figure while the cart showed the lower one.
// Rejected on write so the two can never disagree again.
function findInvertedSalePrice(data = {}, existing = null) {
  const check = (price, salePrice, label) => {
    const base = Number(price || 0);
    const sale = Number(salePrice || 0);
    if (sale > 0 && base > 0 && sale >= base) {
      return `${label} sale price (${sale}) must be lower than the price (${base})`;
    }
    return null;
  };

  const hasOwn = (key) => Object.prototype.hasOwnProperty.call(data, key);
  // An update may carry only one of the pair, so the other is read back off the
  // stored product — otherwise raising salePrice alone would skip the check.
  const resolve = (key) => (hasOwn(key) ? data[key] : existing?.[key]);

  if (hasOwn("salePrice") || hasOwn("price")) {
    const error = check(resolve("price"), resolve("salePrice"), "The");
    if (error) return error;
  }

  if (Array.isArray(data.variants)) {
    for (const variant of data.variants) {
      const name = String(variant?.name || "").trim() || "a variant";
      const error = check(variant?.price, variant?.salePrice, `The "${name}"`);
      if (error) return error;
    }
  }

  return null;
}

function normalizeOptionalNonNegativeNumber(value) {
  if (value === "" || value === null || value === undefined) return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function parseJsonIfString(value) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function normalizeUrl(value) {
  const normalized = String(value || "").trim();
  if (!/^https?:\/\//i.test(normalized)) return "";
  return normalized;
}

function parseImageList(input) {
  const candidate = parseJsonIfString(input);
  if (Array.isArray(candidate)) {
    return candidate.map((item) => normalizeUrl(item)).filter(Boolean);
  }
  if (typeof candidate === "string" && candidate.includes(",")) {
    return candidate
      .split(",")
      .map((item) => normalizeUrl(item))
      .filter(Boolean);
  }
  const single = normalizeUrl(candidate);
  return single ? [single] : [];
}

function applyMediaFields(productData, { preserveAbsent = false } = {}) {
  const hadGalleryInput = Object.prototype.hasOwnProperty.call(productData, "galleryImages") ||
    Object.prototype.hasOwnProperty.call(productData, "images");
  const explicitMainImage = normalizeUrl(productData.mainImage || productData.mainImageUrl);
  const galleryImages = parseImageList(productData.galleryImages);
  const genericImages = parseImageList(productData.images);

  const mergedGallery = [...galleryImages, ...genericImages].filter(Boolean);
  if (explicitMainImage) {
    productData.mainImage = explicitMainImage;
  } else if (mergedGallery.length > 0) {
    productData.mainImage = mergedGallery[0];
    mergedGallery.shift();
  } else {
    delete productData.mainImage;
  }

  if (mergedGallery.length > 0) {
    productData.galleryImages = mergedGallery;
  } else if (!preserveAbsent || hadGalleryInput) {
    productData.galleryImages = [];
  }
}

const RESTRICTED_MODERATION_FIELDS = [
  "approvalStatus",
  "approvalRequestedAt",
  "approvalReviewedAt",
  "approvalReviewedBy",
  "approvalNote",
  "lastSubmittedByRole",
];

function stripRestrictedModerationFields(payload = {}) {
  for (const field of RESTRICTED_MODERATION_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(payload, field)) {
      delete payload[field];
    }
  }
}

function normalizeProductDocumentModeration(product) {
  if (!product) return product;
  return normalizeProductModerationFields(product);
}

function normalizeProductListModeration(items = []) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => normalizeProductDocumentModeration(item));
}

const COMMISSION_CATEGORY_SELECT =
  "_id name applyCommission adminCommission adminCommissionType adminCommissionValue adminCommissionFixedRule enabled";
const COMMISSION_STORE_SELECT =
  "applyCommission adminCommission adminCommissionType adminCommissionValue adminCommissionFixedRule city enabled";
const COMMISSION_CITY_SELECT =
  "cityKey cityName enabled applyCommission adminCommission adminCommissionType adminCommissionValue adminCommissionFixedRule";

/**
 * Computes, for each product in the list, the same effective commission the
 * checkout pricing engine would resolve for it (product -> subcategory ->
 * shop -> city -> category -> header), so the admin product list can show
 * what will actually be charged instead of only the product's own override.
 */
async function attachEffectiveCommission(items = []) {
  if (!Array.isArray(items) || items.length === 0) return items;

  const categoryIds = Array.from(
    new Set(
      items
        .flatMap((item) => [
          item.headerId?._id || item.headerId,
          item.categoryId?._id || item.categoryId,
          item.subcategoryId?._id || item.subcategoryId,
        ])
        .filter(Boolean)
        .map(String),
    ),
  );
  const sellerIds = Array.from(
    new Set(
      items
        .map((item) => item.sellerId?._id || item.sellerId)
        .filter(Boolean)
        .map(String),
    ),
  );

  const [categories, stores] = await Promise.all([
    categoryIds.length
      ? Category.find({ _id: { $in: categoryIds } }).select(COMMISSION_CATEGORY_SELECT).lean()
      : [],
    sellerIds.length
      ? Store.find({ _id: { $in: sellerIds } }).select(COMMISSION_STORE_SELECT).lean()
      : [],
  ]);

  const categoryById = new Map(categories.map((cat) => [String(cat._id), cat]));
  const storeById = new Map(stores.map((store) => [String(store._id), store]));

  const cityKeys = Array.from(
    new Set(
      stores.map((store) => normalizeCityKey(store.city || "")).filter(Boolean),
    ),
  );
  const cityCommissions = cityKeys.length
    ? await CityCommission.find({ cityKey: { $in: cityKeys } }).select(COMMISSION_CITY_SELECT).lean()
    : [];
  const cityByKey = new Map(cityCommissions.map((doc) => [doc.cityKey, doc]));

  return items.map((item) => {
    const headerId = item.headerId?._id || item.headerId;
    const categoryId = item.categoryId?._id || item.categoryId;
    const subcategoryId = item.subcategoryId?._id || item.subcategoryId;
    const sellerId = item.sellerId?._id || item.sellerId;

    const productCategory =
      item.applyCommission === true
        ? {
            _id: item._id,
            name: item.name,
            applyCommission: true,
            adminCommissionType: item.adminCommissionType,
            adminCommissionValue: item.adminCommissionValue ?? item.adminCommission,
            adminCommissionFixedRule: item.adminCommissionFixedRule,
          }
        : null;

    const storeDoc = sellerId ? storeById.get(String(sellerId)) || null : null;
    const cityKey = storeDoc ? normalizeCityKey(storeDoc.city || "") : "";
    const cityCommission = cityKey ? cityByKey.get(cityKey) || null : null;

    const resolved = resolveEffectiveCommissionForLineItem({
      productCategory,
      subcategory: subcategoryId ? categoryById.get(String(subcategoryId)) : null,
      shopCommission: storeDoc,
      cityCommission,
      level2Category: categoryId ? categoryById.get(String(categoryId)) : null,
      headerCategory: headerId ? categoryById.get(String(headerId)) : null,
    });

    return {
      ...item,
      effectiveCommission: resolved.category
        ? {
            level: resolved.level,
            type: resolved.category.adminCommissionType || "percentage",
            value: Number(resolved.category.adminCommissionValue || 0),
          }
        : { level: null, type: "percentage", value: 0 },
    };
  });
}

function buildSellerPendingModerationUpdate() {
  return {
    approvalStatus: PRODUCT_APPROVAL_STATUS.PENDING,
    approvalRequestedAt: new Date(),
    approvalReviewedAt: null,
    approvalReviewedBy: null,
    approvalNote: "",
    lastSubmittedByRole: "seller",
  };
}

function buildSellerApprovedModerationUpdate() {
  return {
    approvalStatus: PRODUCT_APPROVAL_STATUS.APPROVED,
    approvalRequestedAt: null,
    approvalReviewedAt: null,
    approvalReviewedBy: null,
    approvalNote: "",
    lastSubmittedByRole: "seller",
  };
}

function buildAdminApprovedModerationUpdate(adminId, note = "") {
  return {
    approvalStatus: PRODUCT_APPROVAL_STATUS.APPROVED,
    approvalRequestedAt: null,
    approvalReviewedAt: new Date(),
    approvalReviewedBy: adminId || null,
    approvalNote: sanitizeApprovalNote(note),
    lastSubmittedByRole: "admin",
  };
}

function buildAdminRejectedModerationUpdate(adminId, note = "") {
  return {
    approvalStatus: PRODUCT_APPROVAL_STATUS.REJECTED,
    approvalRequestedAt: null,
    approvalReviewedAt: new Date(),
    approvalReviewedBy: adminId || null,
    approvalNote: sanitizeApprovalNote(note),
    lastSubmittedByRole: "admin",
  };
}

/* ===============================
   GET ALL PRODUCTS (Public/Admin)
================================ */
export const getProducts = async (req, res) => {
  try {
    const {
      search,
      category,
      subcategory,
      header,
      status,
      approvalStatus,
      sellerId,
      featured,
      categoryId,
      subcategoryId,
      headerId,
      categoryIds,
      sellerIds,
      sort,
      lat,
      lng,
      productIds,
      customerVisible,
    } = req.query;
    const enforceRadius = isCustomerVisibilityRequest(req);

    const query = {};
    if (search) {
      const [matchingCategories, matchingStores] = await Promise.all([
        Category.find({
          name: { $regex: search, $options: "i" }
        }).select("_id"),
        // Lets "Search products by name" also surface a store's whole
        // catalogue by typing its shop name — needed for phone orders,
        // where staff often know the store but not a specific product name.
        Store.find({
          shopName: { $regex: search, $options: "i" }
        }).select("_id"),
      ]);
      const categoryIdsMatched = matchingCategories.map(c => c._id);
      const storeIdsMatched = matchingStores.map(s => s._id);

      query.$or = [
        { name: { $regex: search, $options: "i" } },
        { brand: { $regex: search, $options: "i" } },
        { tags: { $regex: search, $options: "i" } },
        { searchSynonyms: { $regex: search, $options: "i" } },
        { "localizedNames.name": { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } }
      ];

      if (categoryIdsMatched.length > 0) {
        query.$or.push(
          { categoryId: { $in: categoryIdsMatched } },
          { subcategoryId: { $in: categoryIdsMatched } },
          { headerId: { $in: categoryIdsMatched } }
        );
      }

      if (storeIdsMatched.length > 0) {
        query.$or.push({ sellerId: { $in: storeIdsMatched } });
      }
    }

    // Support both field names for flexibility (backward compatibility)
    const finalHeaderId = header || headerId;
    const finalCategoryId = category || categoryId;
    const finalSubcategoryId = subcategory || subcategoryId;

    if (finalHeaderId && finalHeaderId !== "all") query.headerId = finalHeaderId;
    if (finalCategoryId && finalCategoryId !== "all") query.categoryId = finalCategoryId;
    if (finalSubcategoryId && finalSubcategoryId !== "all") query.subcategoryId = finalSubcategoryId;

    if (productIds) {
      const ids = productIds.split(',').map(id => id.trim()).filter(Boolean);
      if (ids.length > 0) {
        query._id = { $in: ids };
      }
    }

    const requestedSellerIds = parseSellerIdFilters({ sellerId, sellerIds });
    const coords = parseCustomerCoordinates({ lat, lng });
    const shouldApplyLocationFilter = enforceRadius || coords.valid;
    let sellerDistanceMap = new Map();
    let nearbyIdsForBooking = null; // reused by the advance-booking step so it skips a second nearby lookup
    if (enforceRadius && !coords.valid) {
      return handleResponse(
        res,
        400,
        "lat and lng are required for customer product visibility",
      );
    }
    if (shouldApplyLocationFilter) {
      const nearbySellers = await getNearbySellersWithDistanceForCustomer(
        coords.lat,
        coords.lng,
      );
      const nearbySellerIds = nearbySellers.map((entry) => entry.id);
      nearbyIdsForBooking = nearbySellerIds;
      sellerDistanceMap = new Map(
        nearbySellers.map((entry) => [entry.id, entry.distanceKm]),
      );

      if (!nearbySellerIds.length) {
        return handleResponse(res, 200, "No sellers found in your area", {
          items: [],
          page: 1,
          limit: 24,
          total: 0,
          totalPages: 1,
        });
      }

      const nearbySet = new Set(nearbySellerIds.map(String));
      const finalSellerIds = requestedSellerIds.length
        ? requestedSellerIds.filter((id) => nearbySet.has(String(id)))
        : nearbySellerIds;

      if (!finalSellerIds.length) {
        return handleResponse(res, 200, "No products available in your area", {
          items: [],
          page: 1,
          limit: 24,
          total: 0,
          totalPages: 1,
        });
      }

      query.sellerId = { $in: finalSellerIds };
    }

    if (categoryIds && typeof categoryIds === "string") {
      const ids = categoryIds
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id && id !== "all");
      if (ids.length) query.categoryId = { $in: ids };
    }
    // Multiple sellers: sellerIds=id1,id2 (or single sellerId)
    if (!query.sellerId) {
      if (sellerIds && typeof sellerIds === "string") {
        const ids = sellerIds
          .split(",")
          .map((id) => id.trim())
          .filter((id) => id && id !== "all");
        if (ids.length) query.sellerId = { $in: ids };
      } else if (sellerId) {
        query.sellerId = sellerId;
      }
    }

    if (featured !== undefined) query.isFeatured = featured === "true";

    let finalQuery = { ...query };
    if (enforceRadius) {
      finalQuery.status = "active";
      finalQuery.isPublished = { $ne: false };
      finalQuery.isCurrentlyAvailable = { $ne: false }; // Hide seller-scheduled/paused products
      if (!query._id) {
        finalQuery.isHidden = { $ne: true };
      }
      finalQuery = {
        $and: [
          finalQuery,
          {
            $or: [
              { stock: { $gt: 0 } },
              { "variants.stock": { $gt: 0 } },
            ],
          },
          getApprovedOrLegacyFilter(),
        ],
      };
    } else {
      if (status && status !== "all") {
        finalQuery.status = status;
      }
      if (approvalStatus && String(approvalStatus).trim().toLowerCase() !== "all") {
        const moderationFilter = buildApprovalStatusFilter(approvalStatus);
        if (Object.keys(moderationFilter).length > 0) {
          finalQuery = { $and: [finalQuery, moderationFilter] };
        }
      }
      if (String(customerVisible).toLowerCase() === "true") {
        finalQuery = { $and: [finalQuery, getCustomerVisibleProductFilter()] };
      }
    }

    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 24,
      maxLimit: 100,
    });

    const sortMap = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      "name-asc": { name: 1, createdAt: -1 },
      "name-desc": { name: -1, createdAt: -1 },
      // Customer-facing listing sorts by the commission-inclusive price the
      // customer actually pays, not the seller's raw entered price.
      "price-asc": { customerPrice: 1, createdAt: -1 },
      "price-desc": { customerPrice: -1, createdAt: -1 },
      "stock-asc": { stock: 1, createdAt: -1 },
      "stock-desc": { stock: -1, createdAt: -1 },
      "display-asc": { displayOrder: 1, createdAt: -1 },
      "display-desc": { displayOrder: -1, createdAt: -1 },
    };
    const defaultSort = sellerId ? "display-asc" : "newest";
    const sortQuery = sortMap[String(sort || defaultSort).toLowerCase()] || sortMap[defaultSort];

    const fetchFn = async () => {
      const [rawProducts, total, etaSettings] = await Promise.all([
        Product.find(finalQuery)
          .select(
            "name slug description sku price salePrice customerPrice customerSalePrice stock brand weight unit netQuantity barcode hsnCode foodType searchSynonyms localizedNames productDisclaimer mainImage galleryImages headerId categoryId subcategoryId sellerId status approvalStatus approvalRequestedAt approvalReviewedAt approvalReviewedBy approvalNote lastSubmittedByRole isFeatured isSignatureProduct isPreorderEligible preorderExpectedDate displayOrder variants addons packagingCharge minOrderQuantity maxOrderQuantity variableWeight gstStatus gstSlabOverride isTaxInclusive legal preparationTimeMinutes dimensions returnPolicy handlingFlags deliveryOptions relatedProducts marketingFlag createdAt",
          )
          // No .populate() — names resolved via cache-backed entityNameCache
          .sort(sortQuery)
          .skip(skip)
          .limit(limit)
          .lean(),
        Product.countDocuments(finalQuery),
        shouldApplyLocationFilter ? getDeliveryEtaSettings() : null,
      ]);

      // Collect unique category IDs (headerId, categoryId, subcategoryId) and seller IDs
      const categoryIdSet = new Set();
      const sellerIdSet = new Set();
      for (const p of rawProducts) {
        if (p.headerId) categoryIdSet.add(String(p.headerId));
        if (p.categoryId) categoryIdSet.add(String(p.categoryId));
        if (p.subcategoryId) categoryIdSet.add(String(p.subcategoryId));
        if (p.sellerId) sellerIdSet.add(String(p.sellerId));
      }

      // Resolve names in parallel via cache-backed service
      const [categoryDocs, sellerDocs] = await Promise.all([
        categoryIdSet.size
          ? Category.find({ _id: { $in: [...categoryIdSet] } }).select("name returnEligible").lean()
          : [],
        sellerIdSet.size
          ? Store.find({ _id: { $in: [...sellerIdSet] } }).select("shopName").lean()
          : [],
      ]);

      const nameMap = {};
      const categoryReturnMap = {};
      for (const c of categoryDocs) {
        nameMap[String(c._id)] = c.name ?? null;
        categoryReturnMap[String(c._id)] = c.returnEligible !== false;
      }
      for (const s of sellerDocs) nameMap[String(s._id)] = s.shopName ?? null;

      // Enrich products to match the shape previously returned by .populate()
      const products = rawProducts.map((p) => {
        const sellerKey = p.sellerId ? String(p.sellerId) : "";
        const distanceKm = sellerKey ? sellerDistanceMap.get(sellerKey) : undefined;
        return {
          ...p,
          headerId: p.headerId
            ? { _id: p.headerId, name: nameMap[String(p.headerId)] ?? null }
            : null,
          categoryId: p.categoryId
            ? {
                _id: p.categoryId,
                name: nameMap[String(p.categoryId)] ?? null,
                returnEligible: categoryReturnMap[String(p.categoryId)] !== false,
              }
            : null,
          subcategoryId: p.subcategoryId
            ? { _id: p.subcategoryId, name: nameMap[String(p.subcategoryId)] ?? null }
            : null,
          sellerId: p.sellerId
            ? { _id: p.sellerId, shopName: nameMap[String(p.sellerId)] ?? null }
            : null,
          ...(Number.isFinite(distanceKm) ? { distance: distanceKm, distanceKm } : {}),
          ...(Number.isFinite(distanceKm) && etaSettings
            ? { deliveryEta: computeEtaFromDistance(distanceKm, etaSettings) }
            : {}),
        };
      });

      return {
        items: normalizeProductListModeration(products),
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      };
    };

    const role = String(req.user?.role || "").toLowerCase();
    const shouldCache = !role || (role !== "admin" && role !== "seller");

    const result = shouldCache
      ? await getOrSet(buildProductListKey(req.query), fetchFn, getTTL("productList"))
      : await fetchFn();

    if (Array.isArray(result?.items) && role !== "admin" && role !== "seller") {
      result.items = await attachAdvanceBookingMetaToProducts(result.items, {
        lat: req.query?.lat,
        lng: req.query?.lng,
        nearbySellerIds: nearbyIdsForBooking,
      });
    }

    if (search && String(search).trim() && role !== "admin" && role !== "seller") {
      logSearchQuery({
        query: search,
        customerId: req.user?.id || null,
        resultCount: result?.total ?? 0,
      }).catch(() => {});
    }

    return handleResponse(res, 200, "Products fetched successfully", result);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET TRENDING SEARCHES
================================ */
export const getTrendingSearchesController = async (req, res) => {
  try {
    const items = await getTrendingSearches();
    return handleResponse(res, 200, "Trending searches fetched", { items });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET TRENDING PRODUCTS
================================ */
export const getTrendingProductsController = async (req, res) => {
  try {
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const enforceRadius = isCustomerVisibilityRequest(req);
    const coords = parseCustomerCoordinates(req.query || {});

    if (enforceRadius && !coords.valid) {
      return handleResponse(
        res,
        400,
        "lat and lng are required for customer product visibility",
      );
    }

    let nearbySellerIds;
    let sellerDistanceMap;
    if (coords.valid) {
      const nearbySellers = await getNearbySellersWithDistanceForCustomer(
        coords.lat,
        coords.lng,
      );
      nearbySellerIds = nearbySellers.map((entry) => entry.id);
      sellerDistanceMap = new Map(
        nearbySellers.map((entry) => [entry.id, entry.distanceKm]),
      );
      if (!nearbySellerIds.length) {
        return handleResponse(res, 200, "No sellers found in your area", { items: [] });
      }
    }

    const items = await getTrendingProducts({ limit, nearbySellerIds, sellerDistanceMap });
    return handleResponse(res, 200, "Trending products fetched", { items });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET SIMILAR PRODUCTS
================================ */
const SIMILAR_PRODUCT_FIELDS =
  "name slug price salePrice customerPrice customerSalePrice mainImage stock avgRating reviewCount headerId categoryId subcategoryId sellerId";

export const getSimilarProductsController = async (req, res) => {
  try {
    const { id } = req.params;
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const enforceRadius = isCustomerVisibilityRequest(req);

    // Product and nearby-seller lookups are independent, so they run together (was sequential).
    const coords = parseCustomerCoordinates(req.query || {});
    const [current, nearbySellerIds] = await Promise.all([
      Product.findById(id).select("categoryId subcategoryId headerId").lean(),
      enforceRadius && coords.valid
        ? getNearbySellerIdsForCustomer(coords.lat, coords.lng)
        : null,
    ]);
    if (!current) {
      return handleResponse(res, 404, "Product not found");
    }

    let sellerFilter = null;
    if (enforceRadius) {
      if (!coords.valid) {
        return handleResponse(res, 400, "lat and lng are required for customer product visibility");
      }
      if (!nearbySellerIds.length) {
        return handleResponse(res, 200, "Similar products fetched", { items: [] });
      }
      sellerFilter = { $in: nearbySellerIds };
    }

    const baseVisibility = {
      status: "active",
      isPublished: { $ne: false },
      stock: { $gt: 0 },
      ...getApprovedOrLegacyFilter(),
      ...(sellerFilter ? { sellerId: sellerFilter } : {}),
    };

    let items = [];
    if (current.subcategoryId) {
      items = await Product.find({
        _id: { $ne: id },
        subcategoryId: current.subcategoryId,
        ...baseVisibility,
      })
        .select(SIMILAR_PRODUCT_FIELDS)
        .populate("sellerId", "shopName")
        .limit(limit)
        .lean();
    }

    // Broaden to category (then header) level if the tighter match came up short.
    for (const [field, value] of [
      ["categoryId", current.categoryId],
      ["headerId", current.headerId],
    ]) {
      if (items.length >= limit || !value) continue;
      const excludeIds = [id, ...items.map((p) => p._id)];
      const more = await Product.find({
        _id: { $nin: excludeIds },
        [field]: value,
        ...baseVisibility,
      })
        .select(SIMILAR_PRODUCT_FIELDS)
        .populate("sellerId", "shopName")
        .limit(limit - items.length)
        .lean();
      items = items.concat(more);
    }

    return handleResponse(res, 200, "Similar products fetched", { items });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/**
 * Other sellers offering the same product (by shared catalogProductId).
 * Powers the "Compare prices" section on the customer product page.
 * A product without a catalogProductId (seller-original, never sourced
 * from the shared catalog) is unique by definition — returns an empty
 * list rather than guessing by name / slug (which would surface false
 * matches).
 */
export const getOtherSellersForProductController = async (req, res) => {
  try {
    const { id } = req.params;
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const enforceRadius = isCustomerVisibilityRequest(req);

    // Product and nearby-seller lookups are independent, so they run together (was sequential).
    const coords = parseCustomerCoordinates(req.query || {});
    const [current, nearbySellerIds] = await Promise.all([
      Product.findById(id).select("catalogProductId sellerId name subcategoryId categoryId").lean(),
      enforceRadius && coords.valid
        ? getNearbySellerIdsForCustomer(coords.lat, coords.lng)
        : null,
    ]);
    if (!current) return handleResponse(res, 404, "Product not found");

    let sellerFilter = null;
    if (enforceRadius) {
      if (!coords.valid) {
        return handleResponse(res, 400, "lat and lng are required for customer product visibility");
      }
      if (!nearbySellerIds.length) {
        return handleResponse(res, 200, "Other sellers fetched", { items: [] });
      }
      sellerFilter = { $in: nearbySellerIds };
    }

    const baseVisibility = {
      _id: { $ne: id },
      status: "active",
      isPublished: { $ne: false },
      stock: { $gt: 0 },
      ...getApprovedOrLegacyFilter(),
      ...(sellerFilter ? { sellerId: sellerFilter } : {}),
    };

    // Primary match: shared catalogProductId — canonical "same product"
    // identity when sellers onboard from the shared catalog.
    let items = [];
    if (current.catalogProductId) {
      items = await Product.find({
        ...baseVisibility,
        catalogProductId: current.catalogProductId,
      })
        .select(SIMILAR_PRODUCT_FIELDS)
        .populate("sellerId", "shopName city avgRating location")
        .sort({ customerSalePrice: 1, salePrice: 1 })
        .limit(limit)
        .lean();
    }

    // Fallback for products created independently by sellers (never
    // sourced from the shared catalog and thus no catalogProductId):
    // match by identical name (case-insensitive, trimmed) within the
    // same subcategory to avoid false positives across unrelated
    // categories. Excludes items already matched above.
    if (items.length < limit && current.name) {
      const alreadyMatched = new Set(items.map((p) => String(p._id)));
      const escapedName = String(current.name)
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const nameMatchQuery = {
        ...baseVisibility,
        _id: { $nin: [id, ...alreadyMatched].map((v) => v) },
        name: { $regex: `^${escapedName}$`, $options: "i" },
      };
      if (current.subcategoryId) {
        nameMatchQuery.subcategoryId = current.subcategoryId;
      } else if (current.categoryId) {
        nameMatchQuery.categoryId = current.categoryId;
      }
      const more = await Product.find(nameMatchQuery)
        .select(SIMILAR_PRODUCT_FIELDS)
        .populate("sellerId", "shopName city avgRating location")
        .sort({ customerSalePrice: 1, salePrice: 1 })
        .limit(limit - items.length)
        .lean();
      items = items.concat(more);
    }

    return handleResponse(res, 200, "Other sellers fetched", { items });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/**
 * Bulk stock-availability probe. Takes a list of cart lines and returns
 * which ones cannot currently be fulfilled — cheap enough (single Product
 * query) to run right before the customer confirms placing an order,
 * so we surface stock issues in the client toast instead of letting the
 * placement service throw mid-transaction.
 *
 * Body: { items: [{ productId, variantSku, quantity }] }
 * Response: { ok, unavailable: [{ productId, name, requested, available, reason }] }
 */
export const checkProductStockController = async (req, res) => {
  try {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const normalized = rawItems
      .map((it) => ({
        productId: String(it?.productId || it?.product || it?.id || "").trim(),
        variantSku: String(it?.variantSku || it?.variantSlot || "").trim(),
        quantity: Math.max(1, Number(it?.quantity || 1)),
      }))
      .filter((it) => it.productId);

    if (normalized.length === 0) {
      return handleResponse(res, 400, "items array is required");
    }

    const productIds = Array.from(new Set(normalized.map((it) => it.productId)));
    const products = await Product.find({ _id: { $in: productIds } })
      .select("name stock status isPublished variants")
      .lean();
    const byId = new Map(products.map((p) => [String(p._id), p]));

    const unavailable = [];
    for (const item of normalized) {
      const product = byId.get(item.productId);
      if (!product) {
        unavailable.push({
          productId: item.productId,
          name: "Unknown product",
          requested: item.quantity,
          available: 0,
          reason: "not_found",
        });
        continue;
      }
      if (product.status !== "active" || product.isPublished === false) {
        unavailable.push({
          productId: item.productId,
          name: product.name,
          requested: item.quantity,
          available: 0,
          reason: "inactive",
        });
        continue;
      }

      let available = Number(product.stock || 0);
      if (item.variantSku && Array.isArray(product.variants)) {
        const variant = product.variants.find(
          (v) => String(v.sku || "").trim() === item.variantSku ||
            String(v.name || "").trim() === item.variantSku,
        );
        if (!variant) {
          unavailable.push({
            productId: item.productId,
            name: product.name,
            requested: item.quantity,
            available: 0,
            reason: "variant_not_found",
          });
          continue;
        }
        available = Number(variant.stock || 0);
      }

      if (available < item.quantity) {
        unavailable.push({
          productId: item.productId,
          name: product.name,
          requested: item.quantity,
          available,
          reason: available <= 0 ? "out_of_stock" : "insufficient_stock",
        });
      }
    }

    return handleResponse(res, 200, "Stock checked", {
      ok: unavailable.length === 0,
      unavailable,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET SELLER PRODUCTS
================================ */
export const getSellerProducts = async (req, res) => {
  try {
    const sellerId = req.user.id;
    const { stockStatus, sort, approvalStatus, pricingStatus, customerVisible } = req.query;
    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 20,
      maxLimit: 100,
    });

    const baseSellerQuery = { sellerId };
    const query = { ...baseSellerQuery };
    if (stockStatus === "in") {
      query.stock = { $gt: 0 };
    } else if (stockStatus === "out") {
      query.stock = 0;
    }

    if (approvalStatus && String(approvalStatus).trim().toLowerCase() !== "all") {
      const approvalFilter = buildApprovalStatusFilter(approvalStatus);
      if (Object.keys(approvalFilter).length > 0) {
        Object.assign(query, approvalFilter);
      }
    }

    if (pricingStatus === "needs_pricing") {
      query.isPublished = false;
    } else if (pricingStatus === "published") {
      query.isPublished = { $ne: false };
    }

    if (String(customerVisible).toLowerCase() === "true") {
      query.$and = [getCustomerVisibleProductFilter()];
    }

    const sortMap = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      "name-asc": { name: 1, createdAt: -1 },
      "name-desc": { name: -1, createdAt: -1 },
      "price-asc": { price: 1, createdAt: -1 },
      "price-desc": { price: -1, createdAt: -1 },
      "stock-asc": { stock: 1, createdAt: -1 },
      "stock-desc": { stock: -1, createdAt: -1 },
      "display-asc": { displayOrder: 1, createdAt: -1 },
      "display-desc": { displayOrder: -1, createdAt: -1 },
    };
    const sortQuery = sortMap[String(sort || "display-asc").toLowerCase()] || sortMap["display-asc"];

    const [
      products,
      total,
      totalAll,
      activeCount,
      lowStockCount,
      outOfStockCount,
      pendingCount,
      approvedCount,
      rejectedCount,
    ] = await Promise.all([
      Product.find(query)
        .select(
          "name slug description sku price salePrice customerPrice customerSalePrice stock lowStockAlert brand weight unit netQuantity barcode hsnCode foodType searchSynonyms localizedNames productDisclaimer mainImage galleryImages headerId categoryId subcategoryId sellerId status approvalStatus approvalRequestedAt approvalReviewedAt approvalReviewedBy approvalNote lastSubmittedByRole isFeatured isSignatureProduct isPreorderEligible preorderExpectedDate displayOrder variants addons packagingCharge importSource isPublished catalogProductId minOrderQuantity maxOrderQuantity variableWeight gstStatus gstSlabOverride isTaxInclusive legal preparationTimeMinutes dimensions returnPolicy handlingFlags deliveryOptions relatedProducts marketingFlag createdAt",
        )
        .populate("headerId", "name")
        .populate("categoryId", "name")
        .populate("subcategoryId", "name")
        .populate("sellerId", "shopName")
        .populate("catalogProductId", "mainImage galleryImages name description")
        .sort(sortQuery)
        .skip(skip)
        .limit(limit)
        .lean(),
      Product.countDocuments(query),
      Product.countDocuments(baseSellerQuery),
      Product.countDocuments({ ...baseSellerQuery, status: "active" }),
      Product.countDocuments({
        ...baseSellerQuery,
        $expr: {
          $and: [
            {
              $gt: [
                {
                  $convert: {
                    input: "$stock",
                    to: "double",
                    onError: 0,
                    onNull: 0,
                  },
                },
                0,
              ],
            },
            {
              $lte: [
                {
                  $convert: {
                    input: "$stock",
                    to: "double",
                    onError: 0,
                    onNull: 0,
                  },
                },
                {
                  $let: {
                    vars: {
                      rawThreshold: {
                        $convert: {
                          input: "$lowStockAlert",
                          to: "double",
                          onError: 0,
                          onNull: 0,
                        },
                      },
                    },
                    in: {
                      $cond: [{ $gt: ["$$rawThreshold", 0] }, "$$rawThreshold", 5],
                    },
                  },
                },
              ],
            },
          ],
        },
      }),
      Product.countDocuments({ ...baseSellerQuery, stock: 0 }),
      Product.countDocuments({
        ...baseSellerQuery,
        approvalStatus: PRODUCT_APPROVAL_STATUS.PENDING,
      }),
      Product.countDocuments({
        ...baseSellerQuery,
        $and: [
          { ...baseSellerQuery },
          buildApprovalStatusFilter(PRODUCT_APPROVAL_STATUS.APPROVED),
        ],
      }),
      Product.countDocuments({
        ...baseSellerQuery,
        approvalStatus: PRODUCT_APPROVAL_STATUS.REJECTED,
      }),
    ]);

    return handleResponse(res, 200, "Seller products fetched", {
      items: normalizeProductListModeration(products),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
      summary: {
        total: totalAll,
        active: activeCount,
        lowStock: lowStockCount,
        outOfStock: outOfStockCount,
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
      },
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ESTIMATE CUSTOMER-FACING PRICE
   Seller-facing preview: given a draft price/salePrice (and optional
   variants) not yet saved, resolves the seller's own effective commission
   (subcategory → shop → city → category → header hierarchy; sellers can't
   set a per-product commission override themselves) and returns what the
   customer would pay. Never authoritative for checkout — display-only,
   same as the stored customerPrice field.
================================ */
export const estimateCustomerPrice = async (req, res) => {
  try {
    const sellerId = req.user?.id;
    if (!sellerId) {
      return handleResponse(res, 401, "Unauthorized");
    }
    const { price, salePrice, subcategoryId, categoryId, headerId, variants } = req.body || {};
    const productLike = {
      price: Number(price) || 0,
      salePrice: Number(salePrice) || 0,
      subcategoryId: subcategoryId || null,
      categoryId: categoryId || null,
      headerId: headerId || null,
      sellerId,
      applyCommission: false,
      variants: Array.isArray(variants)
        ? variants.map((v) => ({
            name: v?.name || "",
            sku: v?.sku || "",
            price: Number(v?.price) || 0,
            salePrice: Number(v?.salePrice) || 0,
            applyCommission: false,
          }))
        : [],
    };
    const result = await computeCustomerPriceFieldsForWrite(productLike);
    return handleResponse(res, 200, "Estimated customer price", result);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   CREATE PRODUCT
================================ */
export const createProduct = async (req, res) => {
  try {
    const role = String(req.user?.role || "").toLowerCase();
    const productData = { ...req.body };
    const useV2Validation = isV2ProductForm(productData);
    const saveIntent = String(productData.saveIntent || "publish").toLowerCase();
    if (useV2Validation && saveIntent === "draft") {
      productData.status = "inactive";
      productData.isPublished = false;
    } else if (useV2Validation) {
      productData.isPublished = true;
    }
    stripRestrictedModerationFields(productData);

    if (role === "admin") {
      if (!productData.sellerId || productData.sellerId === "undefined" || productData.sellerId === "null" || productData.sellerId === "") {
        delete productData.sellerId;
      }
    } else {
      productData.sellerId = req.user.id;
    }

    // No-op unless admin has switched Setting.freeTierEnforcementMode to
    // "hard" (default "soft" never blocks here — only surcharges at
    // checkout, see subscriptionService.resolveFreeTierStatus). New
    // products default to status: "active"/isPublished: true, so this is
    // the actual gate for commission-model sellers, not just the separate
    // draft-publish flow.
    try {
      await assertCanAddProduct(productData.sellerId, 1);
      await assertCanCreateFreeTierProduct(productData.sellerId);
    } catch (limitError) {
      return handleResponse(res, limitError.statusCode || 403, limitError.message);
    }

    // Handle multipart files (mainImage and galleryImages) — uploads are
    // independent local disk writes with no ordering dependency
    // between them (unlike the stock-reservation DB writes elsewhere in
    // this pass), so unlike that case Promise.all is safe here. Each
    // upload still independently catches/logs its own failure exactly as
    // before; Promise.all preserves input order in its results array, so
    // multiple galleryImages files still land in the same order.
    const files = req.files || [];
    if (files.length > 0) {
      const galleryUrls = [];
      const uploadResults = await Promise.all(
        files.map(async (file) => {
          try {
            const url = await uploadMedia(file.buffer, "products", {
              mimeType: file.mimetype,
              resourceType: "image",
            });
            return { fieldname: file.fieldname, url };
          } catch (err) {
            console.error("Media upload failed:", err);
            return null;
          }
        }),
      );
      for (const result of uploadResults) {
        if (!result) continue;
        if (result.fieldname === "mainImage") {
          productData.mainImage = result.url;
        } else if (result.fieldname === "galleryImages") {
          galleryUrls.push(result.url);
        }
      }
      if (galleryUrls.length > 0) {
        productData.galleryImages = galleryUrls;
      }
    }

    // Parse JSON fields if they come as strings from FormData
    if (typeof productData.variants === "string") {
      try {
        productData.variants = JSON.parse(productData.variants);
      } catch (e) {
        console.error("Failed to parse variants JSON:", e);
      }
    }
    if (typeof productData.tags === "string" && productData.tags.startsWith("[")) {
      try {
        productData.tags = JSON.parse(productData.tags);
      } catch (e) {
        // Not JSON, keep as is
      }
    }
    
    if (typeof productData.addons === "string") {
      try {
        productData.addons = JSON.parse(productData.addons);
      } catch (e) {
        productData.addons = [];
      }
    }

    // Per-pairing addon overrides (price/required/sort order) — admin-only,
    // stored in a separate collection (ProductAddonMapping), not on Product
    // itself, so pull it out before productData reaches Product.create.
    let addonMappingsToSync = null;
    if (Object.prototype.hasOwnProperty.call(productData, "addonMappings")) {
      const role = String(req.user?.role || "").toLowerCase();
      if (role === "admin" || role === "superadmin") {
        addonMappingsToSync = typeof productData.addonMappings === "string"
          ? parseJsonIfString(productData.addonMappings)
          : productData.addonMappings;
        if (!Array.isArray(addonMappingsToSync)) addonMappingsToSync = [];
      }
      delete productData.addonMappings;
    }

    if (!productData.name) {
      return handleResponse(res, 400, "Product name is required");
    }
    
    // Auto-generate slug
    if (!productData.slug || productData.slug.trim() === "") {
      productData.slug = slugify(productData.name);
    } else {
      productData.slug = slugify(productData.slug);
    }

    productData.description =
      typeof productData.description === "string"
        ? productData.description.trim()
        : productData.description || "";

    // Auto-generate product SKU if missing
    if (!productData.sku || String(productData.sku).trim() === "") {
      productData.sku = makeProductSku(productData.name, 1);
    }

    applyMediaFields(productData);
    Object.assign(productData, normalizeProductFormPayload(productData));

    // Handle tags if string
    if (typeof productData.tags === "string") {
      productData.tags = productData.tags.split(",").map((tag) => tag.trim());
    }

    if (productData.isSignatureProduct !== undefined) {
      productData.isSignatureProduct = String(productData.isSignatureProduct) === "true";
    }
    if (productData.isPreorderEligible !== undefined) {
      productData.isPreorderEligible = String(productData.isPreorderEligible) === "true";
    }
    if (productData.displayOrder !== undefined) {
      const order = Number(productData.displayOrder);
      productData.displayOrder = Number.isFinite(order) ? Math.max(0, Math.floor(order)) : 0;
    }
    if (Object.prototype.hasOwnProperty.call(productData, "packagingCharge")) {
      productData.packagingCharge = normalizeOptionalNonNegativeNumber(productData.packagingCharge);
    }
    if (Object.prototype.hasOwnProperty.call(productData, "productDisclaimer")) {
      productData.productDisclaimer = String(productData.productDisclaimer ?? "").trim();
      if (productData.productDisclaimer.length > 1000) {
        return handleResponse(res, 400, "Product disclaimer must be 1000 characters or fewer");
      }
    }

    if (role === "admin" || role === "superadmin") {
      Object.assign(productData, normalizeProductCommissionFields(productData));
    } else {
      stripCommissionFields(productData);
      stripAdminOnlyProductFields(productData);
    }

    // Handle variants if string (multipart/form-data sends as string)
    if (typeof productData.variants === "string") {
      try {
        productData.variants = JSON.parse(productData.variants);
      } catch (e) {
        productData.variants = [];
      }
    }

    if (Array.isArray(productData.variants)) {
      productData.variants = productData.variants.map((variant, idx) => ({
        ...variant,
        sku:
          variant?.sku && String(variant.sku).trim()
            ? variant.sku
            : makeProductSku(productData.name, idx + 1),
      }));
      // The top-level `stock` field is what gates checkout/listing visibility
      // (see stockService.js), so for variant products it must always equal
      // the sum of variant stocks rather than whatever the form submitted.
      if (productData.variants.length > 0) {
        productData.stock = productData.variants.reduce(
          (sum, v) => sum + (Number(v.stock) || 0),
          0,
        );
      }
    }

    await enforceSellerTaxStatus(productData, productData.sellerId);

    if (useV2Validation) {
      const validationErrors = validateProductFormPayload(productData, {
        draft: saveIntent === "draft" || productData.status === "inactive",
        catalog: false,
      });
      if (Object.keys(validationErrors).length > 0) {
        return handleResponse(res, 400, "Please complete the required product fields", {
          fieldErrors: validationErrors,
        });
      }
    }
    removeTransportFields(productData);

    const createSalePriceError = findInvertedSalePrice(productData);
    if (createSalePriceError) {
      return handleResponse(res, 400, createSalePriceError);
    }

    let moderationUpdate = {};
    let successMessage = "Product created successfully";

    if (role === "admin") {
      moderationUpdate = buildAdminApprovedModerationUpdate(req.user?.id || null);
    } else {
      const approvalConfig = await getProductApprovalConfig();
      if (approvalConfig.sellerCreateRequiresApproval) {
        moderationUpdate = buildSellerPendingModerationUpdate();
        successMessage = "Product submitted for admin approval";
      } else {
        moderationUpdate = buildSellerApprovedModerationUpdate();
      }
    }
    Object.assign(productData, moderationUpdate);

    try {
      Object.assign(productData, await computeCustomerPriceFieldsForWrite(productData));
    } catch (customerPriceError) {
      console.error("Failed to compute customerPrice on create (non-blocking):", customerPriceError);
    }

    const product = await Product.create(productData);

    if ((role === "admin" || role === "superadmin") && productData.applyCommission) {
      void recordAuditLog({
        actorId: req.user?.id || null,
        action: "PRODUCT_COMMISSION_CREATED",
        targetType: "Product",
        targetId: product._id,
        before: null,
        after: {
          applyCommission: product.applyCommission,
          adminCommissionType: product.adminCommissionType,
          adminCommissionValue: product.adminCommissionValue,
          adminCommissionFixedRule: product.adminCommissionFixedRule,
        },
        metadata: {
          reason: product.commissionOverrideReason || "",
          effectiveFrom: product.commissionEffectiveFrom || null,
        },
      });
    }

    if (addonMappingsToSync !== null) {
      await syncProductAddonMappings(product._id, addonMappingsToSync);
    }

    if (product && product._id) {
      // Enqueue search indexing asynchronously
      await enqueueProductIndex(product._id.toString());
      await invalidate(`cache:catalog:product:${product._id.toString()}`);
      if (role === "admin" && product.sellerId) {
        emitNotificationEvent(NOTIFICATION_EVENTS.ADMIN_PRODUCT_ADDED_FOR_SELLER, {
          sellerId: product.sellerId,
          productId: product._id,
          productName: product.name,
        });
      }
    }

    try {
      await invalidate(buildKey("catalog", "productList", "*"));
      await invalidate("cache:offersections:public:*");
    } catch (cacheErr) {
      console.error("Cache invalidation error (createProduct):", cacheErr);
    }

    return handleResponse(
      res,
      201,
      successMessage,
      normalizeProductDocumentModeration(product?.toObject?.() || product),
    );
  } catch (error) {
    console.error("Create Product Error:", error);
    if (error.code === 11000) {
      return handleResponse(res, 400, "Slug or SKU already exists");
    }
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   UPDATE PRODUCT
================================ */
export const updateProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const sellerId = req.user.id;
    const role = String(req.user.role || "").toLowerCase();
    const productData = { ...req.body };
    const useV2Validation = isV2ProductForm(productData);
    const saveIntent = String(productData.saveIntent || "publish").toLowerCase();
    if (useV2Validation && saveIntent === "draft") {
      productData.status = "inactive";
      productData.isPublished = false;
    } else if (useV2Validation && saveIntent === "publish") {
      productData.isPublished = true;
    }
    const retainedGalleryImages = parseImageList(productData.retainedGalleryImages);
    let hasExplicitGallerySelection = Object.prototype.hasOwnProperty.call(productData, "retainedGalleryImages");
    stripRestrictedModerationFields(productData);
    if (Object.prototype.hasOwnProperty.call(productData, "sellerId")) {
      delete productData.sellerId;
    }

    // Handle multipart files (mainImage and galleryImages) — see createProduct
    // above for why Promise.all is safe here (independent external uploads,
    // no shared-session/ordering dependency).
    const files = req.files || [];
    let newGalleryUrls = [];
    if (files.length > 0) {
      const uploadResults = await Promise.all(
        files.map(async (file) => {
          try {
            const url = await uploadMedia(file.buffer, "products", {
              mimeType: file.mimetype,
              resourceType: "image",
            });
            return { fieldname: file.fieldname, url };
          } catch (err) {
            console.error("Media upload failed during update:", err);
            return null;
          }
        }),
      );
      for (const result of uploadResults) {
        if (!result) continue;
        if (result.fieldname === "mainImage") {
          productData.mainImage = result.url;
        } else if (result.fieldname === "galleryImages") {
          newGalleryUrls.push(result.url);
        }
      }
    }

    // Parse JSON fields
    if (typeof productData.variants === "string") {
      try {
        productData.variants = JSON.parse(productData.variants);
      } catch (e) {
        console.error("Failed to parse variants JSON during update:", e);
      }
    }
    if (typeof productData.tags === "string" && productData.tags.startsWith("[")) {
      try {
        productData.tags = JSON.parse(productData.tags);
      } catch (e) {
        // Not JSON, keep as is
      }
    }

    if (typeof productData.addons === "string") {
      try {
        productData.addons = JSON.parse(productData.addons);
      } catch (e) {
        productData.addons = [];
      }
    }

    let addonMappingsToSync = null;
    if (Object.prototype.hasOwnProperty.call(productData, "addonMappings")) {
      if (role === "admin" || role === "superadmin") {
        addonMappingsToSync = typeof productData.addonMappings === "string"
          ? parseJsonIfString(productData.addonMappings)
          : productData.addonMappings;
        if (!Array.isArray(addonMappingsToSync)) addonMappingsToSync = [];
      }
      delete productData.addonMappings;
    }

    if (typeof productData.availability === "string") {
      try {
        productData.availability = JSON.parse(productData.availability);
      } catch (e) {
        delete productData.availability;
      }
    }
    if (productData.availability && typeof productData.availability === "object") {
      // Set via dot-path so this never clobbers `availability.pausedUntil`,
      // which is managed independently by the pause/unpause endpoints.
      const { dailyStartTime, dailyEndTime } = productData.availability;
      productData["availability.dailyStartTime"] = dailyStartTime || null;
      productData["availability.dailyEndTime"] = dailyEndTime || null;
      delete productData.availability;
    }

    // Bug #259/#260: Bidirectional sync between status, availability and hidden flags
    if (productData.isHidden === true) {
      productData.isCurrentlyAvailable = false;
      productData.status = "inactive";
    } else if (productData.isHidden === false) {
      productData.isCurrentlyAvailable = true;
      if (productData.status !== "inactive") {
        productData.status = "active";
      }
    } else if (productData.status === "inactive" || productData.isCurrentlyAvailable === false) {
      productData.isHidden = true;
      productData.isCurrentlyAvailable = false;
    } else if (productData.status === "active" || productData.isCurrentlyAvailable === true) {
      productData.isHidden = false;
      productData.isCurrentlyAvailable = true;
    }

    // Admin bypasses sellerId check
    const query = ["admin", "superadmin"].includes(role) ? { _id: id } : { _id: id, sellerId };
    const product = await Product.findOne(query);

    if (!product) {
      return handleResponse(res, 404, "Product not found or unauthorized");
    }

    // A claimed catalogue listing is a seller-owned pricing/stock snapshot,
    // but its core identity remains catalogue-authoritative. Enforce the same
    // read-only rule server-side so an older client cannot bypass the v2 UI.
    if (!["admin", "superadmin"].includes(role) && product.catalogProductId) {
      for (const field of ["name", "description", "headerId", "categoryId", "subcategoryId", "mainImage", "galleryImages"]) {
        delete productData[field];
      }
      newGalleryUrls = [];
      hasExplicitGallerySelection = false;
    }

    // Newly uploaded gallery photos are ADDED to the existing gallery, never
    // used to replace it — the edit UI only ever submits freshly-picked files,
    // so replacing here would silently delete every previously-saved photo.
    if (newGalleryUrls.length > 0) {
      productData.galleryImages = hasExplicitGallerySelection
        ? [...retainedGalleryImages, ...newGalleryUrls]
        : [...(Array.isArray(product.galleryImages) ? product.galleryImages : []), ...newGalleryUrls];
    } else if (hasExplicitGallerySelection) {
      productData.galleryImages = retainedGalleryImages;
    }

    if (productData.name) {
      if (!productData.slug || productData.slug.trim() === "") {
        productData.slug = slugify(productData.name);
      } else {
        productData.slug = slugify(productData.slug);
      }
    }

    if (productData.description !== undefined) {
      productData.description =
        typeof productData.description === "string"
          ? productData.description.trim()
          : productData.description || "";
    }

    const skuBaseName = productData.name || product.name;
    if (!productData.sku || String(productData.sku).trim() === "") {
      productData.sku = product.sku || makeProductSku(skuBaseName, 1);
    }

    applyMediaFields(productData, { preserveAbsent: true });
    Object.assign(productData, normalizeProductFormPayload(productData));

    if (typeof productData.tags === "string") {
      productData.tags = productData.tags.split(",").map((tag) => tag.trim());
    }

    if (productData.isSignatureProduct !== undefined) {
      productData.isSignatureProduct = String(productData.isSignatureProduct) === "true";
    }
    if (productData.isPreorderEligible !== undefined) {
      productData.isPreorderEligible = String(productData.isPreorderEligible) === "true";
    }
    if (productData.displayOrder !== undefined) {
      const order = Number(productData.displayOrder);
      productData.displayOrder = Number.isFinite(order) ? Math.max(0, Math.floor(order)) : 0;
    }
    if (Object.prototype.hasOwnProperty.call(productData, "packagingCharge")) {
      productData.packagingCharge = normalizeOptionalNonNegativeNumber(productData.packagingCharge);
    }
    if (Object.prototype.hasOwnProperty.call(productData, "productDisclaimer")) {
      productData.productDisclaimer = String(productData.productDisclaimer ?? "").trim();
      if (productData.productDisclaimer.length > 1000) {
        return handleResponse(res, 400, "Product disclaimer must be 1000 characters or fewer");
      }
    }

    if (role === "admin" || role === "superadmin") {
      Object.assign(productData, normalizeProductCommissionFields(productData));
    } else {
      stripCommissionFields(productData);
      stripAdminOnlyProductFields(productData);
    }

    if (typeof productData.variants === "string") {
      try {
        productData.variants = JSON.parse(productData.variants);
      } catch (e) {
        // keep existing if invalid?
      }
    }

    if (Array.isArray(productData.variants)) {
      productData.variants = productData.variants.map((variant, idx) => ({
        ...variant,
        sku:
          variant?.sku && String(variant.sku).trim()
            ? variant.sku
            : makeProductSku(skuBaseName, idx + 1),
      }));
      // Keep the top-level `stock` field (which gates checkout/listing
      // visibility, see stockService.js) in sync with the variants — it must
      // never be edited independently or it silently blocks checkout on an
      // in-stock variant while another variant is out of stock.
      if (productData.variants.length > 0) {
        productData.stock = productData.variants.reduce(
          (sum, v) => sum + (Number(v.stock) || 0),
          0,
        );
      }
    }

    await enforceSellerTaxStatus(productData, product.sellerId);

    if (useV2Validation) {
      const mergedForValidation = {
        ...product.toObject(),
        ...productData,
        variants: Array.isArray(productData.variants) ? productData.variants : product.variants,
        mainImage: productData.mainImage || product.mainImage,
      };
      const validationErrors = validateProductFormPayload(mergedForValidation, {
        draft: saveIntent === "draft" || productData.status === "inactive",
        catalog: false,
        edit: true,
      });
      if (Object.keys(validationErrors).length > 0) {
        return handleResponse(res, 400, "Please complete the required product fields", {
          fieldErrors: validationErrors,
        });
      }
    }
    removeTransportFields(productData);

    const updateSalePriceError = findInvertedSalePrice(productData, product);
    if (updateSalePriceError) {
      return handleResponse(res, 400, updateSalePriceError);
    }

    let moderationUpdate = {};
    let successMessage = "Product updated successfully";

    if (role === "admin") {
      moderationUpdate = buildAdminApprovedModerationUpdate(req.user?.id || null);
    } else {
      const approvalConfig = await getProductApprovalConfig();
      if (approvalConfig.sellerEditRequiresApproval) {
        moderationUpdate = buildSellerPendingModerationUpdate();
        successMessage = "Product changes submitted for admin approval";
      } else {
        moderationUpdate = buildSellerApprovedModerationUpdate();
      }
    }
    Object.assign(productData, moderationUpdate);

    const touchesPriceAffectingField = PRICE_AFFECTING_FIELDS.some((key) =>
      Object.prototype.hasOwnProperty.call(productData, key),
    );
    if (touchesPriceAffectingField) {
      try {
        const merged = {
          ...product.toObject(),
          ...productData,
          variants: Array.isArray(productData.variants) ? productData.variants : product.variants,
          subcategoryId: productData.subcategoryId ?? product.subcategoryId,
          sellerId: product.sellerId,
        };
        Object.assign(productData, await computeCustomerPriceFieldsForWrite(merged));
      } catch (customerPriceError) {
        console.error("Failed to recompute customerPrice on update (non-blocking):", customerPriceError);
      }
    }

    const updatedProduct = await Product.findByIdAndUpdate(
      id,
      { $set: productData },
      { new: true, runValidators: true },
    );

    const commissionKeys = [
      "applyCommission",
      "adminCommissionType",
      "adminCommissionValue",
      "adminCommissionFixedRule",
      "commissionOverrideReason",
      "commissionEffectiveFrom",
    ];
    if ((role === "admin" || role === "superadmin") && commissionKeys.some((key) => Object.prototype.hasOwnProperty.call(productData, key))) {
      void recordAuditLog({
        actorId: req.user?.id || null,
        action: "PRODUCT_COMMISSION_UPDATED",
        targetType: "Product",
        targetId: id,
        before: commissionKeys.reduce((acc, key) => ({ ...acc, [key]: product[key] }), {}),
        after: commissionKeys.reduce((acc, key) => ({ ...acc, [key]: updatedProduct?.[key] }), {}),
        metadata: { reason: productData.commissionOverrideReason || "" },
      });
    }

    if (addonMappingsToSync !== null) {
      await syncProductAddonMappings(id, addonMappingsToSync);
    }

    // Enqueue search indexing asynchronously
    await enqueueProductIndex(id);
    await invalidate(`cache:catalog:product:${id}`);

    try {
      await invalidate(buildKey("catalog", "productList", "*"));
      await invalidate("cache:offersections:public:*");
    } catch (cacheErr) {
      console.error("Cache invalidation error (updateProduct):", cacheErr);
    }

    return handleResponse(
      res,
      200,
      successMessage,
      normalizeProductDocumentModeration(updatedProduct?.toObject?.() || updatedProduct),
    );
  } catch (error) {
    console.error("Update Product Error:", error);
    if (error.name === "ValidationError") {
      return handleResponse(
        res,
        400,
        Object.values(error.errors)
          .map((e) => e.message)
          .join(", "),
      );
    }
    if (error.name === "CastError") {
      return handleResponse(res, 400, `Invalid ${error.path}: ${error.value}`);
    }
    if (error.code === 11000) {
      return handleResponse(res, 400, "Slug or SKU already exists");
    }
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN BULK UPDATE (status / commission / GST override / packaging)
   Changes only the fields present in the body, on one or many products. The
   regular PUT /products/:id is not usable for this: for admins it always
   rewrites every commission field (and re-approves the product), so a
   partial body would silently wipe commissions.
================================ */

export const bulkUpdateProductsAdmin = async (req, res) => {
  try {
    const body = req.body || {};
    const { ids } = body;
    const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

    if (!Array.isArray(ids) || ids.length === 0) {
      return handleResponse(res, 400, "Select at least one product");
    }
    if (ids.length > 100) {
      return handleResponse(res, 400, "Too many products in one request (max 100)");
    }
    const uniqueIds = [...new Set(ids.map((id) => String(id)))];
    if (uniqueIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return handleResponse(res, 400, "Invalid product ID in selection");
    }

    const set = {};

    if (has("status")) {
      if (!["active", "inactive"].includes(body.status)) {
        return handleResponse(res, 400, "Status must be active or inactive");
      }
      set.status = body.status;
    }

    if (has("applyCommission")) {
      const apply = body.applyCommission === true || body.applyCommission === "true";
      const type = body.adminCommissionType === "fixed" ? "fixed" : "percentage";
      let value = 0;
      if (apply) {
        value = Number(body.adminCommission);
        const max = type === "percentage" ? 100 : Infinity;
        if (
          body.adminCommission === undefined ||
          body.adminCommission === null ||
          body.adminCommission === "" ||
          !Number.isFinite(value) ||
          value < 0 ||
          value > max
        ) {
          return handleResponse(
            res,
            400,
            type === "percentage"
              ? "Commission must be a number between 0 and 100"
              : "Commission must be 0 or more",
          );
        }
      }
      Object.assign(set, {
        applyCommission: apply,
        adminCommission: value,
        adminCommissionValue: value,
        adminCommissionType: type,
      });
    }

    // null / "" clears the override so the product inherits again.
    if (has("gstSlabOverride")) {
      if (body.gstSlabOverride === null || body.gstSlabOverride === "") {
        set.gstSlabOverride = null;
      } else {
        const slab = Number(body.gstSlabOverride);
        if (!Number.isFinite(slab) || slab < 0 || slab > 100) {
          return handleResponse(res, 400, "GST must be a number between 0 and 100");
        }
        set.gstSlabOverride = slab;
      }
    }

    if (has("packagingCharge")) {
      if (body.packagingCharge === null || body.packagingCharge === "") {
        set.packagingCharge = null;
      } else {
        const amount = Number(body.packagingCharge);
        if (!Number.isFinite(amount) || amount < 0) {
          return handleResponse(res, 400, "Packaging charge must be 0 or more");
        }
        set.packagingCharge = amount;
      }
    }

    if (Object.keys(set).length === 0) {
      return handleResponse(res, 400, "Nothing to update");
    }

    const products = await Product.find({ _id: { $in: uniqueIds } }).lean();
    if (products.length === 0) {
      return handleResponse(res, 404, "No matching products found");
    }

    // Commission feeds the stored customerPrice, so recompute it per product
    // exactly like updateProduct does. Chunked to keep DB load bounded.
    const touchesPrice = PRICE_AFFECTING_FIELDS.some((key) =>
      Object.prototype.hasOwnProperty.call(set, key),
    );
    let modified = 0;
    for (let i = 0; i < products.length; i += 10) {
      const chunk = products.slice(i, i + 10);
      const results = await Promise.all(
        chunk.map(async (product) => {
          const update = { ...set };
          if (touchesPrice) {
            try {
              Object.assign(
                update,
                await computeCustomerPriceFieldsForWrite({ ...product, ...set }),
              );
            } catch (priceError) {
              console.error("Failed to recompute customerPrice on bulk update (non-blocking):", priceError);
            }
          }
          const res1 = await Product.updateOne({ _id: product._id }, { $set: update });
          return res1.modifiedCount ?? res1.nModified ?? 0;
        }),
      );
      modified += results.reduce((sum, n) => sum + n, 0);
    }

    await Promise.all(
      products.map(async (product) => {
        const id = String(product._id);
        try {
          await enqueueProductIndex(id);
          await invalidate(`cache:catalog:product:${id}`);
        } catch (syncError) {
          console.error("Bulk product update sync error:", syncError);
        }
      }),
    );
    try {
      await invalidate(buildKey("catalog", "productList", "*"));
      await invalidate("cache:offersections:public:*");
    } catch (cacheErr) {
      console.error("Cache invalidation error (bulkUpdateProductsAdmin):", cacheErr);
    }

    return handleResponse(res, 200, "Products updated", {
      matched: products.length,
      modified,
    });
  } catch (error) {
    console.error("Bulk Update Products Error:", error);
    return handleResponse(res, 500, `Bulk product update failed: ${error.message}`);
  }
};

/* ===============================
   DELETE PRODUCT
================================ */
export const deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const sellerId = req.user.id;
    const role = req.user.role;

    const query = role === "admin" ? { _id: id } : { _id: id, sellerId };
    const product = await Product.findOneAndDelete(query);

    if (!product) {
      return handleResponse(res, 404, "Product not found or unauthorized");
    }
    
    // Enqueue search index removal asynchronously
    await enqueueProductRemoval(id);
    await invalidate(`cache:catalog:product:${id}`);

    try {
      await invalidate(buildKey("catalog", "productList", "*"));
      await invalidate("cache:offersections:public:*");
    } catch (cacheErr) {
      console.error("Cache invalidation error (deleteProduct):", cacheErr);
    }

    return handleResponse(res, 200, "Product deleted successfully");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET SINGLE PRODUCT
================================ */
export const getProductById = async (req, res) => {
  try {
    const { id } = req.params;
    const enforceRadius = isCustomerVisibilityRequest(req);

    let nearbySellerSet = null;
    const coords = parseCustomerCoordinates(req.query || {});
    // A customer opening a shared product link cold (fresh session, before
    // LocationContext has resolved GPS) has no lat/lng yet. Don't conflate
    // "we don't know your location" with "this product isn't available" —
    // still fetch and return the product below; only the serviceability
    // check (nearbySellerSet) is skipped without coordinates.
    const nearbyIdsPromise =
      enforceRadius && coords.valid
        ? getNearbySellerIdsForCustomer(coords.lat, coords.lng)
        : Promise.resolve(null);

    const cacheKey = buildKey("catalog", "product", id);
    // Product and nearby-seller lookups are independent, so they run together (was sequential).
    const [product, nearbyIds] = await Promise.all([
      getOrSet(
      cacheKey,
      async () =>
        Product.findById(id)
          .select(
            "name slug description sku price salePrice customerPrice customerSalePrice stock lowStockAlert brand weight unit netQuantity barcode hsnCode foodType searchSynonyms localizedNames productDisclaimer mainImage galleryImages headerId categoryId subcategoryId sellerId status approvalStatus approvalRequestedAt approvalReviewedAt approvalReviewedBy approvalNote lastSubmittedByRole isFeatured isSignatureProduct isPreorderEligible preorderExpectedDate displayOrder variants addons applyCommission adminCommission adminCommissionType adminCommissionValue adminCommissionFixedRule commissionOverrideReason commissionEffectiveFrom packagingCharge minOrderQuantity maxOrderQuantity variableWeight gstStatus gstSlabOverride isTaxInclusive legal preparationTimeMinutes dimensions returnPolicy handlingFlags deliveryOptions relatedProducts marketingFlag catalogProductId createdAt",
          )
          .populate("headerId", "name")
          .populate("categoryId", "name returnEligible")
          .populate("subcategoryId", "name")
          .populate("sellerId", "shopName")
          .lean(),
      getTTL("product"),
      ),
      nearbyIdsPromise,
    ]);
    if (nearbyIds) nearbySellerSet = new Set(nearbyIds.map(String));

    if (!product) {
      return handleResponse(res, 404, "Product not found");
    }

    // Product.addons is a bare array of Product refs — hydrate into full
    // cards (with any per-pairing price override) for the detail page's
    // "Frequently Paired Add-ons" section.
    product.addons = await resolveProductAddons(product);

    if (enforceRadius) {
      const approvalState = resolveProductApprovalStatus(product);
      if (
        product.status !== "active" ||
        product.isPublished === false ||
        product.isCurrentlyAvailable === false ||
        product.isHidden === true ||
        approvalState !== PRODUCT_APPROVAL_STATUS.APPROVED
      ) {
        return handleResponse(res, 404, "Product not found");
      }
    }

    let requiresLocation = false;
    if (enforceRadius) {
      if (!coords.valid) {
        // Genuinely unknown serviceability — let the frontend prompt for
        // location rather than showing a blanket "unavailable" state.
        requiresLocation = true;
      } else {
        const sellerIdForProduct = String(product?.sellerId?._id || product?.sellerId);
        if (!nearbySellerSet || !nearbySellerSet.has(sellerIdForProduct)) {
          return handleResponse(res, 404, "Product not available in your area");
        }
      }
    }

    return handleResponse(
      res,
      200,
      "Product details fetched",
      { ...normalizeProductDocumentModeration(product), requiresLocation },
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN: Get addon pairing overrides for a product
   (raw mapping rows, for the admin edit form — see getProductById above
   for the customer-facing hydrated version)
================================ */
export const getProductAddonMappingsController = async (req, res) => {
  try {
    const { id } = req.params;
    const mappings = await getProductAddonMappings(id);
    return handleResponse(res, 200, "Addon mappings fetched", mappings);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   Suggested add-ons — data-driven pairing candidates from order co-purchase
   history, surfaced while picking add-ons (seller: own product only; admin: any)
================================ */
export const getSuggestedAddonsController = async (req, res) => {
  try {
    const { id } = req.params;
    const role = String(req.user?.role || "").toLowerCase();

    if (role === "seller") {
      const owned = await Product.findById(id).select("sellerId").lean();
      if (!owned || String(owned.sellerId) !== String(req.user.id)) {
        return handleResponse(res, 403, "Not authorized to view suggestions for this product");
      }
    }

    const suggestions = await getSuggestedAddons(id, { limit: 8 });
    return handleResponse(res, 200, "Suggested addons fetched", suggestions);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN MODERATION LIST
================================ */
export const getModerationProducts = async (req, res) => {
  try {
    const {
      approvalStatus = "all",
      status = "all",
      search = "",
      sellerId,
      category,
      categoryId,
      subcategory,
      subcategoryId,
      header,
      headerId,
      sort = "newest",
    } = req.query;
    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 25,
      maxLimit: 100,
    });

    const baseQuery = {};
    if (status && status !== "all") {
      baseQuery.status = status;
    }
    if (sellerId && sellerId !== "all") {
      baseQuery.sellerId = sellerId;
    }

    const finalHeaderId = header || headerId;
    const finalCategoryId = category || categoryId;
    const finalSubcategoryId = subcategory || subcategoryId;
    if (finalHeaderId && finalHeaderId !== "all") {
      baseQuery.headerId = finalHeaderId;
    }
    if (finalCategoryId && finalCategoryId !== "all") {
      baseQuery.categoryId = finalCategoryId;
    }
    if (finalSubcategoryId && finalSubcategoryId !== "all") {
      baseQuery.subcategoryId = finalSubcategoryId;
    }

    if (search && String(search).trim()) {
      const term = String(search).trim();
      baseQuery.$or = [
        { code: { $regex: term, $options: "i" } },
        { name: { $regex: term, $options: "i" } },
        { slug: { $regex: term, $options: "i" } },
        { sku: { $regex: term, $options: "i" } },
      ];
    }

    let moderatedQuery = { ...baseQuery };
    const approvalFilter = buildApprovalStatusFilter(approvalStatus);
    if (Object.keys(approvalFilter).length > 0) {
      moderatedQuery = { $and: [moderatedQuery, approvalFilter] };
    }

    const sortMap = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      "name-asc": { name: 1, createdAt: -1 },
      "name-desc": { name: -1, createdAt: -1 },
      "price-asc": { price: 1, createdAt: -1 },
      "price-desc": { price: -1, createdAt: -1 },
      "stock-asc": { stock: 1, createdAt: -1 },
      "stock-desc": { stock: -1, createdAt: -1 },
      "seller-asc": { sellerId: 1, createdAt: -1 },
    };
    const sortQuery = sortMap[String(sort || "newest").toLowerCase()] || sortMap.newest;

    const [items, total, allCount, pendingCount, approvedCount, rejectedCount] =
      await Promise.all([
        Product.find(moderatedQuery)
          .select(
            "code name slug description sku price salePrice customerPrice customerSalePrice stock lowStockAlert brand weight unit netQuantity barcode hsnCode foodType searchSynonyms localizedNames productDisclaimer mainImage galleryImages headerId categoryId subcategoryId sellerId status approvalStatus approvalRequestedAt approvalReviewedAt approvalReviewedBy approvalNote lastSubmittedByRole isFeatured isSignatureProduct isPreorderEligible preorderExpectedDate displayOrder variants applyCommission adminCommission adminCommissionType adminCommissionValue adminCommissionFixedRule commissionOverrideReason commissionEffectiveFrom packagingCharge minOrderQuantity maxOrderQuantity variableWeight gstStatus gstSlabOverride isTaxInclusive legal preparationTimeMinutes dimensions returnPolicy handlingFlags deliveryOptions relatedProducts marketingFlag catalogProductId createdAt",
          )
          .populate("headerId", "name")
          .populate("categoryId", "name returnEligible")
          .populate("subcategoryId", "name")
          .populate("sellerId", "shopName name")
          .populate("approvalReviewedBy", "name email")
          .sort(sortQuery)
          .skip(skip)
          .limit(limit)
          .lean(),
        Product.countDocuments(moderatedQuery),
        Product.countDocuments(baseQuery),
        Product.countDocuments({
          ...baseQuery,
          approvalStatus: PRODUCT_APPROVAL_STATUS.PENDING,
        }),
        Product.countDocuments({
          $and: [
            { ...baseQuery },
            buildApprovalStatusFilter(PRODUCT_APPROVAL_STATUS.APPROVED),
          ],
        }),
        Product.countDocuments({
          ...baseQuery,
          approvalStatus: PRODUCT_APPROVAL_STATUS.REJECTED,
        }),
      ]);

    const itemsWithCommission = await attachEffectiveCommission(items);

    return handleResponse(res, 200, "Moderation products fetched", {
      items: normalizeProductListModeration(itemsWithCommission),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
      counts: {
        all: allCount,
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
      },
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN MODERATION ACTIONS
================================ */
export const approveProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const note = req.body?.approvalNote ?? req.body?.note ?? "";
    const moderationUpdate = buildAdminApprovedModerationUpdate(
      req.user?.id || null,
      note,
    );

    const before = await Product.findById(id).select("approvalStatus status").lean();

    const updated = await Product.findByIdAndUpdate(
      id,
      { $set: moderationUpdate },
      { new: true, runValidators: true },
    )
      .populate("headerId", "name")
      .populate("categoryId", "name")
      .populate("subcategoryId", "name")
      .populate("sellerId", "shopName name")
      .populate("approvalReviewedBy", "name email");

    if (!updated) {
      return handleResponse(res, 404, "Product not found");
    }

    void recordAuditLog({
      actorId: req.user?.id || null,
      action: "PRODUCT_APPROVED",
      targetType: "Product",
      targetId: id,
      before,
      after: { approvalStatus: updated.approvalStatus, status: updated.status },
      metadata: { note },
    });

    await enqueueProductIndex(id);
    await invalidate(`cache:catalog:product:${id}`);
    await invalidate(buildKey("catalog", "productList", "*"));
    await invalidate("cache:offersections:public:*");

    return handleResponse(
      res,
      200,
      "Product approved successfully",
      normalizeProductDocumentModeration(updated?.toObject?.() || updated),
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const rejectProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const note = req.body?.approvalNote ?? req.body?.note ?? "";
    const moderationUpdate = buildAdminRejectedModerationUpdate(
      req.user?.id || null,
      note,
    );

    const before = await Product.findById(id).select("approvalStatus status").lean();

    const updated = await Product.findByIdAndUpdate(
      id,
      { $set: moderationUpdate },
      { new: true, runValidators: true },
    )
      .populate("headerId", "name")
      .populate("categoryId", "name")
      .populate("subcategoryId", "name")
      .populate("sellerId", "shopName name")
      .populate("approvalReviewedBy", "name email");

    if (!updated) {
      return handleResponse(res, 404, "Product not found");
    }

    void recordAuditLog({
      actorId: req.user?.id || null,
      action: "PRODUCT_REJECTED",
      targetType: "Product",
      targetId: id,
      before,
      after: { approvalStatus: updated.approvalStatus, status: updated.status },
      metadata: { note },
    });

    await enqueueProductIndex(id);
    await invalidate(`cache:catalog:product:${id}`);
    await invalidate(buildKey("catalog", "productList", "*"));
    await invalidate("cache:offersections:public:*");

    return handleResponse(
      res,
      200,
      "Product rejected successfully",
      normalizeProductDocumentModeration(updated?.toObject?.() || updated),
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const toggleSellerProductStatus = async (req, res) => {
  try {
    const { toggleProductStatus } = await import("../services/productPublishService.js");
    const product = await toggleProductStatus({
      productId: req.params.id,
      storeId: req.user.id,
    });
    return handleResponse(res, 200, "Product status updated successfully", product);
  } catch (error) {
    const status = error.message === "Product not found" ? 404 : 400;
    return handleResponse(res, status, error.message);
  }
};

export const pauseSellerProduct = async (req, res) => {
  try {
    const { hours } = req.body;
    const { pauseProduct } = await import("../services/productPublishService.js");
    const product = await pauseProduct({
      productId: req.params.id,
      storeId: req.user.id,
      hours,
    });
    return handleResponse(res, 200, "Product paused successfully", product);
  } catch (error) {
    const status = error.message === "Product not found" ? 404 : 400;
    return handleResponse(res, status, error.message);
  }
};

export const unpauseSellerProduct = async (req, res) => {
  try {
    const { unpauseProduct } = await import("../services/productPublishService.js");
    const product = await unpauseProduct({
      productId: req.params.id,
      storeId: req.user.id,
    });
    return handleResponse(res, 200, "Product resumed successfully", product);
  } catch (error) {
    const status = error.message === "Product not found" ? 404 : 400;
    return handleResponse(res, status, error.message);
  }
};

export const publishSellerProduct = async (req, res) => {
  try {
    const { price, salePrice, stock } = req.body;
    const { publishProductPricing } = await import("../services/productPublishService.js");
    const product = await publishProductPricing({
      productId: req.params.id,
      storeId: req.user.id,
      price,
      salePrice,
      stock,
    });
    return handleResponse(res, 200, "Product published successfully", product);
  } catch (error) {
    const status = error.message === "Product not found" ? 404 : 400;
    return handleResponse(res, status, error.message);
  }
};

export const bulkPublishSellerProducts = async (req, res) => {
  try {
    const { items } = req.body;
    const { bulkPublishProductPricing } = await import("../services/productPublishService.js");
    const result = await bulkPublishProductPricing({
      storeId: req.user.id,
      items,
    });
    return handleResponse(
      res,
      200,
      `${result.publishedCount} product(s) published successfully`,
      result,
    );
  } catch (error) {
    return handleResponse(res, 400, error.message);
  }
};

export const getUnpublishedSellerProducts = async (req, res) => {
  try {
    const { getUnpublishedProductsForStore } = await import("../services/productPublishService.js");
    const products = await getUnpublishedProductsForStore(req.user.id);
    return handleResponse(res, 200, "Unpublished products fetched successfully", products);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
