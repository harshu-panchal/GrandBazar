import Store from "../../models/store.js";
import { normalizeCityKey } from "../../services/cityCommissionService.js";
import { enqueueRecalcBySeller } from "../../queues/pricingQueueProcessors.js";
import Seller from "../../models/seller.js";
import Admin from "../../models/admin.js";
import handleResponse from "../../utils/helper.js";
import { emitNotificationEvent } from "../../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../../modules/notifications/notification.constants.js";
import { uploadMedia } from "../../services/mediaService.js";
import {
  buildStorePayloadFromBody,
  generateSellerToken,
  getMissingRequiredSellerDocuments,
  hostImageIfDataUrl,
  isStoreApproved,
  isStoreApplicationApproved,
  loadOwnerStores,
  parseStoreCategoriesInput,
  REQUIRED_SELLER_DOCUMENT_FIELDS,
  SELLER_DOCUMENT_FIELDS,
  validateStoreKycPayload,
} from "../../services/storeService.js";
import { invalidateSellerName } from "../../services/entityNameCache.js";
import { isOwnerAccountApproved } from "../../services/sellerAccountService.js";
import { assertCanCreateStore } from "../../services/subscriptionService.js";

async function getAdminIds() {
  const admins = await Admin.find().select("_id").lean();
  return (admins || []).map((a) => a?._id).filter(Boolean);
}

async function resolveUploadedDocs(req) {
  const documentFiles = req.files || [];
  const uploadedDocs = {};
  if (Array.isArray(documentFiles) && documentFiles.length > 0) {
    for (const file of documentFiles) {
      try {
        const fieldName = file.fieldname;
        if (fieldName && REQUIRED_SELLER_DOCUMENT_FIELDS.includes(fieldName)) {
          uploadedDocs[fieldName] = await uploadMedia(file.buffer, "docs", {
            mimeType: file.mimetype,
          });
        }
      } catch (err) {
        console.error("Failed to upload document", err);
      }
    }
  }
  return uploadedDocs;
}

