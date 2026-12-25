import crypto from "crypto";
import Coupon from "../../../models/coupon.js";
import CouponRedemption from "../models/couponRedemption.model.js";
import RewardCampaign from "../models/rewardCampaign.model.js";
import RewardGrant from "../models/rewardGrant.model.js";
import { CAMPAIGN_STATUS, CAMPAIGN_TYPE, GRANT_STATUS, REWARD_SUBTYPE } from "../reward.constants.js";

function mapSubtypeToDiscountType(subtype) {
  if (subtype === REWARD_SUBTYPE.PERCENT_COUPON) return "percentage";
  if (subtype === REWARD_SUBTYPE.FREE_DELIVERY) return "free_delivery";
  return "fixed";
}

async function syncExistingCampaignCoupon(existing, campaign) {
  const nextValidFrom = campaign.startAt ? new Date(campaign.startAt) : existing.validFrom;
  const nextValidTill = campaign.endAt ? new Date(campaign.endAt) : existing.validTill;
  const nextIsActive = campaign.status === CAMPAIGN_STATUS.ACTIVE;
  const needsSync =
    String(existing.validFrom || "") !== String(nextValidFrom || "") ||
    String(existing.validTill || "") !== String(nextValidTill || "") ||
    Boolean(existing.isActive) !== nextIsActive;

  if (!needsSync) return existing;
  const updated = await Coupon.findByIdAndUpdate(
    existing._id,
    { $set: { validFrom: nextValidFrom, validTill: nextValidTill, isActive: nextIsActive } },
    { new: true },
  ).lean();
  return updated || existing;
}

