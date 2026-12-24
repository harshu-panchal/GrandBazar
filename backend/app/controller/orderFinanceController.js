import Order from "../models/order.js";
import Setting from "../models/setting.js";
import handleResponse from "../utils/helper.js";
import {
  checkoutPreviewSchema,
  codMarkCollectedSchema,
  codReconcileSchema,
  createFinanceOrderSchema,
  deliveredSchema,
  verifyOnlinePaymentSchema,
} from "../validation/financeValidation.js";
import {
  handleCodOrderFinance,
  reconcileCodCash,
  settleDeliveredOrder,
} from "../services/finance/orderFinanceService.js";
import { syncLegacyDeliveryTransactions } from "../services/orderSettlement.js";
import { placeOrderAtomic } from "../services/orderPlacementService.js";
import { orderMatchQueryFromRouteParam } from "../utils/orderLookup.js";
import { getPaymentRecordStatus } from "../services/paymentService.js";
import { buildCheckoutPricingSnapshot } from "../services/checkoutPricingService.js";
import { checkOperatingHours } from "../utils/operatingHours.js";
import RewardCampaign from "../modules/rewards/models/rewardCampaign.model.js";

// Admin-configurable cutoff (Setting.operatingHours — enabled/startHour/endHour/
// cutoffMessage, all editable in AdminSettings.jsx). Was already enforced in the
// legacy placeOrder route but not here, on the endpoint the live customer
// checkout actually calls — throws so both callers below can share one check.
async function assertWithinOperatingHours() {
  const platformSettings = await Setting.findOne({}).select("operatingHours").lean();
  if (!platformSettings?.operatingHours) return;
  const operatingCheck = checkOperatingHours(platformSettings.operatingHours);
  if (!operatingCheck.isAllowed) {
    const err = new Error(operatingCheck.message || "Orders are currently closed.");
    err.statusCode = 403;
    throw err;
  }
}

