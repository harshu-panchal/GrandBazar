import jwt from "jsonwebtoken";
import { uploadToCloudinary } from "./mediaService.js";
import Store from "../models/store.js";

export const SELLER_DOCUMENT_FIELDS = {
  aadhar: "Aadhaar Card",
  pan: "PAN Card",
  bankProof: "Bank Proof",
  gstCertificate: "GST Certificate",
};

export const REQUIRED_SELLER_DOCUMENT_FIELDS = Object.keys(SELLER_DOCUMENT_FIELDS);

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function isValidGstNumber(value) {
  const normalized = String(value || "").trim().toUpperCase();
  return GSTIN_REGEX.test(normalized);
}

export function normalizeGstNumber(value) {
  return String(value || "").trim().toUpperCase();
}

export function parseDocumentsPayload(documents) {
  if (!documents) return {};
  if (typeof documents === "string") {
    try {
      return JSON.parse(documents);
    } catch {
      return {};
    }
  }
  if (typeof documents === "object") return documents;
  return {};
}

export function isValidUploadedDocumentReference(value) {
  const normalized = String(value || "").trim();
  return /^https?:\/\//i.test(normalized);
}

export function resolveSellerDocuments(body = {}, parsedDocuments = {}) {
  const resolved = { ...(parsedDocuments || {}) };
  const directFields = {
    aadhar: body.aadharUrl || body.aadhar,
    pan: body.panUrl || body.pan,
    bankProof: body.bankProofUrl || body.bankProof,
    gstCertificate: body.gstCertificateUrl || body.gstCertificate,
  };
  for (const [field, candidate] of Object.entries(directFields)) {
    const normalized = String(candidate || "").trim();
    if (normalized && /^https?:\/\//i.test(normalized)) {
      resolved[field] = normalized;
    }
  }
  return resolved;
}

export function getMissingRequiredSellerDocuments(documents = {}) {
  return REQUIRED_SELLER_DOCUMENT_FIELDS.filter(
    (fieldName) => !isValidUploadedDocumentReference(documents[fieldName]),
  );
}

export function getMissingKycTextFields(body = {}, { gstExempt = false } = {}) {
  const missing = [];
  const required = [
    "shopName",
    "aadharNumber",
    "panNumber",
    "accountHolder",
    "accountNumber",
    "ifsc",
    "bankName",
  ];
  for (const field of required) {
    if (!String(body[field] || "").trim()) {
      missing.push(field);
    }
  }
  if (!gstExempt) {
    if (!String(body.gstNumber || "").trim()) {
      missing.push("gstNumber");
    } else if (!isValidGstNumber(body.gstNumber)) {
      missing.push("gstNumber_invalid");
    }
  }
  return missing;
}

export function validateStoreKycPayload(body = {}, documents = {}, { gstExempt = false } = {}) {
  const missingText = getMissingKycTextFields(body, { gstExempt });
  if (missingText.includes("gstNumber_invalid")) {
    const err = new Error("Invalid GSTIN format. Use a valid 15-character GST number.");
    err.statusCode = 400;
    throw err;
  }
  if (missingText.length > 0) {
    const err = new Error("All store fields (including KYC, GST, and bank details) are required");
    err.statusCode = 400;
    err.missingFields = missingText;
    throw err;
  }
  const missingDocs = getMissingRequiredSellerDocuments(documents);
  if (!gstExempt && missingDocs.includes("gstCertificate")) {
    // gstCertificate is in REQUIRED_SELLER_DOCUMENT_FIELDS now
  }
  if (missingDocs.length > 0) {
    const readableMissing = missingDocs
      .map((field) => SELLER_DOCUMENT_FIELDS[field] || field)
      .join(", ");
    const err = new Error(`All required documents must be uploaded: ${readableMissing}`);
    err.statusCode = 400;
    throw err;
  }
}

export function isStoreApplicationApproved(store) {
  if (!store) return false;
  const applicationStatus =
    store.applicationStatus || (store.isVerified ? "approved" : "pending");
  return store.isVerified === true && applicationStatus === "approved";
}