export async function ensureCampaignCoupon(campaign) {
  if (!campaign || campaign.campaignType !== CAMPAIGN_TYPE.COUPON) return null;

  if (campaign.rewardConfig?.linkedCouponId) {
    const existing = await Coupon.findById(campaign.rewardConfig.linkedCouponId).lean();
    if (existing) return syncExistingCampaignCoupon(existing, campaign);
  }

  const byMeta = await Coupon.findOne({
    "metadata.campaignId": String(campaign._id),
    "metadata.issuedToCustomerId": { $in: [null, ""] },
  }).lean();
  if (byMeta) {
    await RewardCampaign.updateOne(
      { _id: campaign._id },
      { $set: { "rewardConfig.linkedCouponId": byMeta._id } },
    ).catch(() => {});
    return syncExistingCampaignCoupon(byMeta, campaign);
  }

  const subtype = campaign.rewardConfig?.rewardSubtype;
  const discountType = mapSubtypeToDiscountType(subtype);
  const rawPrefix =
    campaign.rewardConfig?.couponCodePrefix ||
    String(campaign.name || "RWD").replace(/[^a-zA-Z0-9]/g, "").slice(0, 6) ||
    "RWD";
  const code = `${rawPrefix.toUpperCase()}${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

  const coupon = await Coupon.create({
    code,
    sellerId: campaign.createdBy?.sellerId || null,
    sponsor: campaign.fundingSource === "seller" ? "seller" : "admin",
    title: campaign.name || "Reward Coupon",
    description: campaign.description || "Campaign reward coupon",
    discountType,
    discountValue: discountType === "free_delivery" ? 0 : Number(campaign.rewardConfig?.value || 0),
    maxDiscount:
      discountType === "percentage" && Number(campaign.rewardConfig?.maxRewardAmount) > 0
        ? Number(campaign.rewardConfig.maxRewardAmount)
        : undefined,
    couponType: discountType === "free_delivery" ? "free_delivery" : "generic",
    minOrderValue: Number(campaign.redemptionRules?.minOrderAmount || campaign.rules?.minPurchase || 0),
    usageLimit: Number(campaign.rewardConfig?.usageLimit || 0) || undefined,
    perUserLimit: Number(campaign.rewardConfig?.perUserLimit || 1),
    validFrom: campaign.startAt || new Date(),
    validTill: campaign.endAt || new Date(Date.now() + 30 * 86400000),
    isActive: campaign.status === CAMPAIGN_STATUS.ACTIVE,
    metadata: {
      campaignId: String(campaign._id),
      rewardSubtype: subtype,
    },
  });

  await RewardCampaign.updateOne(
    { _id: campaign._id },
    { $set: { "rewardConfig.linkedCouponId": coupon._id } },
  ).catch(() => {});

  return coupon.toObject ? coupon.toObject() : coupon;
}

export async function listCustomerCoupons(customerId) {
  const now = new Date();

  const [globalCoupons, voucherGrants, activeCouponCampaigns, redemptions] = await Promise.all([
    Coupon.find({
      isActive: true,
      validFrom: { $lte: now },
      $and: [
        { $or: [{ validTill: null }, { validTill: { $exists: false } }, { validTill: { $gte: now } }] },
        {
          $or: [
            { "metadata.issuedToCustomerId": { $exists: false } },
            { "metadata.issuedToCustomerId": null },
            { "metadata.issuedToCustomerId": "" },
            { "metadata.issuedToCustomerId": String(customerId) },
          ],
        },
      ],
      sellerId: null,
    })
      .sort({ createdAt: -1 })
      .lean(),
    RewardGrant.find({
      customerId,
      campaignType: "coupon",
      status: GRANT_STATUS.ACTIVE,
      linkedCouponId: { $ne: null },
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    })
      .populate("linkedCouponId")
      .populate("campaignId", "name")
      .sort({ createdAt: -1 })
      .lean(),
    RewardCampaign.find({
      campaignType: CAMPAIGN_TYPE.COUPON,
      status: CAMPAIGN_STATUS.ACTIVE,
      startAt: { $lte: now },
      endAt: { $gte: now },
    })
      .sort({ priority: 1, createdAt: -1 })
      .lean(),
    CouponRedemption.find({ customerId }).select("couponId").lean(),
  ]);

  const usedCounts = redemptions.reduce((acc, r) => {
    const key = String(r.couponId);
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const byId = new Map();

  for (const coupon of globalCoupons) {
    const issuedTo = coupon.metadata?.issuedToCustomerId;
    if (issuedTo && String(issuedTo) !== String(customerId)) continue;
    const id = String(coupon._id);
    const usage = usedCounts[id] || 0;
    byId.set(id, {
      ...coupon,
      source: issuedTo ? "digital_voucher" : "platform",
      userUsageCount: usage,
      canUse: !coupon.perUserLimit || usage < coupon.perUserLimit,
    });
  }

  for (const grant of voucherGrants) {
    const coupon = grant.linkedCouponId;
    if (!coupon || !coupon.isActive) continue;
    const id = String(coupon._id || coupon);
    if (byId.has(id)) {
      byId.set(id, {
        ...byId.get(id),
        source: "digital_voucher",
        grantId: grant._id,
        grantStatus: grant.status,
        campaignName: grant.campaignId?.name,
        expiresAt: grant.expiresAt,
      });
      continue;
    }
    const usage = usedCounts[id] || 0;
    byId.set(id, {
      ...(typeof coupon === "object" ? coupon : { _id: coupon }),
      source: "digital_voucher",
      grantId: grant._id,
      grantStatus: grant.status,
      campaignName: grant.campaignId?.name,
      expiresAt: grant.expiresAt,
      userUsageCount: usage,
      canUse: !coupon.perUserLimit || usage < coupon.perUserLimit,
    });
  }

  for (const campaign of activeCouponCampaigns) {
    try {
      const coupon = await ensureCampaignCoupon(campaign);
      if (!coupon || !coupon.isActive) continue;
      const id = String(coupon._id);
      if (byId.has(id)) {
        byId.set(id, {
          ...byId.get(id),
          campaignName: byId.get(id).campaignName || campaign.name,
        });
        continue;
      }
      const usage = usedCounts[id] || 0;
      byId.set(id, {
        ...coupon,
        source: "reward_campaign",
        campaignName: campaign.name,
        userUsageCount: usage,
        canUse: !coupon.perUserLimit || usage < coupon.perUserLimit,
      });
    } catch {
      // Best-effort campaign coupon materialization
    }
  }

  // Deduplicate by both _id and normalized code so campaign/global/grant coupons never appear twice.
  const deduped = [];
  const seenCodes = new Set();
  for (const item of byId.values()) {
    const normCode = String(item.code || "").trim().toUpperCase();
    if (normCode && seenCodes.has(normCode)) continue;
    if (normCode) seenCodes.add(normCode);
    deduped.push(item);
  }
  return deduped;
}

export async function markGrantRedeemedForCoupon({ customerId, couponId }) {
  if (!customerId || !couponId) return null;
  const grant = await RewardGrant.findOne({
    customerId,
    linkedCouponId: couponId,
    status: GRANT_STATUS.ACTIVE,
  });
  if (!grant) return null;
  grant.status = GRANT_STATUS.REDEEMED;
  grant.redeemedAt = new Date();
  await grant.save();
  return grant;
}

// Reverse of markGrantRedeemedForCoupon — a reward voucher whose order was
// cancelled/expired must become usable again, not stay burned.
export async function restoreGrantForCoupon({ customerId, couponId, session = null }) {
  if (!customerId || !couponId) return null;
  const query = RewardGrant.findOne({
    customerId,
    linkedCouponId: couponId,
    status: GRANT_STATUS.REDEEMED,
  });
  if (session) query.session(session);
  const grant = await query;
  if (!grant) return null;
  grant.status = GRANT_STATUS.ACTIVE;
  grant.redeemedAt = null;
  await grant.save(session ? { session } : undefined);
  return grant;
}

export default {
  listCustomerCoupons,
  markGrantRedeemedForCoupon,
  restoreGrantForCoupon,
};
