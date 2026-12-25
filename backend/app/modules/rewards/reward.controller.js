import mongoose from "mongoose";
import RewardCampaign from "./models/rewardCampaign.model.js";
import RewardGrant from "./models/rewardGrant.model.js";
import RewardTransaction from "./models/rewardTransaction.model.js";
import CouponRedemption from "./models/couponRedemption.model.js";
import User from "../../models/customer.js";
import Setting from "../../models/setting.js";
import handleResponse from "../../utils/helper.js";
import { CAMPAIGN_STATUS } from "./reward.constants.js";
import { validateCampaignPayload } from "./reward.validation.js";
import { getAnalyticsSummary, getSettlementSummary } from "./services/settlementService.js";
import { listCustomerCoupons, ensureCampaignCoupon } from "./services/couponService.js";
import {
  ensureCustomerReferralCode,
  getReferralStats,
  listMyReferrals,
} from "./services/referralService.js";
import { GRANT_STATUS } from "./reward.constants.js";
import Notification from "../notifications/notification.model.js";

const REWARD_NOTIFICATION_TYPES = [
  "CASHBACK_CREDITED",
  "REWARD_EARNED",
  "REWARD_EXPIRING",
  "REWARD_EXPIRED",
  "COUPON_ISSUED",
  "BIRTHDAY_REWARD",
  "REFERRAL_SUCCESS",
];

// ─── Admin Campaign CRUD ───────────────────────────────────────────

export const listCampaigns = async (req, res) => {
  try {
    const { status, campaignType, search } = req.query;
    const query = {};
    if (status) query.status = status;
    if (campaignType) query.campaignType = campaignType;
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } },
      ];
    }
    const q = RewardCampaign.find(query).sort({ priority: 1, createdAt: -1 });
    // brief=1: list views (operations console) only need the row label, not rules/budget blobs.
    if (req.query.brief) q.select("name campaignType status");
    const campaigns = await q.lean();
    return handleResponse(res, 200, "Campaigns fetched", campaigns);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

// Mongoose wraps a bad scope-ID value (e.g. plain text typed into the
// free-text Product/Category IDs fields, which are typed [ObjectId] in the
// schema) in a ValidationError whose raw .message is a stack-trace-like
// internal string ("RewardCampaign validation failed: rules.productIds.0:
// Cast to [ObjectId] failed for value ..."). Map it to a clean, actionable
// 400 instead of leaking that straight to the admin as a 500.
function respondWithSaveError(res, error) {
  if (error?.name === "ValidationError" && error.errors) {
    const messages = Object.entries(error.errors).map(([path, err]) => {
      const field = path.split(".")[0];
      if (err?.name === "CastError") {
        return `${field}: "${err.value}" is not a valid ID`;
      }
      return err?.message || `${field} is invalid`;
    });
    return handleResponse(res, 400, messages.join("; "));
  }
  if (error?.name === "CastError") {
    const field = String(error.path || "").split(".")[0] || "a field";
    return handleResponse(res, 400, `${field}: "${error.value}" is not a valid ID`);
  }
  return handleResponse(res, 500, error.message);
}

export const createCampaign = async (req, res) => {
  try {
    const { valid, message } = validateCampaignPayload(req.body);
    if (!valid) return handleResponse(res, 400, message);

    const data = {
      ...req.body,
      createdBy: {
        role: "admin",
        adminId: req.user?.id || req.user?._id,
      },
    };
    const campaign = await RewardCampaign.create(data);
    if (campaign.campaignType === "coupon" && (campaign.status === CAMPAIGN_STATUS.ACTIVE || campaign.rewardConfig?.linkedCouponId)) {
      await ensureCampaignCoupon(campaign).catch(() => {});
    }
    return handleResponse(res, 201, "Campaign created", campaign);
  } catch (error) {
    return respondWithSaveError(res, error);
  }
};

export const updateCampaign = async (req, res) => {
  try {
    const existing = await RewardCampaign.findById(req.params.id).lean();
    if (!existing) return handleResponse(res, 404, "Campaign not found");

    const merged = {
      ...existing,
      ...req.body,
      rewardConfig: { ...existing.rewardConfig, ...(req.body.rewardConfig || {}) },
      rules: { ...existing.rules, ...(req.body.rules || {}) },
    };
    const { valid, message } = validateCampaignPayload(merged, {
      isSellerCampaign: existing.createdBy?.role === "seller",
      isUpdate: true,
    });
    if (!valid) return handleResponse(res, 400, message);

    const campaign = await RewardCampaign.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!campaign) return handleResponse(res, 404, "Campaign not found");
    if (campaign.campaignType === "coupon" && (campaign.status === CAMPAIGN_STATUS.ACTIVE || campaign.rewardConfig?.linkedCouponId)) {
      await ensureCampaignCoupon(campaign).catch(() => {});
    }
    return handleResponse(res, 200, "Campaign updated", campaign);
  } catch (error) {
    return respondWithSaveError(res, error);
  }
};