function validateWithJoi(schema, payload) {
  const { error, value } = schema.validate(payload, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (error) {
    const details = error.details.map((item) => item.message).join("; ");
    const err = new Error(details);
    err.statusCode = 400;
    throw err;
  }
  return value;
}

export const previewCheckoutFinance = async (req, res) => {
  try {
    await assertWithinOperatingHours();
    const payload = validateWithJoi(checkoutPreviewSchema, req.body || {});
    const pricingSnapshot = await buildCheckoutPricingSnapshot({
      orderItems: payload.items,
      address: payload.address,
      tipAmount: payload.tipAmount,
      discountTotal: payload.discountTotal || 0,
      freeDelivery: Boolean(payload.freeDelivery),
      fulfillmentMethod: payload.fulfillmentMethod || null,
    });

    const sellerBreakdowns = pricingSnapshot.sellerBreakdownEntries.map((entry) => ({
      sellerId: entry.sellerId,
      distanceKm: entry.distanceKm,
      breakdown: entry.breakdown,
    }));

    const distanceDebug = String(process.env.FINANCE_DEBUG_DISTANCE || "").toLowerCase() === "true"
      ? sellerBreakdowns.map((item) => ({
          sellerId: item.sellerId,
          distanceKmDerived: item.distanceKm,
        }))
      : undefined;

    const sellerIdsInCart = new Set(sellerBreakdowns.map((s) => String(s.sellerId)));
    const cartSubtotal = Number(pricingSnapshot.aggregateBreakdown?.productSubtotal || 0);
    const now = new Date();
    const cashbackCampaigns = await RewardCampaign.find({
      campaignType: { $in: ["cashback", "reward"] },
      status: "active",
      startAt: { $lte: now },
      endAt: { $gte: now },
    })
      .select("name description campaignType rewardConfig rules")
      .sort({ priority: 1, createdAt: -1 })
      .lean()
      .catch(() => []);

    const activeCashbackOffers = cashbackCampaigns
      .filter((c) => {
        const minP = Number(c.rules?.minPurchase || 0);
        if (minP > 0 && cartSubtotal < minP) return false;
        const shopIds = c.rules?.shopIds || [];
        if (shopIds.length > 0 && !shopIds.some((id) => sellerIdsInCart.has(String(id)))) return false;
        return true;
      })
      .map((c) => {
        const val = Number(c.rewardConfig?.value || 0);
        let estimatedAmount = val;
        if (c.rewardConfig?.valueType === "percent") {
          estimatedAmount = Number(((cartSubtotal * val) / 100).toFixed(2));
          const cap = Number(c.rewardConfig?.maxRewardAmount || 0);
          if (cap > 0) estimatedAmount = Math.min(estimatedAmount, cap);
        }
        return {
          _id: c._id,
          name: c.name,
          description: c.description,
          rewardSubtype: c.rewardConfig?.rewardSubtype,
          valueType: c.rewardConfig?.valueType,
          value: val,
          estimatedAmount,
        };
      })
      .filter((o) => o.estimatedAmount > 0);

    return handleResponse(res, 200, "Checkout preview generated", {
      paymentMode: payload.paymentMode,
      breakdown: {
        ...pricingSnapshot.aggregateBreakdown,
        activeCashbackOffers,
      },
      sellerCount: pricingSnapshot.sellerCount,
      itemCount: pricingSnapshot.itemCount,
      sellerBreakdowns,
      ...(distanceDebug ? { distanceDebug } : {}),
    });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const createOrderWithFinancialSnapshot = async (req, res) => {
  try {
    const customerId = req.user?.id;
    if (!customerId) {
      return handleResponse(res, 401, "Unauthorized");
    }

    await assertWithinOperatingHours();

    const validated = validateWithJoi(createFinanceOrderSchema, req.body || {});
    const payload = {
      items: validated.items,
      address: validated.address,
      paymentMode: validated.paymentMode,
      timeSlot: validated.timeSlot || "now",
      fulfillmentType: validated.fulfillmentType,
      fulfillmentMethod: validated.fulfillmentMethod,
      deliveryDate: validated.deliveryDate,
      windowLabel: validated.windowLabel,
      campaignId: validated.campaignId,
      preOrderCampaignId: validated.preOrderCampaignId,
      tipAmount: validated.tipAmount || 0,
      walletAmount: validated.walletAmount || 0,
      // Only one coupon allowed per checkout
      couponId: validated.couponId || null,
      couponCode: validated.couponCode || null,
      discountTotal: validated.discountTotal || 0,
      freeDelivery: Boolean(validated.freeDelivery),
    };
    const idempotencyKey = String(req.headers["idempotency-key"] || "").trim() || null;

    const placement = await placeOrderAtomic({
      customerId,
      payload,
      idempotencyKey,
    });

    return handleResponse(
      res,
      placement.duplicate ? 200 : 201,
      placement.duplicate
        ? "Duplicate request resolved using existing order"
        : "Order created with financial snapshot",
      {
        order: placement.order,
        orders: placement.orders,
        checkoutGroup: placement.checkoutGroup,
        paymentRef:
          (Array.isArray(placement.orders) && placement.orders.length > 1
            ? placement.checkoutGroup?.checkoutGroupId
            : placement.order?.orderId) ||
          placement.checkoutGroup?.checkoutGroupId ||
          null,
      },
    );
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

// Passive DB-read check — the authoritative capture confirmation happens via
// the Checkout.js success signature-verify call (paymentController.js) or
// the Razorpay webhook; this endpoint just reports what's currently on file
// for the given gateway order id.
export const verifyOnlineOrderPayment = async (req, res) => {
  try {
    const payload = validateWithJoi(verifyOnlinePaymentSchema, req.body || {});
    const verification = await getPaymentRecordStatus({
      gatewayOrderId: payload.merchantOrderId,
      userId: req.user?.id,
    });

    return handleResponse(res, 200, "Online payment verification processed", {
      paymentStatus: verification.status,
      publicOrderId: verification.payment.publicOrderId,
      merchantOrderId: verification.payment.gatewayOrderId,
      transactionId: verification.payment.gatewayPaymentId,
    });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const markCodCollectedAfterDelivery = async (req, res) => {
  try {
    const { id } = req.params;
    const payload = validateWithJoi(codMarkCollectedSchema, req.body || {});
    const orderKey = orderMatchQueryFromRouteParam(id);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }
    const order = await Order.findOne(orderKey)
      .select("_id deliveryBoy seller status orderStatus paymentMode financeFlags")
      .lean();
    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    const hasExtraCashDue = order.paymentMode === "ONLINE" && order.financeFlags?.hasExtraCashDue;
    if (order.paymentMode === "ONLINE" && !hasExtraCashDue) {
      return handleResponse(res, 400, "COD collection is only allowed for COD orders");
    }

    const isDelivered =
      order.status === "delivered" || order.orderStatus === "delivered";
    if (!isDelivered) {
      return handleResponse(res, 400, "COD collection is allowed only after delivery");
    }

    if (
      req.user?.role === "delivery" &&
      order.deliveryBoy &&
      String(order.deliveryBoy) !== String(req.user.id)
    ) {
      return handleResponse(res, 403, "Only assigned delivery partner can mark COD collection");
    }

    const deliveryPartnerId =
      payload.deliveryPartnerId ||
      order.deliveryBoy ||
      (req.user?.role === "delivery" ? req.user.id : null);

    if (!hasExtraCashDue && order.financeFlags?.codMarkedCollected) {
      return handleResponse(res, 200, "COD amount already marked as collected", order);
    }

    const updated = await handleCodOrderFinance(order._id, {
      amount: payload.amount,
      deliveryPartnerId,
      actorId: req.user?.id || null,
    });

    return handleResponse(res, 200, "COD amount marked as collected", updated);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const markOrderDeliveredAndSettle = async (req, res) => {
  try {
    const { id } = req.params;
    validateWithJoi(deliveredSchema, req.body || {});
    const orderKey = orderMatchQueryFromRouteParam(id);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }
    const order = await Order.findOne(orderKey)
      .select("_id deliveryBoy seller fulfillmentMethod logisticsMode")
      .lean();
    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    if (
      order.fulfillmentMethod === "customer_pickup" ||
      order.logisticsMode === "pickup"
    ) {
      return handleResponse(
        res,
        409,
        "Customer pickup must be completed by the seller using OTP and a handover photo",
      );
    }

    if (
      req.user?.role === "delivery" &&
      order.deliveryBoy &&
      String(order.deliveryBoy) !== String(req.user.id)
    ) {
      return handleResponse(res, 403, "Only assigned delivery partner can mark this order delivered");
    }
    if (
      req.user?.role === "seller" &&
      order.seller &&
      String(order.seller) !== String(req.user.id)
    ) {
      return handleResponse(res, 403, "Only order seller can mark this order delivered");
    }

    const updated = await settleDeliveredOrder(order._id, {
      actorId: req.user?.id || null,
    });

    // For COD orders, "delivery" implies cash is collected by the assigned delivery partner.
    // This updates System Float (COD) as: grandTotal - riderPayoutTotal. An ONLINE
    // order with a leftover extraCashDue (customer added items after placement and
    // the wallet didn't fully cover it — see addItemsToOrder) is collected the same
    // way at the door, for just the tracked remainder.
    if (
      updated?.deliveryBoy &&
      ((updated?.paymentMode === "COD" && !updated?.financeFlags?.codMarkedCollected) ||
        (updated?.paymentMode === "ONLINE" && updated?.financeFlags?.hasExtraCashDue))
    ) {
      const deliveryPartnerId = updated.deliveryBoy;
      const updatedWithCod = await handleCodOrderFinance(updated._id, {
        deliveryPartnerId,
        actorId: req.user?.id || null,
      });
      await syncLegacyDeliveryTransactions(updatedWithCod, updatedWithCod.orderId);
      return handleResponse(res, 200, "Order delivered and COD cash collected", updatedWithCod);
    }

    await syncLegacyDeliveryTransactions(updated, updated.orderId);
    return handleResponse(res, 200, "Order delivered and settlement queued", updated);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const reconcileCodCashSubmission = async (req, res) => {
  try {
    const { id } = req.params;
    const payload = validateWithJoi(codReconcileSchema, req.body || {});
    const orderKey = orderMatchQueryFromRouteParam(id);
    if (!orderKey) {
      return handleResponse(res, 404, "Order not found");
    }
    const order = await Order.findOne(orderKey).select("_id deliveryBoy").lean();
    if (!order) {
      return handleResponse(res, 404, "Order not found");
    }

    if (
      req.user?.role === "delivery" &&
      order.deliveryBoy &&
      String(order.deliveryBoy) !== String(req.user.id)
    ) {
      return handleResponse(res, 403, "Only assigned delivery partner can reconcile COD cash");
    }

    const deliveryPartnerId =
      payload.deliveryPartnerId ||
      order.deliveryBoy ||
      (req.user?.role === "delivery" ? req.user.id : null);

    const updated = await reconcileCodCash(
      order._id,
      payload.amount,
      deliveryPartnerId,
      {
        actorId: req.user?.id || null,
        metadata: payload.metadata || {},
      },
    );

    return handleResponse(res, 200, "COD cash reconciled successfully", updated);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};
