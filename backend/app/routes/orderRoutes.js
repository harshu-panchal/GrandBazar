import express from "express";
import {
  getOrderChatMessages,
  sendOrderChatMessage,
} from "../controller/orderChatController.js";
import {
  placeOrder,
  getMyOrders,
  getOrderDetails,
  reorderOrder,
  cancelOrder,
  approveCancelOrderRequest,
  rejectCancelOrderRequest,
  updateOrderStatus,
  markOrderPackedBySeller,
  resendDeliveryRequestBySeller,
  bulkUpdateOrderStatus,
  getSellerOrders,
  getAvailableOrders,
  acceptOrder,
  skipOrder,
  requestReturn,
  getReturnDetails,
  getSellerReturns,
  approveReturnRequest,
  rejectReturnRequest,
  updateReturnQcStatus,
  assignReturnDelivery,
  acceptReturnPickup,
  rejectReturnPickup,
  updateReturnStatus,
  uploadReturnPickupProof,
  getOrderInvoice,
  revealOrderAddress,
  maskOrderAddress,
} from "../controller/orderController.js";
import {
  createOrderWithFinancialSnapshot,
  markCodCollectedAfterDelivery,
  markOrderDeliveredAndSettle,
  previewCheckoutFinance,
  reconcileCodCashSubmission,
  verifyOnlineOrderPayment,
} from "../controller/orderFinanceController.js";
import {
  lookupCustomerByPhone,
  createPhoneOrderForCustomer,
} from "../controller/adminPhoneOrderController.js";
import { createPhoneOrderForCustomerBySeller } from "../controller/sellerPhoneOrderController.js";
import {
  confirmPickup,
  markArrivedAtStore,
  advanceDeliveryRiderUi,
  requestDeliveryOtp,
  verifyDeliveryOtp,
  requestReturnPickupOtp,
  verifyReturnPickupOtp,
  requestReturnDropOtp,
  verifyReturnDropOtp,
  getReturnDropOtpStatus,
  getOrderRoute,
} from "../controller/orderWorkflowController.js";
import {
  verifyToken,
  optionalVerifyToken,
  allowRoles,
  requireApprovedSeller,
  requireBusinessModelChosen,
  requireSellerOperational,
  resolveActiveStore,
  checkSubSellerPermission,
  checkAdminPermission,
  checkAdminPermissionIfAdminCaller,
  checkAnyAdminPermission,
  allowSuperAdminOnly,
} from "../middleware/authMiddleware.js";
import handleResponse from "../utils/helper.js";
import {
  initiateCallController,
  logCallController,
  getOrderCallsController,
  addOrderNoteController,
  correctOrderTimeController,
} from "../controller/operatorCallController.js";
import { escalateOrderController } from "../controller/admin/exceptionQueueController.js";
import {
  getPublicTracking,
  getPublicTrackingRoute,
} from "../services/orderTrackingLinkService.js";
import { requireReason } from "../middleware/requireReasonMiddleware.js";
import {
  getSellerSchedulingSettings,
  updateSellerSchedulingSettings,
  getAvailableDeliverySlots,
  rescheduleOrder,
  requestReschedule,
  approveReschedule,
  rejectReschedule,
  adminRescheduleOrder,
  sellerRescheduleOrder,
  updateDeliveryTimer,
  adjustOrder,
  previewAdjustOrder,
  partialCancelOrder,
  payOrderDifference,
  verifyOrderDifferencePayment,
  approveOrderAdjustmentController,
  rejectOrderAdjustmentController,
  addOrderItems,
  approveItemAdditionController,
  rejectItemAdditionController,
  requestProductReplacement,
  reviewProductReplacement,
  splitOrderDelivery,
  updateSplitDeliveryStatus,
  getOrderModificationHistory,
  createDispute,
  resolveDisputeHandler,
  listDisputesHandler,
  getOrderDispute,
  createCampaign,
  updateCampaign,
  listCampaigns,
  listCustomerCampaigns,
  getCampaignDetail,
  cancelCampaign,
  createAdminAdvanceBooking,
  listAdminAdvanceBookings,
  updateAdminAdvanceBooking,
  deleteAdminAdvanceBooking,
  cancelAdminAdvanceBooking,
  updateSelfLogisticsStatus,
  adminLogisticsOverride,
  getReassignCandidates,
  adminReassignOrder,
} from "../controller/orderLifecycleController.js";
import {
  getDeliveryOptionsForStore,
  getSellerDeliveryPolicy,
  updateSellerDeliveryPolicy,
  sellerMarkReadyForPickup,
  customerVerifyPickup,
  sellerVerifyPickup,
  getPickupStatus,
  sellerResendPickupOtp,
  sellerResendDeliveryOtp,
  adminGetStoreDeliveryPolicy,
  adminUpdateStoreDeliveryPolicy,
} from "../controller/deliveryPolicyController.js";
import {
  assignSellerGuestCourier,
  replaceSellerGuestCourier,
  resendSellerGuestCourier,
  revokeSellerGuestCourier,
  searchSellerGuestCouriers,
} from "../controller/sellerGuestCourierController.js";

