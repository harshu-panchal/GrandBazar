import Seller from "../models/seller.js";
import { normalizeCityKey } from "../services/cityCommissionService.js";
import { enqueueRecalcBySeller } from "../queues/pricingQueueProcessors.js";
import Store from "../models/store.js";
import Transaction from "../models/transaction.js";
import Wallet from "../models/wallet.js";
import Product from "../models/product.js";
import Category from "../models/category.js";
import Setting from "../models/setting.js";
import SellerMessage from "../models/sellerMessage.js";
import { handleResponse } from "../utils/helper.js";
import getPagination from "../utils/pagination.js";
import mongoose from "mongoose";
import { invalidateSellerName } from "../services/entityNameCache.js";
import { loadOwnerStores, getStoreCategoryList, hostImageIfDataUrl } from "../services/storeService.js";
import {
  getOwnerAccountApplicationStatus,
  isOwnerAccountApproved,
} from "../services/sellerAccountService.js";
import { formatBusinessModelPayload } from "../services/sellerBusinessModelService.js";
import { getSellerSubscriptionSummary } from "../services/subscriptionService.js";
import { getPlatformDeliveryProvider } from "../services/finance/financeSettingsService.js";
import { getDeliveryEtaSettings, computeEtaFromDistance, computeStoreDistanceKm } from "../services/deliveryEtaService.js";
import { getNearbySellersWithDistanceForCustomer } from "../services/customerVisibilityService.js";

