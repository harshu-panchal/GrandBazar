import jwt from "jsonwebtoken";
import handleResponse from "../utils/helper.js";
import User from "../models/customer.js";
import Seller from "../models/seller.js";
import Admin from "../models/admin.js";
import Store from "../models/store.js";
import LoginActivity from "../models/loginActivity.js";
import { isStoreApproved, loadOwnerStores, pickDefaultActiveStoreId } from "../services/storeService.js";
import { hasSellerModuleAccess } from "../services/sellerPermissionService.js";

async function resolveSellerStoreRecord(req) {
  if (req.user?.role !== "seller") {
    return null;
  }

  const candidateIds = [
    req.user.activeStoreId,
    req.user.id,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  // resolveActiveStore (runs earlier in the seller middleware chain) may
  // have already fetched this exact store — when it did, it stashed the
  // full lean doc on req._resolvedStoreDoc. Reusing it here avoids a
  // second Store.findById for the same document on the same request.
  const cached = req._resolvedStoreDoc;
  if (cached && candidateIds.includes(String(cached._id))) {
    return { store: cached, storeId: String(cached._id) };
  }

  for (const storeId of candidateIds) {
    const store = await Store.findById(storeId)
      .select("isVerified isActive applicationStatus rejectionReason shopName ownerId")
      .lean();
    if (store) {
      return { store, storeId: String(store._id) };
    }
  }

  const ownerId = req.user.accountId || (req.user.subSellerId ? null : req.user.id);
  if (!ownerId) {
    return null;
  }

  const stores = await loadOwnerStores(ownerId, { omitImages: true });
  if (!stores.length) {
    return null;
  }

  const fallbackStoreId = await pickDefaultActiveStoreId(
    { lastActiveStoreId: req.user.activeStoreId },
    stores,
  );
  const fallbackStore =
    stores.find((entry) => String(entry._id) === String(fallbackStoreId)) || stores[0];

  return fallbackStore
    ? { store: fallbackStore, storeId: String(fallbackStore._id) }
    : null;
}

function applyResolvedStoreContext(req, storeId) {
  if (!storeId) return;
  req.user.id = String(storeId);
  req.user.activeStoreId = String(storeId);
}

function extractJwtFromHeaders(req) {
  const authHeader = String(req.headers.authorization || "").trim();
  if (authHeader) {
    const parts = authHeader.split(/\s+/);
    if (parts.length >= 2 && /^bearer$/i.test(parts[0])) {
      return parts[1];
    }

    if (authHeader.split(".").length === 3) {
      return authHeader;
    }
  }

  const xAccessToken = String(req.headers["x-access-token"] || "").trim();
  if (xAccessToken && xAccessToken.split(".").length === 3) {
    return xAccessToken;
  }

  return null;
}

import { updateLastActive } from "../services/loginActivityService.js";

/* ===============================
   Verify Token
================================ */
export const verifyToken = async (req, res, next) => {
  try {
    const token = extractJwtFromHeaders(req);

    if (!token) {
      return handleResponse(res, 401, "Unauthorized, token missing");
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    if (decoded?.purpose === "password_reset") {
      return handleResponse(res, 401, "Invalid or expired token");
    }

    if (decoded.role === "user" || decoded.role === "customer") {
      const userDoc = await User.findById(decoded.id).select("isActive").lean();
      if (userDoc && userDoc.isActive === false) {
        return handleResponse(
          res,
          403,
          "Your account has been suspended or restricted. Please contact customer support.",
        );
      }
    }

    // Root admin/superadmin and custom staff both carry scope: "admin". A
    // staff member's JWT lives up to 7 days (generateToken), so disabling
    // them (set accessExpiresAt to now/a past date) must be checked live on
    // every request here, not only at the next login — otherwise "disable
    // this operator" would silently wait up to 7 days to take effect.
    if (decoded.scope === "admin") {
      const adminDoc = await Admin.findById(decoded.id).select("accessExpiresAt").lean();
      if (adminDoc?.accessExpiresAt && new Date(adminDoc.accessExpiresAt) <= new Date()) {
        return handleResponse(
          res,
          403,
          "Your access has expired or been disabled. Contact the platform owner.",
        );
      }
    }

    // "Force Terminate Session" (Active Sessions screen) flips this one
    // login's LoginActivity row to logged_out — previously that only
    // relabeled the log, since nothing checked it here, so the JWT kept
    // working for its full 7-day life. Tokens issued before this field
    // existed (no `sid`) are let through unchanged rather than force-
    // logging-out everyone already signed in. Applies to every role, not
    // just admin, now that all four auth controllers embed a `sid`.
    if (decoded.sid) {
      const session = await LoginActivity.findById(decoded.sid).select("status").lean();
      if (session && session.status !== "active") {
        return handleResponse(res, 401, "Session terminated. Please log in again.");
      }
    }

    req.user = decoded;

    const activityId = decoded.accountId || decoded.subSellerId || decoded.id;
    if (activityId) {
      updateLastActive(activityId).catch((err) =>
        console.error("Failed to update last active timestamp:", err),
      );
    }

    next();
  } catch (error) {
    // A failed session lookup (database timeout) says nothing about the token.
    if (!(error instanceof jwt.JsonWebTokenError)) {
      console.error("verifyToken could not check the session:", error);
      return handleResponse(res, 503, "Could not verify your session, please try again");
    }
    return handleResponse(res, 401, "Invalid or expired token");
  }
};

/* ===============================
   Optional Verify Token
================================ */
export const optionalVerifyToken = (req, res, next) => {
  try {
    const token = extractJwtFromHeaders(req);

    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded?.purpose === "password_reset" ? null : decoded;
      } catch {
        req.user = null;
      }
    }

    next();
  } catch {
    next();
  }
};