const router = express.Router();

// Public (no login): the signed token in the WhatsApp tracking link is the credential.
router.get("/track/:token", async (req, res) => {
  try {
    return handleResponse(res, 200, "Tracking fetched", await getPublicTracking(req.params.token));
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
});
router.get("/track/:token/route", async (req, res) => {
  try {
    return handleResponse(res, 200, "Route", await getPublicTrackingRoute(req.params.token, req.query));
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
});
const sellerOrderChain = [verifyToken, allowRoles("admin", "seller"), resolveActiveStore, requireApprovedSeller, requireBusinessModelChosen, requireSellerOperational];
const sellerOrdersReadChain = [...sellerOrderChain, checkSubSellerPermission("orders", "read")];
const sellerOrdersWriteChain = [...sellerOrderChain, checkSubSellerPermission("orders", "write")];
const sellerReturnsReadChain = [...sellerOrderChain, checkSubSellerPermission("returns", "read")];
const sellerReturnsWriteChain = [...sellerOrderChain, checkSubSellerPermission("returns", "write")];
const sellerSchedulingReadChain = [...sellerOrderChain, checkSubSellerPermission("scheduling", "read")];
const sellerSchedulingWriteChain = [...sellerOrderChain, checkSubSellerPermission("scheduling", "write")];
const sellerCampaignReadChain = [...sellerOrderChain, checkSubSellerPermission("campaigns", "read")];
const sellerCampaignWriteChain = [...sellerOrderChain, checkSubSellerPermission("campaigns", "write")];
const sellerAdjustWriteChain = [...sellerOrderChain, checkSubSellerPermission("adjustments", "write")];
const sellerTrackingWriteChain = [...sellerOrderChain, checkSubSellerPermission("tracking", "write")];

// Seller/operator "create order on behalf of a customer during a phone
// call" flow, scoped to the acting store's own catalog. Owner accounts
// bypass checkSubSellerPermission automatically (no subSellerId on their
// token); sub-staff need orders:write — same gate as every other seller
// order-mutating route, no new permission key.
router.get(
  "/seller/phone-order/lookup-customer",
  ...sellerOrdersWriteChain,
  lookupCustomerByPhone,
);
router.post(
  "/seller/phone-order",
  ...sellerOrdersWriteChain,
  createPhoneOrderForCustomerBySeller,
);

// Finance-aware checkout/order flow
router.post(
  "/checkout/preview",
  verifyToken,
  allowRoles("customer", "user", "admin"),
  previewCheckoutFinance,
);
router.post(
  "/",
  verifyToken,
  allowRoles("customer", "user", "admin"),
  createOrderWithFinancialSnapshot,
);
router.post(
  "/:id/payment/verify-online",
  verifyToken,
  allowRoles("customer", "user", "admin"),
  verifyOnlineOrderPayment,
);

// Admin/operator "create order on behalf of a customer during a phone call"
// flow. Gated by a permission key (not hardcoded to admin/superadmin) so it
// can be granted to a custom staff role via the existing AdminRole system.
router.get(
  "/admin/phone-order/lookup-customer",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("orders.create_phone_order"),
  lookupCustomerByPhone,
);
router.post(
  "/admin/phone-order",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("orders.create_phone_order"),
  createPhoneOrderForCustomer,
);
router.post(
  "/:id/cod/mark-collected",
  verifyToken,
  allowRoles("delivery", "admin"),
  markCodCollectedAfterDelivery,
);
router.post(
  "/:id/delivered",
  verifyToken,
  allowRoles("delivery", "admin", "seller"),
  requireApprovedSeller,
  markOrderDeliveredAndSettle,
);
router.post(
  "/:id/cod/reconcile",
  verifyToken,
  allowRoles("delivery", "admin"),
  reconcileCodCashSubmission,
);

// Customer routes
router.post(
  "/place",
  verifyToken,
  allowRoles("customer", "user", "admin"),
  placeOrder,
);
router.get("/my-orders", verifyToken, getMyOrders);
router.get("/details/:orderId", verifyToken, getOrderDetails);
router.post("/:orderId/reorder", verifyToken, allowRoles("customer", "user"), reorderOrder);
router.get("/:orderId/invoice/:type", verifyToken, getOrderInvoice);
router.put("/cancel/:orderId", verifyToken, cancelOrder);
// Same gap as C4 (orders/status, partial-cancel): no permission check beyond
// allowRoles("admin") existed here, so any operator tier — including L1 —
// could approve or reject a customer's cancellation request (which runs a
// refund), bypassing the whole L2+ money-limit/approval system entirely.
// Same "L2 and above" bucket as partial-cancel/adjust (closest BRD analog:
// OPR-70's suggested default "L2 requests, L3 approves").
router.put(
  "/cancel/:orderId/approve",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("orders.adjust_price"),
  approveCancelOrderRequest,
);
router.put(
  "/cancel/:orderId/reject",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("orders.adjust_price"),
  rejectCancelOrderRequest,
);
router.post("/:orderId/returns", verifyToken, requestReturn);
router.get("/:orderId/returns", verifyToken, getReturnDetails);

// Admin/Seller routes
router.get(
  "/seller-orders",
  ...sellerOrdersReadChain,
  getSellerOrders,
);
// sellerOrdersWriteChain is a no-op for any operator-tier token (built for
// sellers: resolveActiveStore/requireApprovedSeller/checkSubSellerPermission
// all early-return next() whenever req.user.role !== "seller" or has no
// subSellerId, which is always true for operators) — so without this gate,
// any scope:"admin" token could update order status regardless of level or
// permission. "operations.monitor" is the baseline every operator tier (and
// only operator tiers / true admin) holds — see systemRoleSeedService.js.
router.put(
  "/status/bulk",
  ...sellerOrdersWriteChain,
  checkAdminPermissionIfAdminCaller("operations.monitor"),
  bulkUpdateOrderStatus,
);
router.put(
  "/status/:orderId",
  ...sellerOrdersWriteChain,
  checkAdminPermissionIfAdminCaller("operations.monitor"),
  updateOrderStatus,
);
// Operator daily-workflow call logging (BRD §4.3/§4.9, OPR-12/13/44/45) —
// any operator tier (every level does this) or true Admin; never sellers/
// customers, so this is its own gate rather than the seller write chain.
const operatorCallGate = checkAnyAdminPermission(
  "operations.monitor",
  "operations.intervene",
  "operations.manage_shops",
  "operations.payments",
);
router.post("/:orderId/calls/initiate", verifyToken, operatorCallGate, initiateCallController);
router.post("/:orderId/calls", verifyToken, operatorCallGate, logCallController);
router.get("/:orderId/calls", verifyToken, operatorCallGate, getOrderCallsController);
// Internal note + escalate: same gate as calls — every operator tier does these.
router.post("/:orderId/notes", verifyToken, operatorCallGate, addOrderNoteController);
router.post("/:orderId/escalate", verifyToken, operatorCallGate, escalateOrderController);
// Time correction needs operations.intervene — mirrors the mock's L2+ gating of "fix_time".
router.put(
  "/:orderId/correct-time",
  verifyToken,
  checkAnyAdminPermission("operations.intervene", "operations.manage_shops", "operations.payments"),
  correctOrderTimeController,
);

router.put(
  "/:orderId/seller-packed",
  ...sellerOrdersWriteChain,
  markOrderPackedBySeller,
);
router.put(
  "/:orderId/resend-delivery-request",
  ...sellerOrdersWriteChain,
  resendDeliveryRequestBySeller,
);
router.get("/seller/guest-couriers", ...sellerOrdersWriteChain, allowRoles("seller"), searchSellerGuestCouriers);
router.post("/seller/orders/:orderId/guest-courier", ...sellerOrdersWriteChain, allowRoles("seller"), assignSellerGuestCourier);
router.post("/seller/orders/guest-couriers/:assignmentId/resend", ...sellerOrdersWriteChain, allowRoles("seller"), resendSellerGuestCourier);
router.post("/seller/orders/guest-couriers/:assignmentId/revoke", ...sellerOrdersWriteChain, allowRoles("seller"), revokeSellerGuestCourier);
router.post("/seller/orders/guest-couriers/:assignmentId/replace", ...sellerOrdersWriteChain, allowRoles("seller"), replaceSellerGuestCourier);
router.get(
  "/seller-returns",
  ...sellerReturnsReadChain,
  getSellerReturns,
);
router.get("/seller/returns/guest-couriers", ...sellerReturnsWriteChain, allowRoles("seller"), searchSellerGuestCouriers);
router.post("/seller/returns/:orderId/guest-courier", ...sellerReturnsWriteChain, allowRoles("seller"), assignSellerGuestCourier);
router.post("/seller/returns/guest-couriers/:assignmentId/resend", ...sellerReturnsWriteChain, allowRoles("seller"), resendSellerGuestCourier);
router.post("/seller/returns/guest-couriers/:assignmentId/revoke", ...sellerReturnsWriteChain, allowRoles("seller"), revokeSellerGuestCourier);
router.post("/seller/returns/guest-couriers/:assignmentId/replace", ...sellerReturnsWriteChain, allowRoles("seller"), replaceSellerGuestCourier);
router.put(
  "/returns/:orderId/approve",
  ...sellerReturnsWriteChain,
  approveReturnRequest,
);
router.put(
  "/returns/:orderId/reject",
  ...sellerReturnsWriteChain,
  rejectReturnRequest,
);
router.put(
  "/returns/:orderId/qc",
  verifyToken,
  allowRoles("admin"),
  updateReturnQcStatus,
);
router.put(
  "/returns/:orderId/assign-delivery",
  ...sellerReturnsWriteChain,
  assignReturnDelivery,
);

// Delivery routes
router.get(
  "/available",
  verifyToken,
  allowRoles("admin", "delivery"),
  getAvailableOrders,
);
router.put(
  "/accept/:orderId",
  verifyToken,
  allowRoles("admin", "delivery"),
  acceptOrder,
);
router.put(
  "/skip/:orderId",
  verifyToken,
  allowRoles("admin", "delivery"),
  skipOrder,
);
router.put(
  "/returns/:orderId/accept-pickup",
  verifyToken,
  allowRoles("admin", "delivery"),
  acceptReturnPickup,
);
router.put(
  "/returns/:orderId/reject-pickup",
  verifyToken,
  allowRoles("admin", "delivery"),
  rejectReturnPickup,
);
router.put(
  "/return-status/:orderId",
  verifyToken,
  allowRoles("admin", "delivery"),
  updateReturnStatus,
);

// Workflow routes — standard delivery
router.post(
  "/workflow/:orderId/pickup/confirm",
  verifyToken,
  allowRoles("delivery", "admin"),
  confirmPickup,
);
router.post(
  "/workflow/:orderId/pickup/ready",
  verifyToken,
  allowRoles("delivery", "admin"),
  markArrivedAtStore,
);
router.post(
  "/workflow/:orderId/rider/advance-ui",
  verifyToken,
  allowRoles("delivery", "admin"),
  advanceDeliveryRiderUi,
);
router.post(
  "/workflow/:orderId/otp/request",
  verifyToken,
  allowRoles("delivery", "admin"),
  requestDeliveryOtp,
);
router.post(
  "/workflow/:orderId/otp/verify",
  verifyToken,
  allowRoles("delivery", "admin"),
  verifyDeliveryOtp,
);

// Workflow routes — return pickup OTP (customer)
router.post(
  "/workflow/:orderId/return-otp/request",
  verifyToken,
  allowRoles("delivery", "admin"),
  requestReturnPickupOtp,
);
router.post(
  "/workflow/:orderId/return-otp/verify",
  verifyToken,
  allowRoles("delivery", "admin"),
  verifyReturnPickupOtp,
);

// Workflow routes — return drop OTP (seller)
router.post(
  "/workflow/:orderId/return-drop-otp/request",
  verifyToken,
  allowRoles("delivery", "admin"),
  requestReturnDropOtp,
);
router.post(
  "/workflow/:orderId/return-drop-otp/verify",
  verifyToken,
  allowRoles("delivery", "admin"),
  verifyReturnDropOtp,
);
// Seller-facing fallback: fetch the currently active return drop OTP in case the
// live socket push / SMS was missed (app backgrounded, reconnect gap, etc.)
router.get(
  "/workflow/:orderId/return-drop-otp",
  ...sellerReturnsReadChain,
  getReturnDropOtpStatus,
);

// Return pickup proof (images + condition)
router.post(
  "/returns/:orderId/pickup-proof",
  verifyToken,
  allowRoles("delivery", "admin"),
  uploadReturnPickupProof,
);

// Route map
router.get(
  "/workflow/:orderId/route",
  verifyToken,
  allowRoles("customer", "user", "delivery", "seller", "admin"),
  resolveActiveStore,
  checkSubSellerPermission("tracking", "read"),
  requireApprovedSeller,
  getOrderRoute,
);

// Delivery Boy & Customer Order Chat
router.get(
  "/:orderId/chat",
  verifyToken,
  allowRoles("customer", "user", "delivery", "admin"),
  getOrderChatMessages
);
router.post(
  "/:orderId/chat",
  verifyToken,
  allowRoles("customer", "user", "delivery", "admin"),
  sendOrderChatMessage
);

// Scheduling & delivery windows
router.get("/delivery-options", verifyToken, getDeliveryOptionsForStore);
router.get(
  "/delivery-policy",
  ...sellerSchedulingReadChain,
  getSellerDeliveryPolicy,
);
router.put(
  "/delivery-policy",
  ...sellerSchedulingWriteChain,
  updateSellerDeliveryPolicy,
);
router.get("/scheduling/slots", verifyToken, getAvailableDeliverySlots);
router.get(
  "/scheduling/settings",
  ...sellerSchedulingReadChain,
  getSellerSchedulingSettings,
);
router.put(
  "/scheduling/settings",
  ...sellerSchedulingWriteChain,
  updateSellerSchedulingSettings,
);

// Rescheduling
router.put("/reschedule/:orderId", verifyToken, allowRoles("customer", "user"), rescheduleOrder);
router.post(
  "/reschedule/:orderId/request",
  verifyToken,
  allowRoles("customer", "user"),
  requestReschedule,
);
router.put(
  "/reschedule/:orderId/approve",
  verifyToken,
  allowRoles("seller", "admin"),
  resolveActiveStore,
  checkSubSellerPermission("scheduling", "write"),
  requireApprovedSeller,
  approveReschedule,
);
router.put(
  "/reschedule/:orderId/reject",
  verifyToken,
  allowRoles("seller", "admin"),
  resolveActiveStore,
  checkSubSellerPermission("scheduling", "write"),
  requireApprovedSeller,
  rejectReschedule,
);
router.put(
  "/reschedule/:orderId/admin",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("orders.reschedule"),
  adminRescheduleOrder,
);
router.put(
  "/reschedule/:orderId/seller",
  ...sellerSchedulingWriteChain,
  sellerRescheduleOrder,
);

// Manual override of one order's delivery start time / limit (seller own orders, admin any)
router.put(
  "/:orderId/delivery-timer",
  verifyToken,
  allowRoles("seller", "admin"),
  requireApprovedSeller,
  // Staff (e.g. operators) need either permission; root admins and sellers pass through.
  (req, res, next) => {
    const u = req.user || {};
    if (u.scope !== "admin" || u.role === "admin" || u.role === "superadmin") return next();
    const allowed = u.allowedPermissions || [];
    if (allowed.includes("orders.reschedule") || allowed.includes("operations.intervene")) return next();
    return handleResponse(res, 403, "Access denied. Missing permission: operations.intervene");
  },
  checkSubSellerPermission("scheduling", "write"),
  updateDeliveryTimer,
);

// Price adjustments
router.put(
  "/:orderId/adjust",
  verifyToken,
  allowRoles("seller", "admin"),
  requireApprovedSeller,
  checkAdminPermissionIfAdminCaller("orders.adjust_price"),
  checkSubSellerPermission("adjustments", "write"),
  adjustOrder,
);
router.post(
  "/:orderId/adjust-preview",
  verifyToken,
  allowRoles("seller", "admin"),
  requireApprovedSeller,
  checkAdminPermissionIfAdminCaller("orders.adjust_price"),
  checkSubSellerPermission("adjustments", "write"),
  previewAdjustOrder,
);
router.put(
  "/:orderId/partial-cancel",
  verifyToken,
  allowRoles("seller", "admin"),
  requireApprovedSeller,
  // Same gap as /status/:orderId above: no permission check previously
  // existed for an operator-tier caller here at all. BRD: partial cancel is
  // "L2 and above", same bucket as adjust/replace, hence the same permission.
  checkAdminPermissionIfAdminCaller("orders.adjust_price"),
  checkSubSellerPermission("adjustments", "write"),
  partialCancelOrder,
);
router.post(
  "/:orderId/pay-difference",
  verifyToken,
  allowRoles("customer", "user"),
  payOrderDifference,
);
router.post(
  "/:orderId/pay-difference/verify",
  verifyToken,
  allowRoles("customer", "user"),
  verifyOrderDifferencePayment,
);
router.post(
  "/:orderId/adjustment/approve",
  verifyToken,
  allowRoles("customer", "user"),
  approveOrderAdjustmentController,
);
router.post(
  "/:orderId/adjustment/reject",
  verifyToken,
  allowRoles("customer", "user"),
  rejectOrderAdjustmentController,
);
router.post(
  "/:orderId/add-items",
  verifyToken,
  allowRoles("customer", "user"),
  addOrderItems,
);
router.post(
  "/:orderId/item-addition/approve",
  ...sellerAdjustWriteChain,
  // Same gap as partial-cancel above: sellerAdjustWriteChain is a no-op for
  // any operator-tier token, so nothing previously stopped L1 from calling
  // this directly.
  checkAdminPermissionIfAdminCaller("orders.adjust_price"),
  approveItemAdditionController,
);
router.post(
  "/:orderId/item-addition/reject",
  ...sellerAdjustWriteChain,
  checkAdminPermissionIfAdminCaller("orders.adjust_price"),
  rejectItemAdditionController,
);
router.post(
  "/:orderId/replacements",
  verifyToken,
  allowRoles("seller", "admin"),
  requireApprovedSeller,
  checkAdminPermissionIfAdminCaller("orders.replacement"),
  checkSubSellerPermission("adjustments", "write"),
  requestProductReplacement,
);
router.put(
  "/:orderId/replacements/:requestId/review",
  verifyToken,
  allowRoles("customer", "user"),
  reviewProductReplacement,
);
router.post(
  "/:orderId/split-delivery",
  verifyToken,
  allowRoles("seller", "admin"),
  requireApprovedSeller,
  checkAdminPermissionIfAdminCaller("orders.split_delivery"),
  checkSubSellerPermission("adjustments", "write"),
  splitOrderDelivery,
);
router.put(
  "/:orderId/split-delivery/:splitId/status",
  verifyToken,
  allowRoles("seller", "admin"),
  requireApprovedSeller,
  checkAdminPermissionIfAdminCaller("orders.split_delivery"),
  checkSubSellerPermission("adjustments", "write"),
  updateSplitDeliveryStatus,
);
router.get(
  "/:orderId/modifications",
  verifyToken,
  allowRoles("customer", "user", "seller", "admin"),
  resolveActiveStore,
  checkSubSellerPermission("adjustments", "read"),
  getOrderModificationHistory,
);

// Disputes — DEPRECATED (Phase 8): superseded by the Complaint Window
// (/api/complaints/*). Kept for legacy/external callers during transition.
router.post(
  "/:orderId/dispute",
  verifyToken,
  allowRoles("customer", "user", "seller", "admin"),
  createDispute,
);
router.get("/:orderId/dispute", verifyToken, getOrderDispute);
router.get(
  "/disputes",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("disputes:read"),
  listDisputesHandler,
);
router.put(
  "/disputes/:disputeId/resolve",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("disputes:write"),
  resolveDisputeHandler,
);

// Pre-order / advance booking campaigns
router.get("/campaigns/active", optionalVerifyToken, listCustomerCampaigns);
router.get("/campaigns/:campaignId", optionalVerifyToken, getCampaignDetail);
router.get(
  "/campaigns",
  ...sellerCampaignReadChain,
  listCampaigns,
);
router.post(
  "/campaigns",
  ...sellerCampaignWriteChain,
  createCampaign,
);
router.put(
  "/campaigns/:campaignId",
  ...sellerCampaignWriteChain,
  updateCampaign,
);
router.put(
  "/campaigns/:campaignId/cancel",
  ...sellerCampaignWriteChain,
  cancelCampaign,
);

// Admin advance booking (choose seller + products + booking/delivery windows)
router.get(
  "/admin/advance-bookings",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("marketing"),
  listAdminAdvanceBookings,
);
router.post(
  "/admin/advance-bookings",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("marketing"),
  createAdminAdvanceBooking,
);
router.put(
  "/admin/advance-bookings/:campaignId",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("marketing"),
  updateAdminAdvanceBooking,
);
router.delete(
  "/admin/advance-bookings/:campaignId",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("marketing"),
  deleteAdminAdvanceBooking,
);
router.put(
  "/admin/advance-bookings/:campaignId/cancel",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("marketing"),
  cancelAdminAdvanceBooking,
);

// Self logistics & admin override
router.put(
  "/:orderId/logistics/self",
  ...sellerTrackingWriteChain,
  updateSelfLogisticsStatus,
);
router.put(
  "/:orderId/logistics/override",
  verifyToken,
  allowRoles("admin"),
  checkAnyAdminPermission("logistics:override", "operations.manage_shops"),
  requireReason,
  adminLogisticsOverride,
);

// BRD OPR-17/18: time-boxed PII reveal, available to any operations tier
// (L1-L4) — masking itself is enforced in orderMaskingService regardless of
// which tier opens the window.
router.post(
  "/:orderId/reveal-address",
  verifyToken,
  allowRoles("admin"),
  checkAnyAdminPermission(
    "operations.monitor",
    "operations.intervene",
    "operations.manage_shops",
    "operations.payments",
  ),
  revealOrderAddress,
);
router.post(
  "/:orderId/mask-address",
  verifyToken,
  allowRoles("admin"),
  checkAnyAdminPermission(
    "operations.monitor",
    "operations.intervene",
    "operations.manage_shops",
    "operations.payments",
  ),
  maskOrderAddress,
);

router.get(
  "/:orderId/reassign-candidates",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("operations.manage_shops"),
  getReassignCandidates,
);

router.put(
  "/:orderId/reassign-store",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("operations.manage_shops"),
  requireReason,
  adminReassignOrder,
);

// Customer pickup verification
router.post(
  "/:orderId/pickup/ready",
  ...sellerOrdersWriteChain,
  sellerMarkReadyForPickup,
);
router.post(
  "/:orderId/pickup/verify",
  verifyToken,
  allowRoles("customer", "user"),
  customerVerifyPickup,
);
router.post(
  "/:orderId/pickup/verify-seller",
  ...sellerOrdersWriteChain,
  sellerVerifyPickup,
);
router.get(
  "/:orderId/pickup/status",
  verifyToken,
  allowRoles("customer", "user"),
  getPickupStatus,
);
router.post(
  "/:orderId/pickup/resend-otp",
  ...sellerOrdersWriteChain,
  sellerResendPickupOtp,
);
router.post(
  "/:orderId/delivery/resend-otp",
  ...sellerOrdersWriteChain,
  sellerResendDeliveryOtp,
);
router.get(
  "/stores/:storeId/delivery-policy",
  verifyToken,
  allowRoles("admin"),
  adminGetStoreDeliveryPolicy,
);
router.put(
  "/stores/:storeId/delivery-policy",
  verifyToken,
  allowRoles("admin"),
  checkAdminPermission("logistics:override"),
  adminUpdateStoreDeliveryPolicy,
);

export default router;
