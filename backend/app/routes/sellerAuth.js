import express from "express";
import { cachePublicResponse } from "../middleware/responseCache.js";
import {
    signupSeller,
    loginSeller,
    sendSellerSignupOtp,
    verifySellerSignupOtp,
    sendSellerForgotPasswordOtp,
    verifySellerForgotPasswordOtp,
    resetSellerPassword,
    validateSellerInvite,
} from "../controller/sellerAuthController.js";
import { getSellerProfile, updateSellerProfile, requestWithdrawal, getNearbySellers, getPublicSellerProfile, getSellerDeliverySettings, getStoreAlternatives, getSellerMessages, markSellerMessageRead } from "../controller/sellerController.js";
import { getSellerStats, getSellerEarnings } from "../controller/sellerStatsController.js";
import { getSellerDashboard } from "../controller/seller/dashboardController.js";
import {
    getSellerStaff,
    getSellerStaffOverview,
    createSellerStaff,
    updateSellerStaff,
    deleteSellerStaff
} from "../controller/seller/staffController.js";
import {
    listSellerRoles,
    createSellerRole,
    updateSellerRole,
    deleteSellerRole,
} from "../controller/seller/roleController.js";
import { getSellerWalletSummaryController, getSellerBulkSettlementsController } from "../controller/adminFinanceController.js";
import {
    getSellerCodCommissionSummaryController,
    initiateSellerCodCommissionCheckoutController,
    verifySellerCodCommissionPaymentController,
} from "../controller/sellerCodCommissionController.js";
import {
    createSellerCoupon,
    getSellerCoupons,
    updateSellerCoupon,
    deleteSellerCoupon
} from "../controller/sellerCouponController.js";
import { verifyToken, allowRoles, resolveActiveStore, requireStoreOwner, checkSubSellerPermission, requireBusinessModelChosen, requireSellerOperational } from "../middleware/authMiddleware.js";
import {
    listOwnerStores,
    createStore,
    resubmitStoreKyc,
    getStoreById,
    updateStoreById,
    switchActiveStore,
    toggleStoreActive,
} from "../controller/seller/storeController.js";
import {
    getSellerBusinessModel,
    chooseSellerBusinessModel,
    requestSellerBusinessModelSwitch,
    previewSellerCommission,
} from "../controller/seller/businessModelController.js";
import {
    getSellerSubscriptionPlans,
    getSellerSubscriptionStatus,
    submitSubscriptionPaymentRequest,
    initiateSubscriptionRazorpayPayment,
    verifySubscriptionRazorpayPaymentStatus,
} from "../controller/seller/subscriptionController.js";
import {
    getSellerStorefrontLayout,
    saveSellerStorefrontLayoutDraft,
    publishSellerStorefrontLayout,
    getPublicStorefrontLayout,
} from "../controller/storefrontLayoutController.js";

const allowOwnerOnly = requireStoreOwner;

import {
    authRouteRateLimiter,
    createContentLengthGuard,
    otpRouteRateLimiter,
} from "../middleware/securityMiddlewares.js";
import multer from "multer";

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });
const sellerOtpPayloadGuard = createContentLengthGuard(
    parseInt(process.env.AUTH_MAX_PAYLOAD_BYTES || "16384", 10),
    "Verification payload too large",
);

router.post(
    "/verification/send-otp",
    authRouteRateLimiter,
    otpRouteRateLimiter,
    sellerOtpPayloadGuard,
    sendSellerSignupOtp
);
router.post(
    "/verification/verify-otp",
    authRouteRateLimiter,
    otpRouteRateLimiter,
    sellerOtpPayloadGuard,
    verifySellerSignupOtp
);

router.post(
    "/forgot-password/send-otp",
    authRouteRateLimiter,
    otpRouteRateLimiter,
    sellerOtpPayloadGuard,
    sendSellerForgotPasswordOtp
);
router.post(
    "/forgot-password/verify-otp",
    authRouteRateLimiter,
    otpRouteRateLimiter,
    sellerOtpPayloadGuard,
    verifySellerForgotPasswordOtp
);
router.post(
    "/forgot-password/reset",
    authRouteRateLimiter,
    sellerOtpPayloadGuard,
    resetSellerPassword
);

router.post(
    "/signup",
    upload.any(),
    signupSeller
);
router.post("/login", loginSeller);
router.get("/invite/:token", validateSellerInvite);
router.get("/nearby", getNearbySellers);
router.get("/public/:id", cachePublicResponse(), getPublicSellerProfile);
router.get("/public/:id/storefront-layout", getPublicStorefrontLayout);
router.get("/public/:id/alternatives", getStoreAlternatives);

const sellerAuthChain = [verifyToken, allowRoles("seller"), resolveActiveStore];

// Store management (owner only)
router.get("/stores", ...sellerAuthChain, allowOwnerOnly, listOwnerStores);
router.post("/stores", upload.any(), ...sellerAuthChain, allowOwnerOnly, createStore);
router.patch("/stores/:storeId/kyc-resubmit", upload.any(), ...sellerAuthChain, allowOwnerOnly, resubmitStoreKyc);
router.get("/stores/:storeId", ...sellerAuthChain, allowOwnerOnly, getStoreById);
router.put("/stores/:storeId", ...sellerAuthChain, allowOwnerOnly, updateStoreById);
router.post("/stores/switch", ...sellerAuthChain, allowOwnerOnly, switchActiveStore);
router.patch("/stores/:storeId/toggle-active", ...sellerAuthChain, allowOwnerOnly, toggleStoreActive);

