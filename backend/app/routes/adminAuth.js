import express from "express";
import {
    getAdminSellerBusinessModel,
    updateAdminSellerBusinessModel,
    updateAdminSellerCommission,
    listModelSwitchRequests,
    approveModelSwitchRequest,
    rejectModelSwitchRequest,
} from "../controller/admin/sellerBusinessModelController.js";
import {
    listSubscriptionPlans,
    createSubscriptionPlan,
    updateSubscriptionPlan,
    deleteSubscriptionPlan,
    listPaymentRequests,
    approveSubscriptionPaymentRequest,
    rejectSubscriptionPaymentRequest,
    getSubscriptionPaymentSettingsAdmin,
    updateSubscriptionPaymentSettings,
    getSubscriptionOverview,
    listSubscriptionPayments,
    getComplimentarySubscriptions,
    assignComplimentarySubscriptionAdmin,
} from "../controller/admin/subscriptionController.js";
import {
    bootstrapAdmin,
    signupAdmin,
    loginAdmin,
    verifyAdminLoginOtp,
    sendAdminForgotPasswordOtp,
    verifyAdminForgotPasswordOtp,
    resetAdminPassword,
} from "../controller/adminAuthController.js";
import {
    getAdminStorefrontLayout,
    saveAdminStorefrontLayoutDraft,
    publishAdminStorefrontLayout,
} from "../controller/storefrontLayoutController.js";
import {
    getAdminProfile,
    updateAdminProfile,
    updateAdminPassword,
    getAdminStats,
    getDeliveryPartners,
    approveDeliveryPartner,
    rejectDeliveryPartner,
    updateDeliveryPartner,
    getActiveFleet,
    getUnassignedOrders,
    getOpenExceptions,
    acknowledgeExceptionController,
    resolveException,
    getOperatorScorecard,
    getOperationsOrdersOverview,
    acknowledgeOrderController,
    assignOrderToRider,
    resendRiderDetails,
    getAdminWalletData,
    getDeliveryTransactions,
    settleTransaction,
    bulkSettleDelivery,
    getActiveSellers,
    getActiveSellerById,
    getPendingSellers,
    approveSellerApplication,
    rejectSellerApplication,
    createVendorAccount,
    updateSellerStoreSetup,
    resendSellerCredentials,
    inviteSeller,
    listSellerInvites,
    getSellerWithdrawals,
    getDeliveryWithdrawals,
    updateWithdrawalStatus,
    getSellerTransactions,
    getDeliveryCashBalances,
    getRiderCashDetails,
    settleRiderCash,
    getCashSettlementHistory,
    getUsers,
    getUserById,
    updateUser,
    updateUserStatus,
    sendCustomerNotification,
    getSellers,
    getSellerOwners,
    getSellerLocations,
    sendMessageToSeller,
    getPlatformSettings,
    updatePlatformSettings,
     getStaff,
     createStaff,
     updateStaff,
     deleteStaff,
     disableStaff,
     getLoginActivities,
     terminateSession
 } from "../controller/adminController.js";