/* ===============================
   Role Based Access
================================ */
export const allowRoles = (...roles) => {
  return (req, res, next) => {
    let authorizedRoles = [...roles];
    if (roles.includes("admin")) {
      authorizedRoles = [...authorizedRoles, "superadmin", "accountant", "assistant"];
      // Any token minted by the admin login carries scope: "admin". That
      // means custom staff roles added at runtime are accepted here without
      // having to extend this list every time a new one is created.
      if (req.user?.scope === "admin") {
        return next();
      }
    }
    if (!authorizedRoles.includes(req.user.role)) {
      return handleResponse(res, 403, "Access denied");
    }
    next();
  };
};

export const allowSuperAdminOnly = (req, res, next) => {
  if (req.user.role !== "admin" && req.user.role !== "superadmin") {
    return handleResponse(res, 403, "Access denied. Only super-administrators can perform this action.");
  }
  next();
};

/* ===============================
   Resolve active store from header (owner multi-store)
================================ */
export const resolveActiveStore = async (req, res, next) => {
  try {
    if (req.user?.role !== "seller") {
      return next();
    }

    const headerStoreId = String(req.headers["x-active-store-id"] || "").trim();
    if (!headerStoreId || !req.user.accountId) {
      return next();
    }

    if (headerStoreId === String(req.user.accountId)) {
      return next();
    }

    if (String(req.user.activeStoreId) === headerStoreId && String(req.user.id) === headerStoreId) {
      return next();
    }

    const store = await Store.findOne({
      _id: headerStoreId,
      ownerId: req.user.accountId,
    })
      .select("-logoUrl -banners")
      .lean();

    if (!store) {
      return next();
    }

    // requireApprovedSeller (runs immediately after this in the seller
    // chain) would otherwise re-fetch this exact document — stash it so it
    // can reuse this fetch instead of querying again.
    req._resolvedStoreDoc = store;
    applyResolvedStoreContext(req, store._id);
    next();
  } catch (error) {
    return handleResponse(res, 500, "Unable to resolve active store");
  }
};