// Business model (owner only — no businessModel gate)
router.get("/business-model", ...sellerAuthChain, allowOwnerOnly, getSellerBusinessModel);
router.post("/business-model/choose", ...sellerAuthChain, allowOwnerOnly, chooseSellerBusinessModel);
router.post("/business-model/request-switch", ...sellerAuthChain, allowOwnerOnly, requestSellerBusinessModelSwitch);
router.get("/commission-preview", ...sellerAuthChain, allowOwnerOnly, previewSellerCommission);

const sellerSubscriptionChain = [...sellerAuthChain, allowOwnerOnly];
router.get("/subscription/plans", ...sellerSubscriptionChain, getSellerSubscriptionPlans);
router.get("/subscription/status", ...sellerSubscriptionChain, getSellerSubscriptionStatus);
router.post("/subscription/pay", ...sellerSubscriptionChain, initiateSubscriptionRazorpayPayment);
router.post("/subscription/payment/verify", ...sellerSubscriptionChain, verifySubscriptionRazorpayPaymentStatus);
router.post(
    "/subscription/payment-request",
    upload.single("proof"),
    ...sellerSubscriptionChain,
    submitSubscriptionPaymentRequest,
);

const sellerOpsChain = [...sellerAuthChain, requireBusinessModelChosen, requireSellerOperational];

// Profile routes
router.get(
    "/profile",
    ...sellerAuthChain,
    getSellerProfile
);
router.get(
    "/delivery-settings",
    ...sellerAuthChain,
    allowOwnerOnly,
    getSellerDeliverySettings
);

router.put(
    "/profile",
    ...sellerAuthChain,
    checkSubSellerPermission("storefront", "write"),
    updateSellerProfile
);
router.get(
    "/storefront-layout",
    ...sellerAuthChain,
    checkSubSellerPermission("storefront", "read"),
    getSellerStorefrontLayout,
);
router.put(
    "/storefront-layout/draft",
    ...sellerAuthChain,
    checkSubSellerPermission("storefront", "write"),
    saveSellerStorefrontLayoutDraft,
);
router.post(
    "/storefront-layout/publish",
    ...sellerAuthChain,
    checkSubSellerPermission("storefront", "write"),
    publishSellerStorefrontLayout,
);

// Analytics & Financials
router.get("/messages", ...sellerAuthChain, getSellerMessages);
router.patch("/messages/:id/read", ...sellerAuthChain, markSellerMessageRead);

router.get("/dashboard", ...sellerOpsChain, checkSubSellerPermission("analytics", "read"), getSellerDashboard);
router.get("/stats", ...sellerOpsChain, checkSubSellerPermission("analytics", "read"), getSellerStats);
router.get("/earnings", ...sellerOpsChain, checkSubSellerPermission("withdrawals", "read"), getSellerEarnings);
router.get("/wallet/summary", ...sellerOpsChain, checkSubSellerPermission("withdrawals", "read"), getSellerWalletSummaryController);
router.get("/cod-commission/summary", ...sellerOpsChain, checkSubSellerPermission("withdrawals", "read"), getSellerCodCommissionSummaryController);
router.post("/cod-commission/initiate", ...sellerOpsChain, checkSubSellerPermission("withdrawals", "write"), initiateSellerCodCommissionCheckoutController);
router.post("/cod-commission/verify", ...sellerOpsChain, checkSubSellerPermission("withdrawals", "write"), verifySellerCodCommissionPaymentController);
router.get("/finance/bulk-settlements", ...sellerOpsChain, checkSubSellerPermission("withdrawals", "read"), getSellerBulkSettlementsController);
router.post("/request-withdrawal", ...sellerOpsChain, checkSubSellerPermission("withdrawals", "write"), requestWithdrawal);

// Coupons
router.post("/coupons", ...sellerOpsChain, checkSubSellerPermission("coupons", "write"), createSellerCoupon);
router.get("/coupons", ...sellerOpsChain, checkSubSellerPermission("coupons", "read"), getSellerCoupons);
router.put("/coupons/:id", ...sellerOpsChain, checkSubSellerPermission("coupons", "write"), updateSellerCoupon);
router.delete("/coupons/:id", ...sellerOpsChain, checkSubSellerPermission("coupons", "write"), deleteSellerCoupon);

// Assistant / role-based access management (owner only)
router.get("/staff/overview", ...sellerAuthChain, allowOwnerOnly, getSellerStaffOverview);
router.get("/staff", ...sellerAuthChain, allowOwnerOnly, getSellerStaff);
router.post("/staff", ...sellerAuthChain, allowOwnerOnly, createSellerStaff);
router.put("/staff/:id", ...sellerAuthChain, allowOwnerOnly, updateSellerStaff);
router.delete("/staff/:id", ...sellerAuthChain, allowOwnerOnly, deleteSellerStaff);

// Custom seller-role management (owner only). Roles can be scoped to a
// single store or to the whole account — staff accounts inherit the role's
// permission list and can override individual modules per staff member.
router.get("/roles", ...sellerAuthChain, allowOwnerOnly, listSellerRoles);
router.post("/roles", ...sellerAuthChain, allowOwnerOnly, createSellerRole);
router.put("/roles/:id", ...sellerAuthChain, allowOwnerOnly, updateSellerRole);
router.delete("/roles/:id", ...sellerAuthChain, allowOwnerOnly, deleteSellerRole);

export default router;