export function isStoreApproved(store) {
  if (!store) return false;
  return isStoreApplicationApproved(store) && store.isActive === true;
}

export function generateSellerToken({ activeStoreId, accountId, staffRecord = null, sid = null }) {
  const resolvedStoreId = activeStoreId || accountId;
  const payload = {
    id: String(resolvedStoreId),
    activeStoreId: activeStoreId ? String(activeStoreId) : null,
    role: "seller",
    sid,
  };

  if (staffRecord) {
    payload.subSellerId = String(staffRecord._id);
    payload.subSellerRole = staffRecord.role;
    payload.allowedPermissions = staffRecord.allowedPermissions || [];
  } else if (accountId) {
    payload.accountId = String(accountId);
  }

  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "7d" });
}

export async function pickDefaultActiveStoreId(account, stores = []) {
  if (!stores.length) return null;

  if (account?.lastActiveStoreId) {
    const lastId = String(account.lastActiveStoreId);
    if (stores.some((s) => String(s._id) === lastId)) {
      return lastId;
    }
  }

  const approved = stores.find((s) => isStoreApproved(s));
  if (approved) return String(approved._id);

  return String(stores[0]._id);
}

// Fields the login response needs: identity, approval status, store-switcher labels.
// Full store docs can hold MBs of base64 logo/banners; the app refetches them via getStores.
const LOGIN_STORE_FIELDS = "name shopName slug city locality address ownerId isActive isVerified applicationStatus rejectionReason";

export async function loadOwnerStores(ownerId, { light = false, omitImages = true } = {}) {
  const q = Store.find({ ownerId }).sort({ createdAt: 1 });
  if (light) q.select(LOGIN_STORE_FIELDS);
  else if (omitImages) q.select("-logoUrl -banners");
  return q.lean();
}