/* ===============================
   Ensure seller can access seller-only operational routes
================================ */
export const requireApprovedSeller = async (req, res, next) => {
  try {
    if (req.user?.role !== "seller") {
      return next();
    }

    // Account-level gate, independent of any individual store's status.
    // A seller whose OWNER ACCOUNT was rejected/deactivated after they
    // already had an approved store must still be blocked here — without
    // this, resolving an already-approved store below would let every
    // request through even though the account itself is no longer valid.
    // Owner and store lookups are independent: run them together (each is a network round trip).
    // businessModel fields ride along so requireBusinessModelChosen/requireSellerOperational need no query of their own.
    const [owner, resolved] = await Promise.all([
      req.user.accountId
        ? Seller.findById(req.user.accountId)
            .select("applicationStatus isVerified isActive rejectionReason businessModel businessModelChosenAt")
            .lean()
        : null,
      resolveSellerStoreRecord(req),
    ]);
    if (req.user.accountId) {
      if (owner) {
        req._sellerBusinessModelDoc = { ...owner, _ownerId: req.user.accountId };
        const ownerStatus =
          owner.applicationStatus || (owner.isVerified ? "approved" : "pending");
        if (ownerStatus === "rejected" || owner.isActive === false) {
          const message =
            ownerStatus === "rejected"
              ? "Your seller account application was rejected. Please contact admin support."
              : "Your seller account has been deactivated. Please contact admin support.";
          return handleResponse(res, 403, message, {
            applicationStatus: ownerStatus,
            isActive: owner.isActive === true,
            rejectionReason: owner.rejectionReason || "",
          });
        }
      }
    }

    if (!resolved?.store) {
      return handleResponse(res, 403, "No store found for this seller account.", {
        applicationStatus: "pending",
      });
    }

    applyResolvedStoreContext(req, resolved.storeId);
    const store = resolved.store;

    if (!isStoreApproved(store)) {
      const applicationStatus =
        store.applicationStatus || (store.isVerified ? "approved" : "pending");
      const message =
        applicationStatus === "rejected"
          ? "Store application rejected. Please contact admin support."
          : "Store is pending admin approval.";

      return handleResponse(res, 403, message, {
        applicationStatus,
        isVerified: store.isVerified === true,
        isActive: store.isActive === true,
        rejectionReason: store.rejectionReason || "",
        shopName: store.shopName || "",
      });
    }

    next();
  } catch (error) {
    return handleResponse(res, 500, "Unable to validate store approval status");
  }
};

export const requireStoreOwner = (req, res, next) => {
  if (req.user?.subSellerId) {
    return handleResponse(res, 403, "Access denied. Only the store owner can perform this action.");
  }
  if (!req.user?.accountId) {
    return handleResponse(res, 403, "Access denied. Only the store owner can perform this action.");
  }
  next();
};

// requireBusinessModelChosen and requireSellerOperational are always used
// back-to-back in every route chain that uses either (verified across
// orderRoutes.js/productRoutes.js/catalogRoutes.js/sellerAuth.js) and both
// independently fetched the same Seller document with overlapping
// projections. Stashing it on req after the first fetch lets the second
// middleware reuse it instead of querying again.
async function getSellerBusinessModelDoc(req, ownerId) {
  if (req._sellerBusinessModelDoc && req._sellerBusinessModelDoc._ownerId === ownerId) {
    return req._sellerBusinessModelDoc;
  }
  const seller = await Seller.findById(ownerId)
    .select("businessModel businessModelChosenAt")
    .lean();
  const doc = seller ? { ...seller, _ownerId: ownerId } : null;
  req._sellerBusinessModelDoc = doc;
  return doc;
}