export const updateCampaignStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!Object.values(CAMPAIGN_STATUS).includes(status)) {
      return handleResponse(res, 400, "Invalid status");
    }
    const campaign = await RewardCampaign.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true },
    );
    if (!campaign) return handleResponse(res, 404, "Campaign not found");
    if (campaign.campaignType === "coupon" && (campaign.status === CAMPAIGN_STATUS.ACTIVE || campaign.rewardConfig?.linkedCouponId)) {
      await ensureCampaignCoupon(campaign).catch(() => {});
    }
    return handleResponse(res, 200, "Campaign status updated", campaign);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const deleteCampaign = async (req, res) => {
  try {
    await RewardCampaign.findByIdAndDelete(req.params.id);
    return handleResponse(res, 200, "Campaign deleted");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getAdminAnalytics = async (req, res) => {
  try {
    const summary = await getAnalyticsSummary({
      fromDate: req.query.fromDate,
      toDate: req.query.toDate,
    });
    return handleResponse(res, 200, "Analytics fetched", summary);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getAdminSettlements = async (req, res) => {
  try {
    const summary = await getSettlementSummary({
      sellerId: req.query.sellerId,
      fromDate: req.query.fromDate,
      toDate: req.query.toDate,
    });
    return handleResponse(res, 200, "Settlements fetched", summary);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

// ─── Seller Campaigns ──────────────────────────────────────────────

const SELLER_CAMPAIGN_LIMITS = {
  maxBudget: 50000,
  allowedTypes: ["cashback", "coupon"],
};

export const listSellerCampaigns = async (req, res) => {
  try {
    const sellerId = req.user.activeStoreId || req.user.id || req.user._id;
    const campaigns = await RewardCampaign.find({ "createdBy.sellerId": sellerId })
      .sort({ createdAt: -1 })
      .lean();
    return handleResponse(res, 200, "Seller campaigns fetched", campaigns);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const createSellerCampaign = async (req, res) => {
  try {
    const sellerId = req.user.activeStoreId || req.user.id || req.user._id;
    if (!SELLER_CAMPAIGN_LIMITS.allowedTypes.includes(req.body.campaignType)) {
      return handleResponse(res, 400, "Campaign type not allowed for sellers");
    }
    if (req.body.budgetLimit > SELLER_CAMPAIGN_LIMITS.maxBudget) {
      return handleResponse(res, 400, `Budget limit cannot exceed ₹${SELLER_CAMPAIGN_LIMITS.maxBudget}`);
    }
    const { valid, message } = validateCampaignPayload(req.body, { isSellerCampaign: true });
    if (!valid) return handleResponse(res, 400, message);

    const rules = {
      ...(req.body.rules || {}),
      // Seller campaigns are always scoped to their own store
      shopIds: [sellerId],
    };

    const campaign = await RewardCampaign.create({
      ...req.body,
      rules,
      rewardConfig: {
        creditTiming: "on_delivery",
        validityDays: 30,
        ...(req.body.rewardConfig || {}),
      },
      createdBy: { role: "seller", sellerId },
      fundingSource: "seller",
    });
    return handleResponse(res, 201, "Campaign created", campaign);
  } catch (error) {
    return respondWithSaveError(res, error);
  }
};

export const updateSellerCampaign = async (req, res) => {
  try {
    const sellerId = req.user.activeStoreId || req.user.id || req.user._id;
    const existing = await RewardCampaign.findOne({
      _id: req.params.id,
      "createdBy.sellerId": sellerId,
    }).lean();
    if (!existing) return handleResponse(res, 404, "Campaign not found");

    const merged = {
      ...existing,
      ...req.body,
      rewardConfig: { ...existing.rewardConfig, ...(req.body.rewardConfig || {}) },
      rules: { ...existing.rules, ...(req.body.rules || {}) },
    };
    const { valid, message } = validateCampaignPayload(merged, { isSellerCampaign: true, isUpdate: true });
    if (!valid) return handleResponse(res, 400, message);

    const campaign = await RewardCampaign.findOneAndUpdate(
      { _id: req.params.id, "createdBy.sellerId": sellerId },
      req.body,
      { new: true, runValidators: true },
    );
    if (!campaign) return handleResponse(res, 404, "Campaign not found");
    if (campaign.campaignType === "coupon" && (campaign.status === CAMPAIGN_STATUS.ACTIVE || campaign.rewardConfig?.linkedCouponId)) {
      await ensureCampaignCoupon(campaign).catch(() => {});
    }
    return handleResponse(res, 200, "Campaign updated", campaign);
  } catch (error) {
    return respondWithSaveError(res, error);
  }
};

export const getSellerAnalytics = async (req, res) => {
  try {
    const sellerId = req.user.activeStoreId || req.user.id || req.user._id;
    // req.user.* comes off the decoded JWT, i.e. plain strings — RewardGrant.aggregate()
    // does not auto-cast those against the ObjectId-typed `sellerId` field the way
    // RewardGrant.find() would, so an uncast string here silently matches nothing.
    const sellerObjectId = mongoose.Types.ObjectId.isValid(String(sellerId))
      ? new mongoose.Types.ObjectId(String(sellerId))
      : sellerId;
    const grants = await RewardGrant.aggregate([
      { $match: { sellerId: sellerObjectId } },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          totalAmount: { $sum: "$amount" },
        },
      },
    ]);
    const settlements = await getSettlementSummary({ sellerId });
    return handleResponse(res, 200, "Seller analytics fetched", { grants, settlements });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

// ─── Customer Reward Center ────────────────────────────────────────

export const getCustomerSummary = async (req, res) => {
  try {
    const customerId = req.user.id || req.user._id;
    const customerOid = new mongoose.Types.ObjectId(String(customerId));
    const now = new Date();
    const in7days = new Date(Date.now() + 7 * 86400000);

    const [
      user,
      pending,
      available,
      expiringSoon,
      used,
      cashbackAgg,
      referralStats,
      couponsUsed,
    ] = await Promise.all([
      User.findById(customerId).select("walletBalance referralCode").lean(),
      RewardGrant.countDocuments({ customerId, status: GRANT_STATUS.PENDING }),
      RewardGrant.countDocuments({
        customerId,
        status: GRANT_STATUS.ACTIVE,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      }),
      RewardGrant.countDocuments({
        customerId,
        status: GRANT_STATUS.ACTIVE,
        expiresAt: { $lte: in7days, $gte: now },
      }),
      RewardGrant.countDocuments({
        customerId,
        status: { $in: [GRANT_STATUS.REDEEMED, GRANT_STATUS.EXPIRED] },
      }),
      RewardGrant.aggregate([
        {
          $match: {
            customerId: customerOid,
            campaignType: "cashback",
            status: { $in: [GRANT_STATUS.ACTIVE, GRANT_STATUS.REDEEMED, GRANT_STATUS.PENDING] },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      getReferralStats(customerId),
      CouponRedemption.countDocuments({ customerId }),
    ]);

    return handleResponse(res, 200, "Reward summary fetched", {
      walletBalance: user?.walletBalance || 0,
      pendingRewards: pending,
      availableRewards: available,
      expiringSoon,
      usedRewards: used,
      totalCashbackEarned: cashbackAgg[0]?.total || 0,
      couponsUsed,
      referralCode: referralStats.referralCode,
      totalReferrals: referralStats.totalReferrals,
      rewardedReferrals: referralStats.rewardedReferrals,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getCustomerGrants = async (req, res) => {
  try {
    const customerId = req.user.id || req.user._id;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const query = { customerId };
    if (req.query.status) {
      const statuses = String(req.query.status)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (statuses.length === 1) query.status = statuses[0];
      else if (statuses.length > 1) query.status = { $in: statuses };
    }
    if (req.query.campaignType) {
      query.campaignType = String(req.query.campaignType).trim();
    }
    if (req.query.expiringSoon === "true") {
      const now = new Date();
      query.status = GRANT_STATUS.ACTIVE;
      query.expiresAt = { $gte: now, $lte: new Date(Date.now() + 7 * 86400000) };
    }

    const [items, total] = await Promise.all([
      RewardGrant.find(query)
        .populate("campaignId", "name campaignType")
        .populate("linkedCouponId", "code title discountType discountValue")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      RewardGrant.countDocuments(query),
    ]);

    return handleResponse(res, 200, "Grants fetched", { items, total, page, limit });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getCustomerTransactions = async (req, res) => {
  try {
    const customerId = req.user.id || req.user._id;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      RewardTransaction.find({ customerId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      RewardTransaction.countDocuments({ customerId }),
    ]);

    return handleResponse(res, 200, "Transactions fetched", { items, total, page, limit });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getCustomerCoupons = async (req, res) => {
  try {
    const customerId = req.user.id || req.user._id;
    const coupons = await listCustomerCoupons(customerId);
    return handleResponse(res, 200, "Coupons fetched", coupons);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getCustomerCouponHistory = async (req, res) => {
  try {
    const customerId = req.user.id || req.user._id;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      CouponRedemption.find({ customerId })
        .populate("couponId", "code title discountType discountValue")
        .sort({ redeemedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      CouponRedemption.countDocuments({ customerId }),
    ]);

    return handleResponse(res, 200, "Coupon history fetched", { items, total, page, limit });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getCustomerRewardNotifications = async (req, res) => {
  try {
    const customerId = req.user.id || req.user._id;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const skip = (page - 1) * limit;

    const filter = {
      type: { $in: REWARD_NOTIFICATION_TYPES },
      $or: [{ userId: customerId }, { recipient: customerId }],
    };

    const [items, total] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Notification.countDocuments(filter),
    ]);

    return handleResponse(res, 200, "Reward notifications fetched", {
      items: items.map((doc) => ({
        id: doc._id,
        type: doc.type,
        title: doc.title,
        body: doc.body || doc.message || "",
        isRead: Boolean(doc.isRead),
        createdAt: doc.createdAt,
        data: doc.data || {},
      })),
      total,
      page,
      limit,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getMyReferrals = async (req, res) => {
  try {
    const customerId = req.user.id || req.user._id;
    const data = await listMyReferrals(customerId, {
      page: parseInt(req.query.page, 10) || 1,
      limit: parseInt(req.query.limit, 10) || 20,
    });
    return handleResponse(res, 200, "Referrals fetched", data);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

// Admin-configured (Settings) store links win; env vars are the fallback for
// deployments that haven't filled in Settings yet — same default URLs
// emailService.js already uses for its own app-links email.
async function getAppStoreLinks() {
  const setting = await Setting.findOne().select("playStoreLink appStoreLink").lean();
  return {
    playStoreLink:
      setting?.playStoreLink || process.env.PLAYSTORE_LINK || "https://play.google.com/store/apps",
    appStoreLink: setting?.appStoreLink || process.env.APPSTORE_LINK || "https://apps.apple.com/",
  };
}

export const getMyReferralCode = async (req, res) => {
  try {
    const customerId = req.user.id || req.user._id;
    const code = await ensureCustomerReferralCode(customerId);
    const stats = await getReferralStats(customerId);
    const storeLinks = await getAppStoreLinks();
    const now = new Date();
    const activeReferralCampaigns = await RewardCampaign.find({
      campaignType: CAMPAIGN_TYPE.REFERRAL,
      status: CAMPAIGN_STATUS.ACTIVE,
      startAt: { $lte: now },
      endAt: { $gte: now },
    })
      .sort({ priority: 1, createdAt: -1 })
      .select("name rewardConfig")
      .lean();
    const primaryCampaign = activeReferralCampaigns[0] || null;
    const referralProgram = primaryCampaign
      ? {
          campaignName: primaryCampaign.name || "Refer & Earn",
          referrerAmount: Number(primaryCampaign.rewardConfig?.value || 0),
          refereeAmount: Number(
            primaryCampaign.rewardConfig?.refereeValue ??
              primaryCampaign.rewardConfig?.value ??
              0,
          ),
          valueType: primaryCampaign.rewardConfig?.valueType || "fixed",
        }
      : null;
    return handleResponse(res, 200, "Referral code fetched", {
      referralCode: code,
      ...stats,
      referralProgram,
      shareLink: `${process.env.FRONTEND_URL || "http://localhost:5173"}/signup?ref=${code}`,
      ...storeLinks,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

// Public: let signup validate a referral code before it's submitted, since
// attachReferralOnSignup() itself fails silently (best-effort, never blocks signup).
export const validateReferralCode = async (req, res) => {
  try {
    const code = String(req.query.code || "").trim().toUpperCase();
    if (!code) {
      return handleResponse(res, 400, "Referral code is required");
    }

    const referrer = await User.findOne({ referralCode: code }).select("name").lean();
    if (!referrer) {
      return handleResponse(res, 404, "Invalid referral code", { valid: false });
    }

    return handleResponse(res, 200, "Valid referral code", {
      valid: true,
      referrerName: referrer.name || "",
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const inviteReferral = async (req, res) => {
  try {
    const customerId = req.user.id || req.user._id;
    const code = await ensureCustomerReferralCode(customerId);
    const { phone } = req.body;
    const storeLinks = await getAppStoreLinks();
    return handleResponse(res, 200, "Invite prepared", {
      referralCode: code,
      phone,
      shareLink: `${process.env.FRONTEND_URL || "http://localhost:5173"}/signup?ref=${code}`,
      ...storeLinks,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export default {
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
};