import {
    listAdminRoles,
    createAdminRole,
    updateAdminRole,
    deleteAdminRole,
    ensureSystemRoles,
} from "../controller/admin/roleController.js";
import {
    adjustPayoutController,
    exportAdminFinanceStatementController,
    getAdminBulkSettlementsController,
    getAdminRefundsController,
    getAdminOrderRefundBreakdownController,
    getAdminFinanceLedgerController,
    getAdminFinancePayoutsController,
    getAdminFinanceSummaryController,
    getEarningsBreakdownController,
    getDeliveryEarningsSummaryController,
    getSellerEarningsSummaryController,
    getDeliverySettingsController,
    processAdminFinancePayoutsController,
    settleSellerPayoutManualController,
    updateDeliverySettingsController,
    holdSellerPayoutController,
    releaseSellerPayoutController,
} from "../controller/adminFinanceController.js";
import {
    assignGuestCourierController,
    resendGuestCourierLinkController,
    revokeGuestCourierController,
    replaceGuestCourierController,
    listGuestCashSettlementsController,
    recordGuestPhysicalCashController,
    searchGuestCourierDirectoryController,
} from "../controller/admin/guestCourierController.js";
import { adminReconcileSellerCommissionController } from "../controller/sellerCodCommissionController.js";
import { getAdminDashboard } from "../controller/admin/dashboardController.js";
import {
    getSystemHealth,
    getSystemTraffic,
    getSystemStorage,
    getSystemDatabase,
} from "../controller/admin/systemHealthController.js";
import {
    getStoreCommission,
    getCityCommission,
    listCityCommissions,
    listCityCommissionOptions,
    deleteCityCommission,
    upsertCityCommissionController,
    updateStoreCommission,
} from "../controller/admin/commissionHierarchyController.js";
import { getAuditLogsController, getRoleAccessAuditLogsController } from "../controller/admin/auditLogController.js";
import {
    getAccountantOverviewController,
    getOrdersGmvController,
    exportOrdersGmvController,
} from "../controller/admin/accountantController.js";
import {
    getExpensesController,
    createExpenseController,
    updateExpenseController,
    deleteExpenseController,
    exportExpensesExcelController,
    exportExpensesZipController,
} from "../controller/admin/expenseController.js";
import {
    getGstTcsSummaryController,
    getTaxFilingRecordsController,
    upsertTaxFilingRecordController,
    deleteTaxFilingRecordController,
} from "../controller/admin/gstTcsController.js";
import { generateAuditPackController } from "../controller/admin/auditPackController.js";
import { requireReason } from "../middleware/requireReasonMiddleware.js";
import {
    createCreditController,
    getApprovalsController,
    approveApprovalController,
    rejectApprovalController,
    getOperatorAuditLogController,
    getOrderTimelineController,
} from "../controller/admin/operationsController.js";
import { getAdminCallLogsController } from "../controller/operatorCallController.js";
import { getBadgeCounts } from "../controller/admin/badgeCountsController.js";
import { getChecklist, toggleChecklistItem } from "../controller/admin/operatorChecklistController.js";
import {
    listCityBillingConfigsController,
    getCityBillingConfigController,
    upsertCityBillingConfigController,
    patchCityBillingStatusController,
    deleteCityBillingConfigController,
    duplicateCityBillingConfigController,
    activateWeatherChargeController,
    deactivateWeatherChargeController,
    addExtraChargeController,
    updateExtraChargeController,
    deleteExtraChargeController,
    previewCityBillingController,
} from "../controller/admin/cityBillingController.js";

import {
    verifyToken,
    allowRoles,
    allowSuperAdminOnly,
    checkAdminPermission,
    checkAnyAdminPermission,
} from "../middleware/authMiddleware.js";
import {
    adminBootstrapRateLimiter,
    authRouteRateLimiter,
    createContentLengthGuard,
    otpRouteRateLimiter,
} from "../middleware/securityMiddlewares.js";

const router = express.Router();

const smallAdminPayload = createContentLengthGuard(
    parseInt(process.env.ADMIN_AUTH_MAX_PAYLOAD_BYTES || "20480", 10),
    "Admin auth payload too large",
);
router.post("/bootstrap", adminBootstrapRateLimiter, smallAdminPayload, bootstrapAdmin);
router.post("/signup", adminBootstrapRateLimiter, smallAdminPayload, signupAdmin);
router.post("/login", authRouteRateLimiter, smallAdminPayload, loginAdmin);
router.post("/login/verify-2fa", authRouteRateLimiter, smallAdminPayload, verifyAdminLoginOtp);

router.post(
    "/forgot-password/send-otp",
    authRouteRateLimiter,
    otpRouteRateLimiter,
    smallAdminPayload,
    sendAdminForgotPasswordOtp,
);
router.post(
    "/forgot-password/verify-otp",
    authRouteRateLimiter,
    otpRouteRateLimiter,
    smallAdminPayload,
    verifyAdminForgotPasswordOtp,
);
router.post(
    "/forgot-password/reset",
    authRouteRateLimiter,
    smallAdminPayload,
    resetAdminPassword,
);

// Profile routes
router.get(
    "/profile",
    verifyToken,
    allowRoles("admin"),
    getAdminProfile
);

router.put(
    "/profile",
    verifyToken,
    allowRoles("admin"),
    updateAdminProfile
);

router.put(
    "/profile/password",
    verifyToken,
    allowRoles("admin"),
    updateAdminPassword
);

