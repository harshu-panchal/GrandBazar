import express from "express";
import request from "supertest";
import { jest } from "@jest/globals";
import fs from "fs";
import path from "path";

// Mock DB models & external services so we never touch live MongoDB/Redis
jest.unstable_mockModule("../app/models/order.js", () => ({
  default: {
    findOne: jest.fn(() => ({ select: jest.fn(() => ({ lean: jest.fn().mockResolvedValue(null) })) })),
    findOneAndUpdate: jest.fn(),
    findById: jest.fn(),
    countDocuments: jest.fn().mockResolvedValue(0),
    find: jest.fn(() => ({ select: jest.fn(() => ({ lean: jest.fn().mockResolvedValue([]) })) })),
  },
}));
jest.unstable_mockModule("../app/models/customer.js", () => ({
  default: {
    findOne: jest.fn(() => ({ select: jest.fn().mockResolvedValue(null) })),
    findById: jest.fn(),
    create: jest.fn(),
  },
}));
jest.unstable_mockModule("../app/models/coupon.js", () => ({
  default: {
    findOne: jest.fn(),
    findById: jest.fn(),
    find: jest.fn(),
  },
}));

const { validateSchema, sendSignupOtpSchema } = await import("../app/validation/customerAuthValidation.js");
const { default: Customer } = await import("../app/models/customer.js");
const { default: Coupon } = await import("../app/models/coupon.js");
const { default: Delivery } = await import("../app/models/delivery.js");
const { default: FAQ } = await import("../app/models/faq.js");
const { default: Category } = await import("../app/models/category.js");
const { default: rewardValidation } = await import("../app/modules/rewards/reward.validation.js").catch(() => ({ default: null }));

// Helper to read backend source files for static/contract verification where full DB integration isn't mocked
function readBackend(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), "app", relPath), "utf8");
}