/* ===============================
   ADMIN MESSAGES (seller inbox)
================================ */
export const getSellerMessages = async (req, res) => {
  try {
    const sellerId = req.user.id;
    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 20,
      maxLimit: 100,
    });

    const [messages, total, unreadCount] = await Promise.all([
      SellerMessage.find({ sellerId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      SellerMessage.countDocuments({ sellerId }),
      SellerMessage.countDocuments({ sellerId, isRead: false }),
    ]);

    return handleResponse(res, 200, "Messages fetched successfully", {
      items: messages,
      unreadCount,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const markSellerMessageRead = async (req, res) => {
  try {
    const sellerId = req.user.id;
    const { id } = req.params;
    const markAll = String(req.body?.markAll || "").toLowerCase() === "true";

    const filter = markAll ? { sellerId, isRead: false } : { _id: id, sellerId };
    const result = await SellerMessage.updateMany(filter, {
      $set: { isRead: true, readAt: new Date() },
    });

    return handleResponse(res, 200, "Marked as read", {
      modifiedCount: Number(result.modifiedCount || 0),
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET NEARBY STORES (public)
================================ */
export const getNearbySellers = async (req, res) => {
  try {
    const { lat, lng } = req.query;

    if (!lat || !lng) {
      return handleResponse(res, 400, "Latitude and longitude are required");
    }

    const customerLat = Number(lat);
    const customerLng = Number(lng);

    // Reuses the Redis-cached geospatial lookup (same one /products and
    // /offer-sections use) instead of re-running the $near query and the
    // business-model filter on every request. includeClosed: true because
    // this is the Stores directory — a customer should still be able to find
    // and favorite a store that's closed right now (product listings use the
    // default, which excludes closed stores).
    const [nearbyWithDistance, etaSettings] = await Promise.all([
      getNearbySellersWithDistanceForCustomer(customerLat, customerLng, { includeClosed: true }),
      getDeliveryEtaSettings(),
    ]);

    if (nearbyWithDistance.length === 0) {
      return handleResponse(res, 200, "Nearby stores fetched successfully", []);
    }

    const distanceById = new Map(
      nearbyWithDistance.map((entry) => [entry.id, entry.distanceKm]),
    );
    const storeIds = nearbyWithDistance.map((entry) => entry.id);

    const storeObjectIds = storeIds.map((id) => new mongoose.Types.ObjectId(id));
    // Aggregated per store in the DB (not one row per product), so cost does not grow with catalogue size.
    const [visibleStores, categoryRows, signatureProducts] = await Promise.all([
      // Public allowlist: prevents leaking KYC/bank/admin fields and keeps payload small.
      Store.find({ _id: { $in: storeIds } })
        .select(
          "shopName slug category categories description banners storeVideo logoUrl address locality pincode city state location serviceRadius isOpen favoriteCount avgRating reviewCount",
        )
        .lean(),
      Product.aggregate([
        { $match: { sellerId: { $in: storeObjectIds }, status: "active" } },
        {
          $group: {
            _id: "$sellerId",
            headerIds: { $addToSet: "$headerId" },
            categoryIds: { $addToSet: "$categoryId" },
          },
        },
      ]),
      // One signature product per store (the card shows only the first match).
      Product.aggregate([
        { $match: { sellerId: { $in: storeObjectIds }, isSignatureProduct: true, status: "active" } },
        { $group: { _id: "$sellerId", doc: { $first: "$$ROOT" } } },
        { $replaceRoot: { newRoot: "$doc" } },
      ]),
    ]);

    const categoryIdsToName = [
      ...new Set(categoryRows.flatMap((row) => [...row.headerIds, ...row.categoryIds]).filter(Boolean).map(String)),
    ];
    const categoryNameById = new Map(
      categoryIdsToName.length
        ? (await Category.find({ _id: { $in: categoryIdsToName } }).select("name").lean()).map((c) => [String(c._id), c.name])
        : [],
    );
    const signatureByStore = new Map();
    for (const p of signatureProducts) {
      const key = String(p.sellerId);
      if (!signatureByStore.has(key)) signatureByStore.set(key, p);
    }

    visibleStores.forEach((s) => {
      s.distance = distanceById.get(String(s._id)) ?? null;
    });

    if (visibleStores.length > 0) {
      const storeCategoryMap = {};
      visibleStores.forEach((s) => {
        storeCategoryMap[s._id.toString()] = new Set();
        getStoreCategoryList(s).forEach((name) => {
          storeCategoryMap[s._id.toString()].add(name);
        });
      });

      categoryRows.forEach((row) => {
        const names = storeCategoryMap[String(row._id)];
        if (!names) return;
        for (const id of [...row.headerIds, ...row.categoryIds]) {
          const name = categoryNameById.get(String(id));
          if (name) names.add(name);
        }
      });

      visibleStores.forEach((s) => {
        s.productCategories = Array.from(storeCategoryMap[s._id.toString()]);
      });

      visibleStores.forEach((s) => {
        s.signatureProduct = signatureByStore.get(s._id.toString()) || null;
      });
    }

    // More favorites → more popular. Then closer stores first.
    visibleStores.sort((a, b) => {
      const favDiff =
        Number(b.favoriteCount || 0) - Number(a.favoriteCount || 0);
      if (favDiff !== 0) return favDiff;
      return Number(a.distance || 0) - Number(b.distance || 0);
    });

    visibleStores.forEach((s) => {
      s.deliveryEta = computeEtaFromDistance(s.distance, etaSettings);
    });

    return handleResponse(
      res,
      200,
      "Nearby stores fetched successfully",
      visibleStores,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   REQUEST WITHDRAWAL (per store)
================================ */
export const requestWithdrawal = async (req, res) => {
  try {
    const sellerId = req.user.id;
    const candidateIds = [
      sellerId,
      req.user.activeStoreId,
      req.user.accountId,
    ].filter(Boolean);

    const storeDocs = await Store.find({
      $or: [
        { _id: { $in: candidateIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } },
        { ownerId: { $in: candidateIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } },
      ],
    }).select("_id").lean();

    storeDocs.forEach((s) => {
      if (s._id) candidateIds.push(String(s._id));
    });

    const candidateOids = Array.from(new Set(candidateIds))
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const targetStoreId = storeDocs[0]?._id || req.user.activeStoreId || sellerId;
    const { amount } = req.body;

    if (!amount || amount <= 0) {
      return handleResponse(res, 400, "Please enter a valid amount");
    }
    const minWithdrawal = Number(process.env.MIN_WITHDRAWAL_AMOUNT || 100);
    if (Number(amount) < minWithdrawal) {
      return handleResponse(res, 400, `Minimum withdrawal amount is ₹${minWithdrawal}`);
    }

    const transactions = await Transaction.find({
      user: { $in: candidateOids },
      userModel: { $in: ["Seller", "Store"] },
    })
      .select("status amount type")
      .lean();

    const settledBalance = transactions
      .filter((t) => t.status === "Settled")
      .reduce((acc, t) => acc + (t.amount || 0), 0);

    const pendingPayouts = transactions
      .filter(
        (t) =>
          t.type === "Withdrawal" &&
          (t.status === "Pending" || t.status === "Processing"),
      )
      .reduce((acc, t) => acc + Math.abs(t.amount || 0), 0);

    const wallet = await Wallet.findOne({
      ownerType: "SELLER",
      ownerId: { $in: candidateOids },
    });
    const availableBalance = wallet
      ? Number(wallet.availableBalance || 0) - pendingPayouts
      : settledBalance - pendingPayouts;

    if (amount > availableBalance) {
      return handleResponse(
        res,
        400,
        `Insufficient balance. Available: ₹${availableBalance}`,
      );
    }

    const withdrawal = await Transaction.create({
      user: targetStoreId,
      userModel: "Store",
      type: "Withdrawal",
      amount: -Math.abs(amount),
      status: "Pending",
      reference: `WDR-${Date.now()}`,
    });

    return handleResponse(
      res,
      201,
      "Withdrawal request submitted successfully",
      withdrawal,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET SELLER PROFILE (account + active store)
================================ */
export const getSellerProfile = async (req, res) => {
  try {
    const storeId = req.user.id;
    // Logo/banners are base64 (MBs) and this endpoint is polled app-wide, so only Profile/Storefront ask for them (?images=1).
    const withImages = req.query.images === "1";
    const accountId = req.user.accountId;
    // Independent lookups run together; each used to be its own sequential network round trip.
    const subscriptionP = accountId ? getSellerSubscriptionSummary(accountId) : null;
    subscriptionP?.catch(() => {}); // may go unawaited on an early return
    let [store, account, stores] = await Promise.all([
      Store.findById(storeId).select(withImages ? "" : "-logoUrl -banners").lean(),
      accountId ? Seller.findById(accountId).lean() : null,
      accountId ? loadOwnerStores(accountId, { omitImages: true }) : [],
    ]);

    if (accountId) {
      if (!store && stores.length > 0) {
        store = stores.find((s) => String(s._id) === String(req.user.activeStoreId))
          || stores[0];
      }
    }

    if (!store && req.user.accountId && account) {
      const subscriptionSummary = await subscriptionP;
      return handleResponse(res, 200, "Seller profile fetched successfully", {
        ...account,
        account,
        stores,
        activeStoreId: req.user.activeStoreId || null,
        name: account.name,
        email: account.email,
        phone: account.phone,
        isAccountApproved: isOwnerAccountApproved(account),
        accountApplicationStatus: getOwnerAccountApplicationStatus(account),
        applicationStatus: getOwnerAccountApplicationStatus(account),
        ...formatBusinessModelPayload(account),
        hasActiveSubscription: Boolean(subscriptionSummary.activeSubscription),
        subscription: subscriptionSummary,
      });
    }

    if (!store) {
      return handleResponse(res, 404, "Store not found");
    }

    const subscriptionSummary = account ? await subscriptionP : null;

    const result = {
      ...store,
      account,
      stores,
      activeStoreId: String(store._id),
      shopName: store.shopName,
      name: account?.name || store.shopName,
      phone: account?.phone || "",
      email: account?.email || "",
      ...(withImages && {
        bannerImage: (Array.isArray(store.banners) && store.banners[0]) || store.bannerImage || "",
        logoUrl: store.logoUrl || "",
      }),
      isAccountApproved: isOwnerAccountApproved(account),
      accountApplicationStatus: getOwnerAccountApplicationStatus(account),
      ...(account ? formatBusinessModelPayload(account) : {}),
      hasActiveSubscription: Boolean(subscriptionSummary?.activeSubscription),
      subscription: subscriptionSummary,
    };

    if (req.user.subSellerId) {
      const subSeller = await Seller.findById(req.user.subSellerId);
      if (subSeller) {
        result.subSeller = subSeller.toObject ? subSeller.toObject() : subSeller;
        result.allowedPermissions = subSeller.allowedPermissions || [];
        result.subRole = subSeller.role;
        result.subName = subSeller.name;
        result.subSellerId = subSeller._id;
        result.name = subSeller.name;
        result.phone = subSeller.phone || "";
        result.email = subSeller.email || "";
      }
    }

    return handleResponse(
      res,
      200,
      "Seller profile fetched successfully",
      result,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   UPDATE SELLER PROFILE
================================ */
export const updateSellerProfile = async (req, res) => {
  try {
    const storeId = req.user.id;
    const store = await Store.findById(storeId);
    if (!store) {
      return handleResponse(res, 404, "Store not found");
    }

    const {
      name,
      shopName,
      phone,
      email,
      address,
      locality,
      pincode,
      city,
      state,
      lat,
      lng,
      banners,
      bannerImage,
      storeVideo,
      logoUrl,
      description,
      isActive,
    } = req.body;

    // Contact details live on the Seller account, not the store.
    // Staff members must not overwrite the owner's contact info.
    if (req.user.accountId && !req.user.subSellerId) {
      const accountUpdates = {};
      if (name) accountUpdates.name = name;

      if (phone !== undefined && phone !== null && String(phone).trim()) {
        const normalizedPhone = String(phone).trim();
        if (!/^[0-9]{10}$/.test(normalizedPhone)) {
          return handleResponse(res, 400, "Please provide a valid 10-digit phone number");
        }
        accountUpdates.phone = normalizedPhone;
      }

      if (email !== undefined && email !== null && String(email).trim()) {
        const normalizedEmail = String(email).trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
          return handleResponse(res, 400, "Please provide a valid email address");
        }
        accountUpdates.email = normalizedEmail;
      }

      if (accountUpdates.phone || accountUpdates.email) {
        const duplicateQuery = [];
        if (accountUpdates.phone) duplicateQuery.push({ phone: accountUpdates.phone });
        if (accountUpdates.email) duplicateQuery.push({ email: accountUpdates.email });

        const duplicate = await Seller.findOne({
          _id: { $ne: req.user.accountId },
          $or: duplicateQuery,
        }).lean();

        if (duplicate) {
          const conflictField =
            accountUpdates.email && duplicate.email === accountUpdates.email
              ? "Email address"
              : "Phone number";
          return handleResponse(res, 400, `${conflictField} already in use by another account`);
        }
      }

      if (Object.keys(accountUpdates).length) {
        await Seller.findByIdAndUpdate(req.user.accountId, accountUpdates, {
          runValidators: true,
        });
      }
    }

    if (shopName) store.shopName = shopName;
    if (banners !== undefined || bannerImage !== undefined) {
      const nextBanners = Array.isArray(banners) ? banners : (banners ? [banners] : (bannerImage ? [bannerImage] : []));
      store.banners = await Promise.all(nextBanners.map((b) => hostImageIfDataUrl(b, "store-banners")));
    }
    if (storeVideo !== undefined) store.storeVideo = storeVideo;
    if (logoUrl !== undefined) store.logoUrl = await hostImageIfDataUrl(logoUrl, "store-logos");
    if (description !== undefined) store.description = description;
    if (address !== undefined) store.address = address;
    if (locality !== undefined) store.locality = locality;
    if (pincode !== undefined) store.pincode = pincode;
    const cityKeyBefore = normalizeCityKey(store.city || "");
    if (city !== undefined) store.city = city;
    if (state !== undefined) store.state = state;

    if (isActive !== undefined && store.isVerified && store.applicationStatus === "approved") {
      store.isActive = Boolean(isActive);
    }

    if (lat !== undefined && lng !== undefined) {
      if (lat < -90 || lat > 90) return handleResponse(res, 400, "Invalid latitude");
      if (lng < -180 || lng > 180) return handleResponse(res, 400, "Invalid longitude");
      store.location = {
        type: "Point",
        coordinates: [Number(lng), Number(lat)],
      };
    }

    // serviceRadius is edited only on the Delivery Policy page
    // (deliveryPolicyController.js) — this endpoint never touches it, so the
    // two screens can't silently overwrite each other's value.

    const updatedStore = await store.save();

    invalidateSellerName(storeId).catch((err) => {
      console.warn("[Store] Name cache invalidation failed:", err.message);
    });

    // A city change can switch which city commission applies to this shop's
    // products, so refresh their stored customer prices.
    if (normalizeCityKey(updatedStore.city || "") !== cityKeyBefore) {
      enqueueRecalcBySeller(String(updatedStore._id));
    }

    return handleResponse(
      res,
      200,
      "Profile updated successfully",
      updatedStore,
    );
  } catch (error) {
    if (error.code === 11000) {
      return handleResponse(res, 400, "Phone number or email already in use");
    }
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET PUBLIC STORE PROFILE
================================ */
export const getPublicSellerProfile = async (req, res) => {
  try {
    const { id } = req.params;
    const { lat, lng } = req.query;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return handleResponse(res, 400, "Invalid store ID format");
    }

    const store = await Store.findById(id)
      .select("shopName slug category description banners storeVideo logoUrl address locality pincode city state location serviceRadius isActive isOpen isVerified applicationStatus ownerId favoriteCount avgRating reviewCount seoTitle seoDescription seoKeywords")
      .lean();

    if (!store || !store.isActive || !store.isVerified || store.applicationStatus !== "approved") {
      return handleResponse(res, 404, "Store not found or is currently inactive");
    }

    const isOwnerVisible = async () => {
      if (!store.ownerId) return true;
      const owner = await Seller.findById(store.ownerId)
        .select("businessModel")
        .lean();
      if (!owner) return false;
      if (owner.businessModel === "commission") return true;
      if (owner.businessModel === "subscription") {
        const { isSellerSubscriptionOperational } = await import("../services/subscriptionService.js");
        return Boolean(await isSellerSubscriptionOperational(store.ownerId));
      }
      return false;
    };

    const distanceKm = computeStoreDistanceKm(store, Number(lat), Number(lng));
    // Owner check, signature products and ETA settings are independent, so they run together (was sequential).
    const [ownerVisible, signatureProducts, etaSettings] = await Promise.all([
      isOwnerVisible(),
      Product.find({
        sellerId: id,
        isSignatureProduct: true,
        status: "active",
      }).lean(),
      Number.isFinite(distanceKm) ? getDeliveryEtaSettings() : null,
    ]);
    if (!ownerVisible) {
      return handleResponse(res, 404, "Store not found or is currently inactive");
    }

    store.signatureProducts = signatureProducts || [];
    store.name = store.shopName;
    if (etaSettings) {
      store.deliveryEta = computeEtaFromDistance(distanceKm, etaSettings);
    }

    return handleResponse(
      res,
      200,
      "Store profile fetched successfully",
      store,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getSellerDeliverySettings = async (req, res) => {
  try {
    const storeId = req.user?.id;
    const store = await Store.findById(storeId).select("-logoUrl -banners").lean();
    if (!store) return handleResponse(res, 404, "Store not found");

    const { resolveStoreDeliveryPolicy, resolveStoreAvailability } = await import(
      "../services/deliveryOptionResolver.js"
    );
    const { resolveStoreSchedulingSettings } = await import(
      "../services/orderSchedulingService.js"
    );
    const platformProvider = await getPlatformDeliveryProvider();

    return handleResponse(res, 200, "Delivery settings fetched", {
      logisticsMode: platformProvider,
      deliveryPolicy: resolveStoreDeliveryPolicy(store),
      availability: resolveStoreAvailability(store),
      schedulingSettings: resolveStoreSchedulingSettings(store),
      serviceRadius: store.serviceRadius,
      description: platformProvider === "external"
        ? "Platform default is external logistics. Per-shop policy still applies at checkout."
        : "Platform fleet is available. Configure per-shop fulfillment options in Delivery Policy.",
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET STORE ALTERNATIVES (Offline Seller Fallback)
================================ */
export const getStoreAlternatives = async (req, res) => {
  try {
    const { id } = req.params;
    let targetStore = null;

    if (mongoose.Types.ObjectId.isValid(id)) {
      targetStore = await Store.findById(id).lean();
    }
    if (!targetStore) {
      targetStore = await Store.findOne({ slug: String(id).toLowerCase() }).lean();
    }

    if (!targetStore) {
      return handleResponse(res, 404, "Store not found");
    }

    const settings = await Setting.findOne({}).select("alternativesDisplayLimit").lean();
    const displayLimit = Number(settings?.alternativesDisplayLimit) || 6;

    // Find active, open stores matching category or city (admin can exclude specific
    // stores from ever being suggested via Store.excludeFromAlternatives).
    const alternatives = await Store.find({
      _id: { $ne: targetStore._id },
      isActive: true,
      isOpen: true,
      isVerified: true,
      applicationStatus: "approved",
      excludeFromAlternatives: { $ne: true },
      $or: [
        { category: targetStore.category },
        { categories: { $in: [targetStore.category] } },
        { city: targetStore.city },
      ],
    })
      .select("shopName slug category description banners storeVideo address locality city state location serviceRadius isActive isOpen isVerified avgRating reviewCount favoriteCount logoUrl")
      .sort({ avgRating: -1, reviewCount: -1 })
      .limit(displayLimit)
      .lean();

    return handleResponse(res, 200, "Store alternatives fetched successfully", alternatives);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