export const requireBusinessModelChosen = async (req, res, next) => {
  try {
    if (req.user?.role !== "seller") {
      return next();
    }

    if (req.user?.subSellerId) {
      return next();
    }

    const ownerId = req.user?.accountId;
    if (!ownerId) {
      return next();
    }

    const seller = await getSellerBusinessModelDoc(req, ownerId);

    if (!seller?.businessModel) {
      return handleResponse(res, 403, "Please choose a business model before continuing.", {
        businessModelRequired: true,
      });
    }

    next();
  } catch (error) {
    return handleResponse(res, 500, "Unable to validate business model");
  }
};

export const requireSellerOperational = async (req, res, next) => {
  try {
    if (req.user?.role !== "seller" || req.user?.subSellerId) {
      return next();
    }

    const ownerId = req.user?.accountId;
    if (!ownerId) {
      return next();
    }

    const seller = await getSellerBusinessModelDoc(req, ownerId);
    if (!seller?.businessModel) {
      return next();
    }

    if (seller.businessModel === "commission") {
      return next();
    }

    if (seller.businessModel === "subscription") {
      const { isSellerSubscriptionOperational } = await import("../services/subscriptionService.js");
      const operational = await isSellerSubscriptionOperational(ownerId);
      if (!operational) {
        return handleResponse(res, 403, "Active subscription required. Complete payment or renew your plan.", {
          subscriptionRequired: true,
        });
      }
    }

    next();
  } catch (error) {
    return handleResponse(res, 500, "Unable to validate subscription status");
  }
};

export const checkSubSellerPermission = (module, level = "read") => {
  return (req, res, next) => {
    if (!req.user?.subSellerId) {
      return next();
    }

    if (hasSellerModuleAccess(req.user.allowedPermissions || [], module, level)) {
      return next();
    }

    return handleResponse(
      res,
      403,
      `Access denied. You do not have ${level} permission for ${module}.`,
    );
  };
};

export const checkAdminPermission = (permission) => {
  return (req, res, next) => {
    if (req.user?.role === "admin" || req.user?.role === "superadmin") {
      return next();
    }
    // Any admin-scoped token (custom staff roles included) must carry the
    // requested permission on its allowedPermissions list.
    if (req.user?.scope === "admin") {
      const allowed = req.user.allowedPermissions || [];
      if (allowed.includes(permission)) return next();
    }
    return handleResponse(res, 403, `Access denied. Missing permission: ${permission}`);
  };
};

// OR-of-permissions gate: passes if the caller holds ANY one of the given
// keys. Used where a route predates a newer, more specific permission
// namespace (e.g. the Operator tiers' "operations.*" keys) and existing
// roles already granted under the older key must keep working.
export const checkAnyAdminPermission = (...permissions) => {
  return (req, res, next) => {
    if (req.user?.role === "admin" || req.user?.role === "superadmin") {
      return next();
    }
    if (req.user?.scope === "admin") {
      const allowed = req.user.allowedPermissions || [];
      if (permissions.some((permission) => allowed.includes(permission))) return next();
    }
    return handleResponse(
      res,
      403,
      `Access denied. Missing permission: one of [${permissions.join(", ")}]`,
    );
  };
};

// Like checkAdminPermission, but only enforces the gate when the caller is
// actually admin-scoped. A seller/sub-staff caller on the same shared route
// passes through untouched, leaving checkSubSellerPermission further down
// the chain as their sole gate — for routes shared between the seller and
// admin panels (allowRoles("seller", "admin")) where checkAdminPermission
// itself would incorrectly reject every seller request.
export const checkAdminPermissionIfAdminCaller = (permission) => {
  return (req, res, next) => {
    const isAdminScoped =
      req.user?.role === "admin" ||
      req.user?.role === "superadmin" ||
      req.user?.scope === "admin";
    if (!isAdminScoped) return next();
    if (req.user?.role === "admin" || req.user?.role === "superadmin") {
      return next();
    }
    const allowed = req.user?.allowedPermissions || [];
    if (allowed.includes(permission)) return next();
    return handleResponse(res, 403, `Access denied. Missing permission: ${permission}`);
  };
};
