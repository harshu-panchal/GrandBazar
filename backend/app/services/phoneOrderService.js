import Order from "../models/order.js";
import Product from "../models/product.js";
import User from "../models/customer.js";
import { normalizePhoneNumber } from "../utils/phone.js";
import { placeOrderAtomic } from "./orderPlacementService.js";
import { findCustomerByPhone } from "./admin/userAdminService.js";
import { signPhoneOrderPayLinkToken, moveOrderToSellerPendingAfterPayment } from "./paymentService.js";
import { sendPhoneOrderPayLinkSms } from "./smsIndiaHubService.js";
import { sendOrderPaymentLinkEmail } from "./emailService.js";
import { sendPayLinkWhatsapp, displayOrderId } from "./bhashWhatsappService.js";
import { sendTrackingLinkForOrder } from "./orderTrackingLinkService.js";
import { emitNotificationEvent } from "../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";

const PAY_LINK_EXPIRY_MS = 30 * 60 * 1000;

// Customer.addresses stores label as lowercase ("home"/"work"/"other" —
// see models/customer.js addressSchema), but Order.address.type is an enum
// of ["Home", "Work", "Other"] (models/order.js). The admin/seller UI passes
// the customer's saved address straight through, so it must be re-cased
// here or Mongoose rejects the order with an enum validation error.
const ADDRESS_TYPE_ENUM = ["Home", "Work", "Other"];
function normalizeAddressType(type) {
  const match = ADDRESS_TYPE_ENUM.find(
    (candidate) => candidate.toLowerCase() === String(type || "").toLowerCase(),
  );
  return match || "Other";
}

// placeOrderAtomic derives `seller` purely from each item's product.sellerId
// — it never checks "do these items belong to the caller's own store." That
// is fine for the admin flow (an operator may legitimately place an order
// for ANY store), but a seller-initiated phone order must be restricted to
// that seller's own catalog. Mirrors the ownership check already used by
// orderPriceAdjustmentService.js's addOrderItems (seller-edit-order) flow.
async function assertItemsBelongToSeller(items, sellerId) {
  const productIds = items.map((item) => item.product || item.productId || item.id).filter(Boolean);
  const products = await Product.find({ _id: { $in: productIds } })
    .select("_id sellerId name")
    .lean();
  const productById = new Map(products.map((p) => [String(p._id), p]));

  for (const item of items) {
    const productId = String(item.product || item.productId || item.id || "");
    const product = productById.get(productId);
    if (!product) {
      const err = new Error("One or more products in this order could not be found");
      err.statusCode = 404;
      throw err;
    }
    if (String(product.sellerId) !== String(sellerId)) {
      const err = new Error(
        `${product.name} is from a different store and cannot be added to this order`,
      );
      err.statusCode = 400;
      throw err;
    }
  }
}

function httpError(message, statusCode) {
  return Object.assign(new Error(message), { statusCode });
}

// Unregistered caller: an unverified, login-less User keyed by phone so every
// downstream flow (payment, tracking, complaints) keeps working. If they later
// sign up with this phone, OTP verify claims it with the order history.
async function createGuestCustomer({ phone, name, email }) {
  const normalized = normalizePhoneNumber(phone);
  if (!normalized) throw httpError("Enter a valid customer phone number", 400);
  if (!String(name || "").trim()) {
    throw httpError("Customer name is required for a new customer", 400);
  }
  try {
    const created = await User.create({
      name: name.trim(),
      phone: normalized,
      email: email ? email.trim().toLowerCase() : undefined,
      isGuest: true,
      isVerified: false,
    });
    return created.toObject();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    if (err.keyPattern?.email) {
      throw httpError("This email is already registered to another customer", 409);
    }
    // Concurrent request created the same phone first — use that one.
    const existing = await findCustomerByPhone(normalized);
    if (existing) return existing;
    throw err;
  }
}