describe("Remaining QA Cases — Backend All (User, Seller, Delivery, Admin)", () => {
  // === USER ===
  test("[sno 7] resend OTP cooldown enforced in otpAuthService & customerEmailOtpService", () => {
    const otpSvc = readBackend("services/otpAuthService.js");
    const emailSvc = readBackend("services/customerEmailOtpService.js");
    expect(otpSvc).toMatch(/OTP_RESEND_COOLDOWN_SECONDS/);
    expect(emailSvc).toMatch(/429/);
  });

  test("[sno 12] support ticket route allows guest (optionalVerifyToken) before login", () => {
    const ticketRoutes = readBackend("routes/ticketRoutes.js");
    expect(ticketRoutes).toMatch(/optionalVerifyToken/);
    expect(ticketRoutes).toMatch(/\/create/);
  });

  test("[sno 13,14,15,16] signup flow, duplicate phone/email (409), deleted account re-signup", () => {
    const otpSvc = readBackend("services/otpAuthService.js");
    expect(otpSvc).toMatch(/Phone number is already registered/i);
    expect(otpSvc).toMatch(/already registered/i);
    expect(otpSvc).toMatch(/isActive === false/);
  });

  test("[sno 18,19] referral code validation endpoint & attachReferralOnSignup", () => {
    const rewardRoutes = readBackend("modules/rewards/reward.routes.js");
    const refSvc = readBackend("modules/rewards/services/referralService.js");
    expect(rewardRoutes).toMatch(/validate-referral-code/);
    expect(refSvc).toMatch(/attachReferralOnSignup/);
  });

  test("[sno 551] signup name schema rejects HTML/emojis (currently missing)", () => {
    // Expecting rejection of HTML tags in name; currently Joi only checks min(2).max(80)
    expect(() => validateSchema(sendSignupOtpSchema, { name: "<script>alert(1)</script>", phone: "9876543210" })).toThrow();
  });

  test("[sno 35,39,45,49,51,52] public product/trending/favorite/wishlist/review endpoints exist", () => {
    const prodRoutes = readBackend("routes/productRoutes.js");
    const favRoutes = readBackend("routes/favoriteStoreRoutes.js");
    const wishRoutes = readBackend("routes/wishlistRoutes.js");
    const revRoutes = readBackend("routes/reviewRoutes.js");
    expect(prodRoutes).toMatch(/\/trending/);
    expect(prodRoutes).toMatch(/\/search\/trending/);
    expect(favRoutes).toMatch(/\/toggle/);
    expect(wishRoutes).toMatch(/\/toggle/);
    expect(revRoutes).toMatch(/\/product\/:productId/);
  });

  test("[sno 56,554,555] cartController enforces stock cap, removes 0 qty, blocks negative", () => {
    const cartCtrl = readBackend("controller/cartController.js");
    expect(cartCtrl).toMatch(/left in stock/i);
    expect(cartCtrl).toMatch(/quantity <= 0/);
    expect(cartCtrl).toMatch(/Math\.max\(1/);
  });

  test("[sno 69,80,81,83,84,93,99,301,305,307,309] checkout, slots, pay-link, reorder, chat", () => {
    const orderCtrl = readBackend("controller/orderController.js");
    const payCtrl = readBackend("controller/paymentController.js");
    const chatCtrl = readBackend("controller/orderChatController.js");
    const lifeCtrl = readBackend("controller/orderLifecycleController.js");
    expect(lifeCtrl).toMatch(/getAvailableDeliverySlots/);
    expect(lifeCtrl).toMatch(/payOrderDifference/);
    expect(payCtrl).toMatch(/resolvePhoneOrderPayLinkController/);
    expect(orderCtrl).toMatch(/reorderOrder/);
    expect(chatCtrl).toMatch(/!.*trim\(\)/);
  });

  test("[sno 87] delivery OTP only generated on rider request, not immediately on Out for Delivery", () => {
    const orderCtrl = readBackend("controller/orderController.js");
    const otpSvc = readBackend("services/deliveryOtpService.js");
    // activeDeliveryOtp requires an active OrderOtp record
    expect(orderCtrl).toMatch(/activeDeliveryOtp/);
    expect(otpSvc).toMatch(/generateDeliveryOtp/);
  });

  test("[sno 101,102,104,105,106,108,109,311,315] wallet, referral, profile, review, ticket, settings", () => {
    const custCtrl = readBackend("controller/customerAuthController.js");
    const revCtrl = readBackend("controller/reviewController.js");
    const ticketCtrl = readBackend("controller/ticketController.js");
    expect(custCtrl).toMatch(/transactions/);
    expect(custCtrl).toMatch(/addresses/);
    expect(custCtrl).toMatch(/notificationsEnabled/);
    expect(revCtrl).toMatch(/submitReview/);
    expect(ticketCtrl).toMatch(/createTicket/);
  });

  test("[sno 553] Customer addressSchema enforces 6-digit pincode (currently missing)", () => {
    const addrPath = Customer.schema.path("addresses");
    const pincodePath = addrPath?.schema?.path("pincode");
    const has6DigitValidator = Boolean(pincodePath?.validators?.some((v) => String(v.regexp || "").includes("6") || v.type === "minlength"));
    expect(has6DigitValidator).toBe(true);
  });

  test("[sno 559,561,562,563] complaint & review validation guards", () => {
    const compSvc = readBackend("services/complaintService.js");
    const revCtrl = readBackend("controller/reviewController.js");
    expect(compSvc).toMatch(/A complaint already exists/i);
    expect(revCtrl).toMatch(/rating < 1 \|\| rating > 5/);
  });

  test("[sno 560] complaintService requires reasonText when reason === 'other' (currently missing)", () => {
    const compSvc = readBackend("services/complaintService.js");
    expect(compSvc).toMatch(/reason === ["']other["'].*reasonText/i);
  });

  test("[sno 564] updateCustomerProfile validates email format (currently missing)", () => {
    const custCtrl = readBackend("controller/customerAuthController.js");
    // Check if updateCustomerProfile validates email regex/Joi
    const fnMatch = custCtrl.match(/export const updateCustomerProfile[\s\S]{0,1500}/);
    expect(fnMatch?.[0] || "").toMatch(/email.*regex|isEmail|@.*\\\./i);
  });

  // === SELLER ===
  test("[sno 116,122,123,128,135,136,137,139,145,148,149,150,153,156,160,161,163] seller backend endpoints", () => {
    const storeCtrl = readBackend("controller/storeController.js");
    const prodCtrl = readBackend("controller/productController.js");
    const stockCtrl = readBackend("controller/stockController.js");
    const orderCtrl = readBackend("controller/orderController.js");
    const sellerCtrl = readBackend("controller/sellerController.js");
    const sellerCouponCtrl = readBackend("controller/sellerCouponController.js");
    expect(storeCtrl).toMatch(/createStore/);
    expect(storeCtrl).toMatch(/switchActiveStore/);
    expect(prodCtrl).toMatch(/updateProduct/);
    expect(prodCtrl).toMatch(/toggleSellerProductStatus/);
    expect(stockCtrl).toMatch(/adjustStock/);
    expect(orderCtrl).toMatch(/sanitizeCommissionFieldsForSeller/);
    expect(orderCtrl).toMatch(/resendDeliveryRequestBySeller/);
    expect(orderCtrl).toMatch(/approveReturnRequest/);
    expect(sellerCtrl).toMatch(/requestWithdrawal/);
    expect(sellerCouponCtrl).toMatch(/createSellerCoupon/);
  });

  test("[sno 130] productPublishService enforces salePrice <= MRP (currently missing)", () => {
    const pubSvc = readBackend("services/productPublishService.js");
    expect(pubSvc).toMatch(/salePrice\s*>\s*.*price|mrp/i);
  });

  test("[sno 325] uploadMedia rejects .exe/.txt non-image MIME types (currently missing)", () => {
    const storage = readBackend("utils/localStorage.js");
    expect(storage).toMatch(/fileFilter|allowedMime|image\//i);
  });

  test("[sno 328] deliveryPolicyController rejects closeTime <= openTime (currently missing)", () => {
    const polCtrl = readBackend("controller/deliveryPolicyController.js");
    expect(polCtrl).toMatch(/closeTime.*openTime|openTime.*closeTime/i);
  });

  test("[sno 566,567,568] productFormService & stockController block 0/neg price, neg stock, missing category", () => {
    const formSvc = readBackend("services/productFormService.js");
    const stockCtrl = readBackend("controller/stockController.js");
    expect(formSvc).toMatch(/validateProductFormPayload/);
    expect(stockCtrl).toMatch(/finalStock < 0/);
  });

  test("[sno 570,571] seller reject requires >=10 char reason; pickup OTP rejects wrong OTP (401)", () => {
    const wfSvc = readBackend("services/orderWorkflowService.js");
    const pickupSvc = readBackend("services/customerPickupService.js");
    expect(wfSvc).toMatch(/cancelReason/);
    expect(pickupSvc).toMatch(/Invalid customer pickup OTP/i);
  });

  test("[sno 572,573] sellerCouponController validates 0%/150% and endDate < startDate (currently missing)", () => {
    const scCtrl = readBackend("controller/sellerCouponController.js");
    expect(scCtrl).toMatch(/discountValue\s*>\s*100/);
    expect(scCtrl).toMatch(/validTill\s*<\s*validFrom/);
  });

  test("[sno 574] requestWithdrawal enforces minimum withdrawal amount (currently missing)", () => {
    const sellerCtrl = readBackend("controller/sellerController.js");
    expect(sellerCtrl).toMatch(/MIN_WITHDRAWAL|minimum withdrawal/i);
  });

  test("[sno 575,576] staffController blocks duplicate email/phone & empty permissions", () => {
    const staffCtrl = readBackend("controller/seller/staffController.js");
    expect(staffCtrl).toMatch(/already exists/i);
    expect(staffCtrl).toMatch(/At least one read or write permission is required/i);
  });

  // === DELIVERY ===
  test("[sno 181,185,188,196,342] delivery login, payout calc, confirmPickup, COD deposit, >pending blocked", () => {
    const delAuth = readBackend("controller/deliveryAuthController.js");
    const delCtrl = readBackend("controller/deliveryController.js");
    const codSvc = readBackend("services/codRemittanceService.js");
    expect(delAuth).toMatch(/verifyDeliveryOTP/);
    expect(delCtrl).toMatch(/submitDeliveryCodCashToAdmin/);
    expect(codSvc).toMatch(/createCodRemittanceCheckout/);
  });

  test("[sno 339] getDeliveryStats returns activeOrdersCount (currently missing)", () => {
    const delCtrl = readBackend("controller/deliveryController.js");
    const fnMatch = delCtrl.match(/export const getDeliveryStats[\s\S]{0,1200}/);
    expect(fnMatch?.[0] || "").toMatch(/activeOrders|inProgress/i);
  });

  test("[sno 579] backend return OTP/status requires pickup proof images (currently missing)", () => {
    const wfCtrl = readBackend("controller/orderWorkflowController.js");
    const orderCtrl = readBackend("controller/orderController.js");
    expect(wfCtrl + orderCtrl).toMatch(/returnPickupImages.*length/);
  });

  test("[sno 580] COD deposit > pending balance blocked", () => {
    const delCtrl = readBackend("controller/deliveryController.js");
    expect(delCtrl).toMatch(/amountToSubmit > totalAvailable/);
  });

  // === ADMIN ===
  test("[sno 203,223,224,226,227,228,230,232,233,234,237,240,241,270,291,294,346-349,353-356,358-360,363,548] admin controllers & services exist", () => {
    const twoFa = readBackend("services/adminLoginTwoFactorService.js");
    const phoneOrd = readBackend("controller/adminPhoneOrderController.js");
    const sellerApp = readBackend("services/admin/sellerApplicationService.js");
    const compSvc = readBackend("services/complaintService.js");
    const settleSvc = readBackend("services/finance/sellerSettlementService.js");
    const auditPack = readBackend("controller/admin/auditPackController.js");
    const gstTcs = readBackend("controller/admin/gstTcsController.js");
    expect(twoFa).toMatch(/Invalid or expired code/i);
    expect(phoneOrd).toMatch(/createPhoneOrderForCustomer/);
    expect(sellerApp).toMatch(/updateStoreSetupByAdmin/);
    expect(compSvc).toMatch(/isOverdue/);
    expect(settleSvc).toMatch(/paySettlement/);
    expect(auditPack).toMatch(/generateAuditPackController/);
    expect(gstTcs).toMatch(/gstTcs/i);
  });

  test("[sno 236] admin Categories, Products, Catalog have NO hard delete (currently FAIL: DELETE routes exist)", () => {
    const catRoutes = readBackend("routes/categoryRoutes.js");
    expect(catRoutes).not.toMatch(/router\.delete\(/);
  });

  test("[sno 350] Delivery model has isActive/blocked flag for rider suspension (currently missing)", () => {
    expect(Boolean(Delivery.schema.path("isActive") || Delivery.schema.path("blocked"))).toBe(true);
  });

  test("[sno 362] settingsController ALLOWED_KEYS includes 'delivery' (currently missing)", () => {
    const setCtrl = readBackend("controller/settingsController.js");
    expect(setCtrl).toMatch(/"delivery"/);
  });

  test("[sno 366] FAQ model supports 'order' field for reordering (currently missing)", () => {
    expect(Boolean(FAQ.schema.path("order") || FAQ.schema.path("sortOrder"))).toBe(true);
  });

  test("[sno 367] offerController.getPublicOffers filters out expired validTo offers (currently missing)", () => {
    const offCtrl = readBackend("controller/offerController.js");
    const fnMatch = offCtrl.match(/getPublicOffers[\s\S]{0,800}/);
    expect(fnMatch?.[0] || "").toMatch(/validTo/);
  });

  test("[sno 582] Category schema rejects negative adminCommission instead of clamping to 0 (currently clamps)", () => {
    const catModel = readBackend("models/category.js");
    expect(catModel).not.toMatch(/normalizeNonNegativeNumber/);
  });

  test("[sno 586] reward validation blocks dailyLimit > budgetLimit (currently missing)", () => {
    const rewVal = readBackend("modules/rewards/reward.validation.js");
    expect(rewVal).toMatch(/dailyLimit.*budgetLimit|budgetLimit.*dailyLimit/i);
  });

  test("[sno 588,589,590,591,595] complaint close guards, settlement txnNo & double-settle, FAQ required", () => {
    const compSvc = readBackend("services/complaintService.js");
    const settleSvc = readBackend("services/finance/sellerSettlementService.js");
    expect(compSvc).toMatch(/culprit/);
    expect(compSvc).toMatch(/finalSummary/);
    expect(settleSvc).toMatch(/transaction number is required/i);
    expect(settleSvc).toMatch(/SETTLED/);
    expect(FAQ.schema.path("question").isRequired).toBe(true);
    expect(FAQ.schema.path("answer").isRequired).toBe(true);
  });
});