export const listOwnerStores = async (req, res) => {
  try {
    const accountId = req.user.accountId;
    if (!accountId) {
      return handleResponse(res, 403, "Only store owners can list stores");
    }

    // Listing needs no images (re-fetched on every tab focus); the Profile page loads them itself.
    const stores = await loadOwnerStores(accountId, { omitImages: true });
    return handleResponse(res, 200, "Stores fetched successfully", stores);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const createStore = async (req, res) => {
  try {
    const accountId = req.user.accountId;
    if (!accountId) {
      return handleResponse(res, 403, "Only store owners can create stores");
    }

    const ownerAccount = await Seller.findById(accountId).lean();
    if (!isOwnerAccountApproved(ownerAccount)) {
      return handleResponse(
        res,
        403,
        "Your seller admin account must be approved before adding shops",
        { accountApplicationStatus: ownerAccount?.applicationStatus || "pending" },
      );
    }

    await assertCanCreateStore(accountId);

    const uploadedDocs = await resolveUploadedDocs(req);
    const body = { ...req.body, ...uploadedDocs };

    const storePayload = buildStorePayloadFromBody(body, uploadedDocs);
    if (Array.isArray(storePayload.banners)) {
      storePayload.banners = await Promise.all(storePayload.banners.map((b) => hostImageIfDataUrl(b, "store-banners")));
    }
    if (!storePayload.categories?.length) {
      return handleResponse(res, 400, "At least one store category is required");
    }
    validateStoreKycPayload(body, storePayload.documents || {}, { gstExempt: false });

    storePayload.ownerId = accountId;
    const store = await Store.create(storePayload);

    // Notify admins so a new shop application waiting for review isn't missed.
    getAdminIds()
      .then((adminIds) =>
        emitNotificationEvent(NOTIFICATION_EVENTS.NEW_SELLER_APPLICATION, {
          sellerId: store._id,
          shopName: store.shopName,
          sellerName: ownerAccount?.name,
          adminIds,
        }),
      )
      .catch(() => {});

    return handleResponse(res, 201, "Store created and pending admin approval", store);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const resubmitStoreKyc = async (req, res) => {
  try {
    const accountId = req.user.accountId;
    if (!accountId) {
      return handleResponse(res, 403, "Only store owners can resubmit KYC");
    }

    const { storeId } = req.params;
    const store = await Store.findOne({ _id: storeId, ownerId: accountId });
    if (!store) {
      return handleResponse(res, 404, "Store not found");
    }

    if (store.applicationStatus !== "rejected") {
      return handleResponse(res, 400, "Only rejected store applications can be resubmitted");
    }

    const uploadedDocs = await resolveUploadedDocs(req);
    const body = { ...req.body, ...uploadedDocs };
    const storePayload = buildStorePayloadFromBody(body, uploadedDocs);
    if (Array.isArray(storePayload.banners)) {
      storePayload.banners = await Promise.all(storePayload.banners.map((b) => hostImageIfDataUrl(b, "store-banners")));
    }

    if (!storePayload.categories?.length) {
      const existingCategories = store.categories?.length ? store.categories : (store.category ? [store.category] : []);
      if (existingCategories.length) {
        storePayload.categories = existingCategories;
        storePayload.category = existingCategories[0];
      }
    }
    if (!storePayload.categories?.length) {
      return handleResponse(res, 400, "At least one store category is required");
    }

    validateStoreKycPayload(body, storePayload.documents || {}, { gstExempt: store.gstExempt === true });

    Object.assign(store, {
      ...storePayload,
      applicationStatus: "pending",
      isVerified: false,
      isActive: false,
      rejectionReason: "",
      reviewedAt: null,
      reviewedBy: null,
    });

    await store.save();

    getAdminIds()
      .then((adminIds) =>
        emitNotificationEvent(NOTIFICATION_EVENTS.NEW_SELLER_APPLICATION, {
          sellerId: store._id,
          shopName: store.shopName,
          messageCreatedAt: new Date().toISOString(),
          adminIds,
        }),
      )
      .catch(() => {});

    return handleResponse(res, 200, "Store application resubmitted for admin approval", store);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const getStoreById = async (req, res) => {
  try {
    const accountId = req.user.accountId;
    const { storeId } = req.params;

    const store = await Store.findOne({ _id: storeId, ownerId: accountId }).lean();
    if (!store) {
      return handleResponse(res, 404, "Store not found");
    }

    return handleResponse(res, 200, "Store fetched successfully", store);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const updateStoreById = async (req, res) => {
  try {
    const accountId = req.user.accountId;
    const { storeId } = req.params;

    const store = await Store.findOne({ _id: storeId, ownerId: accountId });
    if (!store) {
      return handleResponse(res, 404, "Store not found");
    }

    const {
      shopName,
      category,
      categories,
      description,
      address,
      locality,
      pincode,
      city,
      state,
      lat,
      lng,
      radius,
      banners,
      storeVideo,
    } = req.body;

    if (shopName) store.shopName = shopName;
    const parsedCategories = parseStoreCategoriesInput({ category, categories });
    if (parsedCategories.length) {
      store.categories = parsedCategories;
      store.category = parsedCategories[0];
    } else if (category !== undefined) {
      store.category = category;
      store.categories = category ? [category] : [];
    }
    if (description !== undefined) store.description = description;
    if (address !== undefined) store.address = address;
    if (locality !== undefined) store.locality = locality;
    if (pincode !== undefined) store.pincode = pincode;
    const cityKeyBefore = normalizeCityKey(store.city || "");
    if (city !== undefined) store.city = city;
    if (state !== undefined) store.state = state;
    if (banners !== undefined) store.banners = banners;
    if (storeVideo !== undefined) store.storeVideo = storeVideo;

    if (lat !== undefined && lng !== undefined) {
      const parsedLat = Number(lat);
      const parsedLng = Number(lng);
      if (parsedLat < -90 || parsedLat > 90) {
        return handleResponse(res, 400, "Invalid latitude");
      }
      if (parsedLng < -180 || parsedLng > 180) {
        return handleResponse(res, 400, "Invalid longitude");
      }
      store.location = { type: "Point", coordinates: [parsedLng, parsedLat] };
    }

    if (radius !== undefined) {
      const parsedRadius = Number(radius);
      if (parsedRadius < 1 || parsedRadius > 100) {
        return handleResponse(res, 400, "Radius must be between 1 and 100 km");
      }
      store.serviceRadius = parsedRadius;
    }

    await store.save();

    invalidateSellerName(store._id).catch((err) => {
      console.warn("[Store] Name cache invalidation failed:", err.message);
    });

    // A city change can switch which city commission applies to this shop's
    // products, so refresh their stored customer prices.
    if (normalizeCityKey(store.city || "") !== cityKeyBefore) {
      enqueueRecalcBySeller(String(store._id));
    }

    return handleResponse(res, 200, "Store updated successfully", store);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const switchActiveStore = async (req, res) => {
  try {
    const accountId = req.user.accountId;
    if (!accountId) {
      return handleResponse(res, 403, "Only store owners can switch stores");
    }

    const { storeId } = req.body;
    if (!storeId) {
      return handleResponse(res, 400, "storeId is required");
    }

    const store = await Store.findOne({ _id: storeId, ownerId: accountId });
    if (!store) {
      return handleResponse(res, 404, "Store not found or access denied");
    }

    await Seller.findByIdAndUpdate(accountId, { lastActiveStoreId: store._id });

    const token = generateSellerToken({
      activeStoreId: store._id,
      accountId,
    });

    return handleResponse(res, 200, "Active store switched", {
      token,
      activeStoreId: String(store._id),
      store,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const toggleStoreActive = async (req, res) => {
  try {
    const accountId = req.user.accountId;
    const { storeId } = req.params;

    const store = await Store.findOne({ _id: storeId, ownerId: accountId });
    if (!store) {
      return handleResponse(res, 404, "Store not found");
    }

    if (!isStoreApplicationApproved(store)) {
      return handleResponse(res, 403, "Store must be approved before toggling open/closed status");
    }

    // Keep store listed (isActive) so customers still see it as Off when closed.
    // Toggle only accepting-orders flag (isOpen).
    const currentlyOpen = store.isOpen !== false;
    store.isOpen = !currentlyOpen;
    if (store.isActive !== true) {
      store.isActive = true;
    }
    await store.save();

    return handleResponse(
      res,
      200,
      `Store ${store.isOpen ? "opened" : "closed"} successfully`,
      store,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