router.get(
    "/stats",
    verifyToken,
    allowRoles("admin"),
    getAdminStats
);
router.get(
    "/finance/summary",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet"),
    getAdminFinanceSummaryController,
);
router.get(
    "/finance/ledger",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet"),
    getAdminFinanceLedgerController,
);
router.get(
    "/finance/payouts",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet"),
    getAdminFinancePayoutsController,
);
router.get(
    "/finance/bulk-settlements",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("bulk_settlements"),
    getAdminBulkSettlementsController,
);
router.get(
    "/finance/earnings-breakdown",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet"),
    getEarningsBreakdownController,
);
router.get(
    "/finance/delivery-earnings-summary",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet"),
    getDeliveryEarningsSummaryController,
);
router.get(
    "/finance/seller-earnings-summary",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet"),
    getSellerEarningsSummaryController,
);
router.get(
    "/finance/refunds",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet"),
    getAdminRefundsController,
);
router.get(
    "/finance/orders/:orderId/refunds",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("orders"),
    getAdminOrderRefundBreakdownController,
);
router.get(
    "/audit-logs",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("audit_logs"),
    getAuditLogsController,
);
router.post(
    "/finance/payouts/process",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet.write"),
    processAdminFinancePayoutsController,
);
router.post(
    "/finance/settlement/manual",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet.write"),
    settleSellerPayoutManualController,
);
router.post(
    "/finance/reconcile-seller-cod",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet.write"),
    adminReconcileSellerCommissionController,
);
router.post(
    "/finance/payouts/:payoutId/adjust",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet.write"),
    adjustPayoutController,
);
router.post(
    "/finance/orders/:orderId/hold",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet.write"),
    holdSellerPayoutController,
);
router.post(
    "/finance/orders/:orderId/release",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet.write"),
    releaseSellerPayoutController,
);
router.get(
    "/finance/export-statement",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("wallet"),
    exportAdminFinanceStatementController,
);
router.get(
    "/settings/platform",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("billing"),
    getPlatformSettings
);
router.get(
    "/settings/delivery",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("billing"),
    getDeliverySettingsController,
);
router.put(
    "/settings/delivery",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("billing.write"),
    updateDeliverySettingsController,
);
router.put(
    "/settings/platform",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("billing.write"),
    updatePlatformSettings
);
// Staff/Sub-admin Management Routes
router.get("/staff", verifyToken, allowSuperAdminOnly, getStaff);
router.get("/system-health", verifyToken, allowSuperAdminOnly, getSystemHealth);
router.get("/system-health/traffic", verifyToken, allowSuperAdminOnly, getSystemTraffic);
router.get("/system-health/storage", verifyToken, allowSuperAdminOnly, getSystemStorage);
router.get("/system-health/database", verifyToken, allowSuperAdminOnly, getSystemDatabase);
router.post("/staff", verifyToken, allowSuperAdminOnly, createStaff);
router.put("/staff/:id", verifyToken, allowSuperAdminOnly, updateStaff);
router.delete("/staff/:id", verifyToken, allowSuperAdminOnly, deleteStaff);
router.post("/staff/:id/disable", verifyToken, allowSuperAdminOnly, disableStaff);

// Custom Role Management (admin can define multiple roles with their own
// permission matrices; staff accounts are then assigned to one of them).
router.get("/roles", verifyToken, allowSuperAdminOnly, listAdminRoles);
router.post("/roles", verifyToken, allowSuperAdminOnly, createAdminRole);
router.put("/roles/:id", verifyToken, allowSuperAdminOnly, updateAdminRole);
router.delete("/roles/:id", verifyToken, allowSuperAdminOnly, deleteAdminRole);
router.get("/roles/access-logs", verifyToken, allowSuperAdminOnly, getRoleAccessAuditLogsController);
router.post("/roles/ensure-system", verifyToken, allowSuperAdminOnly, ensureSystemRoles);