// For a session scoped to one store's id (the usual shape of req.user.id —
// see authMiddleware.js's resolveActiveStore), resolves every store id under
// that SAME owner account, the active store's own id included. A seller
// with several stores gets new-order alerts/listings across all of them
// (see fetchSellerOrdersPage in orderQueryService.js), so any write action
// scoped to just the caller's single active store misses orders sitting on a
// sibling store — this is the one place that breadth is resolved from a
// store id, so both sides stay in sync.
export async function resolveSiblingStoreIds(storeId) {
  const ids = [String(storeId)];
  if (!storeId) return ids;
  const store = await Store.findById(storeId).select("ownerId").lean();
  if (!store?.ownerId) return ids;
  // ids only: full store docs carry MBs of base64 images and this runs on most seller requests.
  const siblings = await Store.find({ ownerId: store.ownerId }).select("_id").sort({ createdAt: 1 }).lean();
  for (const s of siblings) {
    const id = String(s._id);
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function parseStoreCategoriesInput(body = {}) {
  let raw = body.categories;

  if (raw == null && body.category != null && body.category !== "") {
    raw = body.category;
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("[")) {
      try {
        raw = JSON.parse(trimmed);
      } catch {
        raw = trimmed.split(",").map((entry) => entry.trim()).filter(Boolean);
      }
    } else {
      raw = trimmed.split(",").map((entry) => entry.trim()).filter(Boolean);
    }
  }

  if (!Array.isArray(raw)) {
    raw = raw != null && raw !== "" ? [String(raw)] : [];
  }

  return [...new Set(raw.map((entry) => String(entry).trim()).filter(Boolean))];
}

export function applyCategoriesToStorePayload(payload, categories = []) {
  const normalized = parseStoreCategoriesInput({ categories });
  if (normalized.length) {
    payload.categories = normalized;
    payload.category = normalized[0];
  }
  return payload;
}

export function getStoreCategoryList(store) {
  if (Array.isArray(store?.categories) && store.categories.length) {
    return store.categories.filter(Boolean);
  }
  if (store?.category) {
    return [store.category];
  }
  return [];
}

export function buildStorePayloadFromBody(body = {}, uploadedDocs = {}) {
  const {
    shopName,
    description,
    address,
    locality,
    pincode,
    city,
    state,
    documents,
    lat,
    lng,
    radius,
    aadharNumber,
    panNumber,
    gstNumber,
    accountHolder,
    accountNumber,
    ifsc,
    bankName,
    banners,
    storeVideo,
    customerPickup,
    sellerDelivery,
    platformLogistics,
    autoSwitchToPlatform,
  } = body;

  const parseBool = (value, fallback = false) => {
    if (value === undefined || value === null || value === "") return fallback;
    if (typeof value === "boolean") return value;
    const normalized = String(value).trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(normalized)) return true;
    if (["false", "0", "no", "off"].includes(normalized)) return false;
    return fallback;
  };

  const parsedLat = lat !== undefined ? Number(lat) : undefined;
  const parsedLng = lng !== undefined ? Number(lng) : undefined;
  const parsedRadius = radius !== undefined ? Number(radius) : undefined;

  const parsedDocuments = parseDocumentsPayload(documents);
  const storeDocuments = resolveSellerDocuments({ ...body, ...uploadedDocs }, parsedDocuments);

  const hasDeliveryPolicyInput =
    customerPickup !== undefined ||
    sellerDelivery !== undefined ||
    platformLogistics !== undefined ||
    autoSwitchToPlatform !== undefined;

  const deliveryPolicy = hasDeliveryPolicyInput
    ? {
        customerPickup: parseBool(customerPickup, false),
        sellerDelivery: parseBool(sellerDelivery, false),
        platformLogistics: parseBool(platformLogistics, true),
        autoSwitchToPlatform: parseBool(autoSwitchToPlatform, false),
      }
    : null;

  if (
    deliveryPolicy &&
    !deliveryPolicy.customerPickup &&
    !deliveryPolicy.sellerDelivery &&
    !deliveryPolicy.platformLogistics
  ) {
    const error = new Error(
      "Enable at least one fulfillment method: Customer Pickup, Seller Self Delivery, or Platform Logistics",
    );
    error.statusCode = 400;
    throw error;
  }

  const payload = {
    shopName,
    description,
    address,
    locality,
    pincode,
    city,
    state,
    aadharNumber,
    panNumber,
    gstNumber: gstNumber ? normalizeGstNumber(gstNumber) : undefined,
    accountHolder,
    accountNumber,
    ifsc,
    bankName,
    documents: storeDocuments,
    applicationStatus: "pending",
    isVerified: false,
    isActive: false,
  };

  if (deliveryPolicy) {
    payload.deliveryPolicy = deliveryPolicy;
    payload.schedulingSettings = {
      selfLogistics: deliveryPolicy.sellerDelivery,
    };
  }

  if (banners !== undefined) payload.banners = banners;
  if (storeVideo !== undefined) payload.storeVideo = storeVideo;

  if (parsedLat !== undefined && parsedLng !== undefined) {
    payload.location = {
      type: "Point",
      coordinates: [parsedLng, parsedLat],
    };
  }

  if (parsedRadius !== undefined) {
    payload.serviceRadius = parsedRadius;
  }

  applyCategoriesToStorePayload(payload, parseStoreCategoriesInput(body));

  return payload;
}

// Store logo/banners used to be saved as inline base64 (MBs per store), which made every store read slow.
// A data URL is uploaded and replaced by its hosted URL; on upload failure the original is kept so saving still works.
export async function hostImageIfDataUrl(value, folder = "stores") {
  const m = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(typeof value === "string" ? value : "");
  if (!m) return value;
  try {
    return await uploadToCloudinary(Buffer.from(m[2], "base64"), folder, { mimeType: m[1] });
  } catch (err) {
    console.warn("[hostImageIfDataUrl] upload failed, keeping inline image:", err.message);
    return value;
  }
}
