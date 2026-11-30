import express from "express";
import { verifyToken, allowRoles, checkAdminPermission, checkAnyAdminPermission, checkSubSellerPermission } from "../../middleware/authMiddleware.js";
import {
  listCampaigns,
  createCampaign,
  updateCampaign,
  updateCampaignStatus,
  deleteCampaign,
  getAdminAnalytics,
  getAdminSettlements,
  listSellerCampaigns,
  createSellerCampaign,
  updateSellerCampaign,
  getSellerAnalytics,
  getCustomerSummary,
  getCustomerGrants,
  getCustomerTransactions,
  getCustomerCoupons,
  getCustomerCouponHistory,
  getCustomerRewardNotifications,
  getMyReferrals,
  getMyReferralCode,
  validateReferralCode,
  inviteReferral,
} from "./reward.controller.js";

const router = express.Router();

// Public routes (no auth — used during signup, before the user has a token)
router.get("/public/validate-referral-code", validateReferralCode);

// Admin routes
// BRD OPR-29: an L1 operator should be grantable "start/stop pre-approved
// campaigns" WITHOUT the full marketing.* management access createCampaign/
// updateCampaign/deleteCampaign still require — marketing.reward_campaigns
// (already a key in the frontend's PERMISSION_TREE, previously unwired to
// any backend check) now satisfies read + status-toggle only; budget and
// every other campaign field stay behind the broader "marketing" grant.
router.get("/admin/campaigns", verifyToken, allowRoles("admin", "superadmin"), checkAnyAdminPermission("marketing", "marketing.reward_campaigns"), listCampaigns);
router.post("/admin/campaigns", verifyToken, allowRoles("admin", "superadmin"), checkAdminPermission("marketing"), createCampaign);
router.put("/admin/campaigns/:id", verifyToken, allowRoles("admin", "superadmin"), checkAdminPermission("marketing"), updateCampaign);
router.put("/admin/campaigns/:id/status", verifyToken, allowRoles("admin", "superadmin"), checkAnyAdminPermission("marketing", "marketing.reward_campaigns"), updateCampaignStatus);
router.delete("/admin/campaigns/:id", verifyToken, allowRoles("admin", "superadmin"), checkAdminPermission("marketing"), deleteCampaign);
router.get("/admin/analytics", verifyToken, allowRoles("admin", "superadmin"), checkAdminPermission("marketing"), getAdminAnalytics);
router.get("/admin/settlements", verifyToken, allowRoles("admin", "superadmin"), checkAdminPermission("marketing"), getAdminSettlements);

// Seller routes
router.get("/seller/campaigns", verifyToken, allowRoles("seller"), checkSubSellerPermission("rewards", "read"), listSellerCampaigns);
router.post("/seller/campaigns", verifyToken, allowRoles("seller"), checkSubSellerPermission("rewards", "write"), createSellerCampaign);
router.put("/seller/campaigns/:id", verifyToken, allowRoles("seller"), checkSubSellerPermission("rewards", "write"), updateSellerCampaign);
router.get("/seller/analytics", verifyToken, allowRoles("seller"), checkSubSellerPermission("rewards", "read"), getSellerAnalytics);

// Customer routes
router.get("/customer/summary", verifyToken, allowRoles("customer"), getCustomerSummary);
router.get("/customer/grants", verifyToken, allowRoles("customer"), getCustomerGrants);
router.get("/customer/transactions", verifyToken, allowRoles("customer"), getCustomerTransactions);
router.get("/customer/coupons", verifyToken, allowRoles("customer"), getCustomerCoupons);
router.get("/customer/coupon-history", verifyToken, allowRoles("customer"), getCustomerCouponHistory);
router.get("/customer/notifications", verifyToken, allowRoles("customer"), getCustomerRewardNotifications);
router.get("/customer/referrals", verifyToken, allowRoles("customer"), getMyReferrals);
router.get("/customer/referral-code", verifyToken, allowRoles("customer"), getMyReferralCode);
router.post("/customer/referrals/invite", verifyToken, allowRoles("customer"), inviteReferral);

export default router;