// Customer registry (backs CustomerManagement.jsx, the "customers"
// permission) — allowRoles("admin") alone admits any scope:"admin" token
// with no further check, so every operator tier could read/edit/disable any
// customer regardless of whether they actually hold "customers". Matches
// the checkAdminPermission("sellers") pattern already used below.
router.get("/users", verifyToken, allowRoles("admin"), checkAdminPermission("customers"), getUsers);
router.get("/users/:id", verifyToken, allowRoles("admin"), checkAdminPermission("customers"), getUserById);
router.put("/users/:id", verifyToken, allowRoles("admin"), checkAdminPermission("customers"), updateUser);
router.patch("/users/:id/status", verifyToken, allowRoles("admin"), checkAdminPermission("customers"), updateUserStatus);
router.post("/users/:id/notify", verifyToken, allowRoles("admin"), checkAdminPermission("customers"), sendCustomerNotification);
// Active Sessions (backs SessionMonitor.jsx) — the frontend already treats
// this as true-Admin-only (the "staff" permission sentinel in
// modules/admin/routes/index.jsx resolves to isSuperAdminOrAdmin, it's never
// a grantable operator permission); the backend never enforced that.
// allowSuperAdminOnly matches the Role Management routes above and closes
// the gap — found live: an L1 operator could terminate the Platform Owner's
// own active session.
router.get("/login-activities", verifyToken, allowSuperAdminOnly, getLoginActivities);
router.delete("/login-activities/:id", verifyToken, allowSuperAdminOnly, terminateSession);
router.get("/sellers", verifyToken, allowRoles("admin"), checkAdminPermission("sellers"), getSellers);
router.get("/sellers/owners", verifyToken, allowRoles("admin"), checkAdminPermission("sellers"), getSellerOwners);
router.get("/sellers/locations", verifyToken, allowRoles("admin"), checkAdminPermission("sellers"), getSellerLocations);
router.get("/sellers/active", verifyToken, allowRoles("admin"), checkAdminPermission("sellers"), getActiveSellers);
router.get("/sellers/active/:id", verifyToken, allowRoles("admin"), checkAdminPermission("sellers"), getActiveSellerById);
router.get("/badge-counts", verifyToken, allowRoles("admin"), getBadgeCounts);
router.get("/sellers/pending", verifyToken, allowRoles("admin"), checkAdminPermission("sellers"), getPendingSellers);
router.post("/sellers/create", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), createVendorAccount);
router.put("/sellers/:id/store-setup", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), updateSellerStoreSetup);
router.get("/sellers/:id/storefront-layout", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), getAdminStorefrontLayout);
router.put("/sellers/:id/storefront-layout/draft", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), saveAdminStorefrontLayoutDraft);
router.post("/sellers/:id/storefront-layout/publish", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), publishAdminStorefrontLayout);
router.post("/sellers/:id/resend-credentials", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), resendSellerCredentials);
router.post("/sellers/:id/message", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), sendMessageToSeller);
router.post("/sellers/invite", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), inviteSeller);
router.get("/sellers/invites", verifyToken, allowRoles("admin"), checkAdminPermission("sellers"), listSellerInvites);
router.patch("/sellers/approve/:id", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), approveSellerApplication);
router.delete("/sellers/reject/:id", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), rejectSellerApplication);
router.get("/sellers/:id/business-model", verifyToken, allowRoles("admin"), checkAdminPermission("sellers"), getAdminSellerBusinessModel);
router.put("/sellers/:id/business-model", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), updateAdminSellerBusinessModel);
router.put("/sellers/:id/commission", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), updateAdminSellerCommission);
router.get("/stores/:id/commission", verifyToken, allowRoles("admin"), checkAdminPermission("billing"), getStoreCommission);
router.put("/stores/:id/commission", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), updateStoreCommission);
router.get("/commissions/cities", verifyToken, allowRoles("admin"), checkAdminPermission("billing"), listCityCommissions);
// Static path must be registered before the ":cityKey" routes.
router.get("/commissions/cities/options", verifyToken, allowRoles("admin"), checkAdminPermission("billing"), listCityCommissionOptions);
router.get("/commissions/cities/:cityKey", verifyToken, allowRoles("admin"), checkAdminPermission("billing"), getCityCommission);
router.delete("/commissions/cities/:cityKey", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), deleteCityCommission);
router.put("/commissions/cities/:cityKey", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), upsertCityCommissionController);