/**
 * Shared "place an order on behalf of a customer who called in" flow, used
 * by both the admin phone-order controller and the seller phone-order
 * controller. Builds the order via placeOrderAtomic (forcing paymentMode
 * ONLINE — confirm-after-payment is the whole point), generates a
 * short-lived pay-by-link token, and sends it via SMS/email.
 *
 * @param {string|null} restrictToSellerId - when set (seller flow), every
 *   item must belong to this store or the whole request is rejected before
 *   placeOrderAtomic is ever called. null (admin flow) skips this check.
 * @param {string} placedByActorId - the acting Admin or Store id, stamped
 *   onto the order for audit/attribution.
 * @param {"admin"|"seller"} placementActorRole - which actor field to stamp.
 */
export async function placePhoneOrderForCustomer({
  customerPhone,
  customerName,
  customerEmail,
  items,
  address,
  notifyVia,
  fulfillmentType,
  fulfillmentMethod,
  deliveryDate,
  windowLabel,
  timeSlot,
  campaignId,
  preOrderCampaignId,
  tipAmount,
  couponId,
  couponCode,
  discountTotal,
  freeDelivery,
  idempotencyKey,
  restrictToSellerId = null,
  placedByActorId,
  placementActorRole,
}) {
  const customer =
    (await findCustomerByPhone(customerPhone)) ||
    (await createGuestCustomer({ phone: customerPhone, name: customerName, email: customerEmail }));
  if (customer.isActive === false) {
    const err = new Error("This customer account is inactive");
    err.statusCode = 403;
    throw err;
  }

  if (restrictToSellerId) {
    await assertItemsBelongToSeller(items, restrictToSellerId);
  }

  // placeOrderAtomic's pricing step (checkoutPricingService.computeDistanceKmForSeller)
  // only enforces the seller's serviceRadius when address.location has real
  // lat/lng on it — a missing location is treated as "can't verify" and the
  // check is silently skipped. The customer checkout page always supplies
  // coordinates (geocoded on save), but this phone-order flow lets an
  // operator type a manual address with no location at all, which would
  // otherwise sail through with zero radius enforcement. Require it here so
  // a phone order can never bypass the same delivery-range rule customers
  // are held to.
  const hasUsableLocation =
    Number.isFinite(Number(address?.location?.lat)) &&
    Number.isFinite(Number(address?.location?.lng));
  if (!hasUsableLocation) {
    const err = new Error(
      "Select the delivery address from the suggested results so we can verify it's within the seller's delivery area.",
    );
    err.statusCode = 400;
    throw err;
  }

  const payload = {
    items,
    address: {
      ...address,
      type: normalizeAddressType(address?.type),
    },
    // Forced, never taken from the client — the whole point of this flow is
    // confirm-after-payment, so COD phone orders are out of scope.
    paymentMode: "ONLINE",
    timeSlot: timeSlot || "now",
    fulfillmentType,
    fulfillmentMethod,
    deliveryDate,
    windowLabel,
    campaignId,
    preOrderCampaignId,
    tipAmount: tipAmount || 0,
    couponId: couponId || null,
    couponCode: couponCode || null,
    discountTotal: discountTotal || 0,
    freeDelivery: Boolean(freeDelivery),
  };

  // Supplying items directly (rather than via the customer's own cart) takes
  // placeOrderAtomic's DIRECT_ITEMS branch, so the target customer's real
  // Cart document is never touched by the operator's picks. Seller/store is
  // derived from the items automatically, and placeOrderAtomic already
  // rejects a cart spanning more than one store.
  const placement = await placeOrderAtomic({
    customerId: customer._id,
    payload,
    idempotencyKey,
  });

  const orders = placement.orders || [];
  const primaryOrder = placement.order;
  const orderRef = placement.checkoutGroup?.checkoutGroupId || primaryOrder?.orderId;
  const amount =
    primaryOrder?.paymentBreakdown?.grandTotal ?? primaryOrder?.pricing?.total ?? null;

  // A normal self-checkout ONLINE order only alerts the seller (socket
  // "order:new" popup + NEW_ORDER push) once payment actually captures —
  // see paymentService.js's handleOrderSideEffectsFromPaymentStatus — since
  // an uncaptured cart may simply be abandoned. A phone order has no such
  // ambiguity: an operator already took the order verbally and is only
  // sending the customer a link to collect payment, so the seller should be
  // alerted to start preparing right away, the same way a COD order already
  // alerts immediately regardless of payment timing. Reuses the exact
  // payment-capture transition; it's guarded on workflowStatus === CREATED,
  // so if the customer later actually pays, the equivalent call inside
  // handleOrderSideEffectsFromPaymentStatus just no-ops (already moved on) —
  // no double alert.
  await Promise.all(
    orders.map(async (order) => {
      try {
        await moveOrderToSellerPendingAfterPayment(order._id);
        // moveOrderToSellerPendingAfterPayment only fires the realtime
        // socket alert (afterPlaceOrderV2 → "order:new") — the push
        // notification is a separate emit in the normal payment-capture
        // path (handleOrderSideEffectsFromPaymentStatus), so it's repeated
        // here too, same event/payload shape.
        emitNotificationEvent(NOTIFICATION_EVENTS.NEW_ORDER, {
          orderId: order.orderId,
          sellerId: order.seller,
        });
      } catch (error) {
        console.warn("[phoneOrderService] seller alert failed:", error.message);
      }
    }),
  );

  const token = signPhoneOrderPayLinkToken({ orderRef, customerId: customer._id });
  const expiresAt = new Date(Date.now() + PAY_LINK_EXPIRY_MS);
  const payLinkUrl = `${process.env.FRONTEND_URL}/pay/${token}`;

  const sentVia = [];
  const notifyErrors = [];
  const channels = notifyVia || [];
  if (channels.includes("whatsapp")) {
    const wa = await sendPayLinkWhatsapp({
      phone: customer.phone,
      name: customer.name,
      orderId: displayOrderId(primaryOrder),
      amount,
      payLinkUrl,
    });
    if (wa.success) sentVia.push("whatsapp");
    else notifyErrors.push({ channel: "whatsapp", message: wa.error });
  }
  if (channels.includes("sms") && customer.phone) {
    try {
      await sendPhoneOrderPayLinkSms({ phone: customer.phone, payLinkUrl, amount });
      sentVia.push("sms");
    } catch (err) {
      console.warn("[phoneOrderService] SMS send failed:", err.message);
    }
  }
  if (channels.includes("email") && customer.email) {
    try {
      await sendOrderPaymentLinkEmail({
        email: customer.email,
        name: customer.name,
        orderId: primaryOrder?.orderId,
        amount,
        payLinkUrl,
        expiresAt,
      });
      sentVia.push("email");
    } catch (err) {
      console.warn("[phoneOrderService] Email send failed:", err.message);
    }
  }

  // Tracking link goes out at placement and again when a courier is assigned.
  if (primaryOrder) {
    const track = await sendTrackingLinkForOrder(primaryOrder);
    if (!track.success) notifyErrors.push({ channel: "whatsapp-tracking", message: track.error });
  }

  const orderIds = orders.map((order) => order._id);
  if (orderIds.length) {
    const actorStamp =
      placementActorRole === "seller"
        ? { placedBySeller: placedByActorId }
        : { placedByAdmin: placedByActorId };
    const paymentLinkActorStamp =
      placementActorRole === "seller"
        ? { createdBySeller: placedByActorId }
        : { createdByAdmin: placedByActorId };

    await Order.updateMany(
      { _id: { $in: orderIds } },
      {
        $set: {
          ...actorStamp,
          placementChannel: "ADMIN_PHONE_ORDER",
          paymentLink: {
            token,
            url: payLinkUrl,
            sentVia,
            sentAt: new Date(),
            expiresAt,
            ...paymentLinkActorStamp,
          },
        },
      },
    );
  }

  return {
    order: primaryOrder,
    orders,
    duplicate: Boolean(placement.duplicate),
    paymentLinkUrl: payLinkUrl,
    sentVia,
    notifyErrors,
  };
}