// City-wise billing (delivery / weather / extra charges). Separate from
// city commission above — commission affects seller payout, billing here
// affects customer-facing charges. Both models share cityKey identity.
router.get("/billing/cities", verifyToken, allowRoles("admin"), checkAdminPermission("billing"), listCityBillingConfigsController);
router.get("/billing/cities/:cityKey", verifyToken, allowRoles("admin"), checkAdminPermission("billing"), getCityBillingConfigController);
router.put("/billing/cities/:cityKey", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), upsertCityBillingConfigController);
router.patch("/billing/cities/:cityKey/status", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), patchCityBillingStatusController);
router.delete("/billing/cities/:cityKey", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), deleteCityBillingConfigController);
router.post("/billing/cities/:cityKey/duplicate", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), duplicateCityBillingConfigController);
router.post("/billing/cities/:cityKey/weather/activate", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), activateWeatherChargeController);
router.post("/billing/cities/:cityKey/weather/deactivate", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), deactivateWeatherChargeController);
router.post("/billing/cities/:cityKey/extra-charges", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), addExtraChargeController);
router.put("/billing/cities/:cityKey/extra-charges/:chargeId", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), updateExtraChargeController);
router.delete("/billing/cities/:cityKey/extra-charges/:chargeId", verifyToken, allowRoles("admin"), checkAdminPermission("billing.write"), deleteExtraChargeController);
router.post("/billing/preview", verifyToken, allowRoles("admin"), checkAdminPermission("billing"), previewCityBillingController);
router.get("/sellers/model-switch-requests", verifyToken, allowRoles("admin"), checkAdminPermission("sellers"), listModelSwitchRequests);
router.patch("/sellers/:id/model-switch/approve", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), approveModelSwitchRequest);
router.patch("/sellers/:id/model-switch/reject", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.write"), rejectModelSwitchRequest);

router.get("/subscription/plans", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions"), listSubscriptionPlans);
router.post("/subscription/plans", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions_write"), createSubscriptionPlan);
router.put("/subscription/plans/:id", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions_write"), updateSubscriptionPlan);
router.delete("/subscription/plans/:id", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions_write"), deleteSubscriptionPlan);
router.get("/subscription/payment-requests", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions"), listPaymentRequests);
router.patch("/subscription/payment-requests/:id/approve", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions_write"), approveSubscriptionPaymentRequest);
router.patch("/subscription/payment-requests/:id/reject", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions_write"), rejectSubscriptionPaymentRequest);
router.get("/subscription/payment-settings", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions"), getSubscriptionPaymentSettingsAdmin);
router.put("/subscription/payment-settings", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions_write"), updateSubscriptionPaymentSettings);
router.get("/subscription/overview", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions"), getSubscriptionOverview);
router.get("/subscription/payments", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions"), listSubscriptionPayments);
router.get("/subscription/complimentary", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions"), getComplimentarySubscriptions);
router.post("/subscription/complimentary", verifyToken, allowRoles("admin"), checkAdminPermission("sellers.subscriptions_write"), assignComplimentarySubscriptionAdmin);

router.get(
    "/delivery-partners",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("delivery"),
    getDeliveryPartners
);

router.patch(
    "/delivery-partners/approve/:id",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("delivery.write"),
    approveDeliveryPartner
);

router.delete(
    "/delivery-partners/reject/:id",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("delivery.write"),
    rejectDeliveryPartner
);

router.put(
    "/delivery-partners/:id",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("delivery.write"),
    updateDeliveryPartner
);

// Both the Delivery-team console and the Operations Console's L1 "monitor"
// tier read these same two live-orders/fleet panels — operator_l1 only ever
// carries operations.monitor (seeded with no "delivery" permission at all),
// so gating on "delivery" alone 403'd these for every L1 operator, which
// Promise.all in OperationsConsole.jsx turned into the whole console failing
// to load for them.
router.get("/active-fleet", verifyToken, allowRoles("admin"), checkAnyAdminPermission("delivery", "operations.monitor"), getActiveFleet);
router.get("/unassigned-orders", verifyToken, allowRoles("admin"), checkAnyAdminPermission("delivery", "operations.monitor"), getUnassignedOrders);
router.get("/exceptions", verifyToken, allowRoles("admin"), checkAnyAdminPermission("operations.monitor", "operations.intervene", "operations.manage_shops", "operations.payments"), getOpenExceptions);
router.post("/exceptions/:id/acknowledge", verifyToken, allowRoles("admin"), checkAnyAdminPermission("operations.monitor", "operations.intervene", "operations.manage_shops", "operations.payments"), acknowledgeExceptionController);
router.post("/exceptions/:id/resolve", verifyToken, allowRoles("admin"), checkAnyAdminPermission("operations.monitor", "operations.intervene", "operations.manage_shops", "operations.payments"), resolveException);

// BRD OPR-52: cross-operator reporting, Admin-only (matches the Phase 5
// approvals-queue decision — this is about an operator, not for one).
router.get("/operations/scorecard", verifyToken, allowSuperAdminOnly, getOperatorScorecard);

// Dense per-order dashboard table (BRD OPR-04/80/84), any operations tier.
router.get(
  "/operations/orders-overview",
  verifyToken,
  allowRoles("admin"),
  checkAnyAdminPermission("operations.monitor", "operations.intervene", "operations.manage_shops", "operations.payments"),
  getOperationsOrdersOverview,
);
router.post(
  "/orders/:orderId/acknowledge",
  verifyToken,
  allowRoles("admin"),
  checkAnyAdminPermission("operations.monitor", "operations.intervene", "operations.manage_shops", "operations.payments"),
  acknowledgeOrderController,
);
router.post("/orders/:orderId/assign-rider", verifyToken, allowRoles("admin"), checkAnyAdminPermission("delivery.write", "operations.intervene"), requireReason, assignOrderToRider);
router.post("/orders/:orderId/resend-rider-details", verifyToken, allowRoles("admin"), checkAnyAdminPermission("delivery.write", "operations.intervene"), resendRiderDetails);
router.post("/orders/:orderId/assign-guest-courier", verifyToken, allowRoles("admin"), checkAnyAdminPermission("delivery.write", "operations.intervene"), requireReason, assignGuestCourierController);
router.get("/guest-courier-directory", verifyToken, allowRoles("admin"), checkAnyAdminPermission("delivery.write", "operations.intervene"), searchGuestCourierDirectoryController);
router.post("/guest-couriers/:assignmentId/resend", verifyToken, allowRoles("admin"), checkAnyAdminPermission("delivery.write", "operations.intervene"), requireReason, resendGuestCourierLinkController);
router.post("/guest-couriers/:assignmentId/revoke", verifyToken, allowRoles("admin"), checkAnyAdminPermission("delivery.write", "operations.intervene"), requireReason, revokeGuestCourierController);
router.post("/guest-couriers/:assignmentId/replace", verifyToken, allowRoles("admin"), checkAnyAdminPermission("delivery.write", "operations.intervene"), requireReason, replaceGuestCourierController);
router.get("/wallet-data", verifyToken, allowRoles("admin"), checkAdminPermission("wallet"), getAdminWalletData);

// Delivery Payouts / Funds
router.get("/delivery-transactions", verifyToken, allowRoles('admin'), checkAdminPermission("delivery"), getDeliveryTransactions);
router.put("/transactions/:id/settle", verifyToken, allowRoles("admin"), checkAdminPermission("delivery.write"), settleTransaction);
router.put("/transactions/bulk-settle-delivery", verifyToken, allowRoles("admin"), checkAdminPermission("delivery.write"), bulkSettleDelivery);

// Cash Collection Hub
router.get("/delivery-cash", verifyToken, allowRoles("admin"), checkAdminPermission("cash_collection"), getDeliveryCashBalances);
router.get("/rider-cash-details/:id", verifyToken, allowRoles("admin"), checkAdminPermission("cash_collection"), getRiderCashDetails);
router.post("/settle-cash", verifyToken, allowRoles("admin"), checkAdminPermission("cash_collection.write"), settleRiderCash);
router.get("/cash-history", verifyToken, allowRoles("admin"), checkAdminPermission("cash_collection"), getCashSettlementHistory);
router.get("/guest-cod-settlements", verifyToken, allowRoles("admin"), checkAdminPermission("cash_collection"), listGuestCashSettlementsController);
router.post("/guest-cod-settlements/:assignmentId/physical-receipt", verifyToken, allowRoles("admin"), checkAdminPermission("cash_collection.write"), recordGuestPhysicalCashController);

// Seller Withdrawal Management
router.get("/seller-withdrawals", verifyToken, allowRoles("admin"), checkAdminPermission("withdrawals"), getSellerWithdrawals);
router.get("/delivery-withdrawals", verifyToken, allowRoles("admin"), checkAdminPermission("withdrawals"), getDeliveryWithdrawals);
router.get("/seller-transactions", verifyToken, allowRoles("admin"), checkAdminPermission("seller_payments"), getSellerTransactions);
router.put("/withdrawals/:id", verifyToken, allowRoles("admin"), checkAdminPermission("withdrawals.write"), updateWithdrawalStatus);

// Platform overview dashboard
router.get(
    "/dashboard",
    verifyToken,
    allowRoles("admin"),
    checkAdminPermission("dashboard"),
    getAdminDashboard
);

// Accountant dashboard — reconciliation overview + Orders/GMV report.
// Gated by its own "accountant" permission since it's a bespoke aggregate
// view spanning orders/payments/refunds/payouts, not a thin wrapper over
// one existing resource's permission.
router.get("/accountant/overview", verifyToken, allowRoles("admin"), checkAdminPermission("accountant"), getAccountantOverviewController);
router.get("/accountant/orders-gmv", verifyToken, allowRoles("admin"), checkAdminPermission("accountant"), getOrdersGmvController);
router.get("/accountant/orders-gmv/export", verifyToken, allowRoles("admin"), checkAdminPermission("accountant"), exportOrdersGmvController);

// Expenses — platform costs the accountant records and reconciles against
// the bank-balance equation on the Accountant Home screen. Bills are
// uploaded via the existing generic POST /media/upload endpoint; this API
// only ever receives the resulting URL string.
router.get("/expenses", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.expenses"), getExpensesController);
router.post("/expenses", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.expenses_write"), createExpenseController);
router.put("/expenses/:id", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.expenses_write"), updateExpenseController);
router.delete("/expenses/:id", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.expenses_write"), deleteExpenseController);
router.get("/expenses/export/excel", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.expenses"), exportExpensesExcelController);
router.get("/expenses/export/zip", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.expenses"), exportExpensesZipController);

// GST / TCS — estimated output GST on commission/subscription + TCS
// liability, and a manual filing tracker (no GSTN e-filing API exists in
// this codebase; the accountant records what was actually filed).
router.get("/gst-tcs/summary", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.gst_tcs"), getGstTcsSummaryController);
router.get("/gst-tcs/filings", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.gst_tcs"), getTaxFilingRecordsController);
router.post("/gst-tcs/filings", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.gst_tcs_write"), upsertTaxFilingRecordController);
router.delete("/gst-tcs/filings/:id", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.gst_tcs_write"), deleteTaxFilingRecordController);

// Audit Pack — bundles every report above into one ZIP for the CA.
router.get("/accountant/audit-pack", verifyToken, allowRoles("admin"), checkAdminPermission("accountant.audit_pack"), generateAuditPackController);

// Operations Console — Operator-tier credit/refund with Maker-Checker
// escalation, and the unified operator audit log.
router.post("/operations/credits", verifyToken, allowRoles("admin"), checkAdminPermission("operations.intervene"), createCreditController);
// BRD OPR-26/OPR-74: L3 approves L2's escalated requests up to its own
// limit, L4 approves higher values up to its own limit, anything above
// that still only goes to Admin. L3/L4 can now reach this queue; the actual
// per-request limit + self-approval checks live in approvalRequestService
// (listApprovalRequests/approveApprovalRequest), since they depend on the
// specific request's amount/requester, not just the caller's role.
router.get("/operations/approvals", verifyToken, checkAnyAdminPermission("operations.manage_shops", "operations.payments"), getApprovalsController);
router.patch("/operations/approvals/:id/approve", verifyToken, checkAnyAdminPermission("operations.manage_shops", "operations.payments"), approveApprovalController);
router.patch("/operations/approvals/:id/reject", verifyToken, checkAnyAdminPermission("operations.manage_shops", "operations.payments"), rejectApprovalController);
router.get("/operations/audit-log", verifyToken, allowRoles("admin"), checkAdminPermission("operations.monitor"), getOperatorAuditLogController);
// Open to any admin/operator role (Accountant included) — read-only history, not an action.
router.get("/operations/orders/:orderId/timeline", verifyToken, allowRoles("admin"), getOrderTimelineController);
// OPR-14: call-outreach reporting is explicitly "Admin" level in the BRD
// ("Admin can see how many times each operator reached out... export"),
// not delegable to any operator tier.
router.get("/operations/call-logs", verifyToken, allowSuperAdminOnly, getAdminCallLogsController);

// Daily start/end-of-day checklist — self-service, scoped to the caller's
// own operatorId/date, same as every other operator tier gets (no
// operations.* permission needed beyond being an admin-scoped caller).
router.get("/operations/checklist", verifyToken, allowRoles("admin"), getChecklist);
router.put("/operations/checklist", verifyToken, allowRoles("admin"), toggleChecklistItem);

export default router;
