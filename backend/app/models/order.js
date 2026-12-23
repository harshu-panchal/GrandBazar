import mongoose from "mongoose";
import { WORKFLOW_STATUS } from "../constants/orderWorkflow.js";
import {
  ALL_ORDER_PAYMENT_STATUSES,
  ALL_ORDER_SETTLEMENT_STATUSES,
  ALL_PAYMENT_MODES,
  ALL_SETTLEMENT_STATES,
  ALL_PAYOUT_MODES,
  CURRENCY,
} from "../constants/finance.js";
import { attachVariantNames } from "../utils/orderVariantNames.js";

const orderSchema = new mongoose.Schema(
  {
    orderId: {
      type: String,
      required: true,
      unique: true,
    },
    // Short, human-friendly order number for display/search across all
    // panels. `orderId` above remains the long internal lookup key used
    // system-wide and must not be removed or replaced.
    shortOrderId: {
      type: String,
      unique: true,
      sparse: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
    },
    items: [
      {
        product: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Product",
          required: true,
        },
        name: String,
        quantity: {
          type: Number,
          required: true,
          min: 1,
        },
        price: {
          type: Number,
          required: true,
        },
        variantSlot: String,
        variantName: String,
        image: String,
      },
    ],
    address: {
      type: {
        type: String,
        enum: ["Home", "Work", "Other"],
        default: "Home",
      },
      name: String,
      address: String,
      city: String,
      state: String,
      phone: String,
      landmark: String,
      location: {
        lat: Number,
        lng: Number,
      },
    },
    payment: {
      method: {
        type: String,
        enum: ["cash", "online", "wallet"],
        default: "cash",
      },
      status: {
        type: String,
        enum: ["pending", "completed", "failed", "refunded"],
        default: "pending",
      },
      transactionId: String,
    },
    pricing: {
      subtotal: Number,
      deliveryFee: Number,
      platformFee: Number,
      gst: Number,
      tip: {
        type: Number,
        default: 0,
      },
      discount: {
        type: Number,
        default: 0,
      },
      total: Number,
      walletAmount: {
        type: Number,
        default: 0,
      },
    },
    paymentMode: {
      type: String,
      enum: ALL_PAYMENT_MODES,
      default: "COD",
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ALL_ORDER_PAYMENT_STATUSES,
      default: "CREATED",
      index: true,
    },
    stockReservation: {
      status: {
        type: String,
        enum: ["RESERVED", "COMMITTED", "RELEASED"],
        default: "COMMITTED",
        index: true,
      },
      reservedAt: {
        type: Date,
        default: Date.now,
      },
      expiresAt: {
        type: Date,
        default: null,
      },
      releasedAt: {
        type: Date,
        default: null,
      },
    },
    checkoutGroupId: {
      type: String,
      index: true,
      default: null,
    },
    checkoutGroupSize: {
      type: Number,
      default: 1,
    },
    checkoutGroupIndex: {
      type: Number,
      default: 0,
    },
    placement: {
      idempotencyKey: {
        type: String,
        default: undefined,
      },
      idempotencyKeyExpiry: {
        type: Date,
        default: null,
      },
      createdFrom: {
        type: String,
        enum: ["DIRECT_ITEMS", "CART"],
        default: "DIRECT_ITEMS",
      },
    },
    orderStatus: {
      type: String,
      default: "pending",
      index: true,
    },
    settlementStatus: {
      overall: {
        type: String,
        enum: ALL_ORDER_SETTLEMENT_STATUSES,
        default: "PENDING",
      },
      sellerPayout: {
        type: String,
        enum: ["NOT_APPLICABLE", "HOLD", "PENDING", "PROCESSING", "COMPLETED", "FAILED", "CANCELLED"],
        default: "PENDING",
      },
      riderPayout: {
        type: String,
        enum: ["NOT_APPLICABLE", "PENDING", "PROCESSING", "COMPLETED", "FAILED"],
        default: "PENDING",
      },
      // Seller Settlement BRD state machine (finer-grained than `overall`):
      // WINDOW_OPEN -> HELD -> READY -> REVIEWED -> PAYING -> SETTLED/FAILED.
      // Decided server-side; drives the "Settle Now" gating and the 4 dots.
      settlementState: {
        type: String,
        enum: [...ALL_SETTLEMENT_STATES, null],
        default: null,
        index: true,
      },
      adminEarningCredited: {
        type: Boolean,
        default: false,
      },
      reconciledAt: {
        type: Date,
        default: null,
      },
    },
    distanceSnapshot: {
      distanceKmActual: { type: Number, default: 0 },
      distanceKmRounded: { type: Number, default: 0 },
      source: { type: String, default: "haversine" },
    },
    pricingSnapshot: {
      deliverySettings: {
        type: Object,
        default: {},
      },
      handlingFeeStrategy: {
        type: String,
        default: null,
      },
      handlingCategoryUsed: {
        type: Object,
        default: {},
      },
      categoryCommissionSettings: {
        type: Array,
        default: [],
      },
    },
    paymentBreakdown: {
      currency: { type: String, default: CURRENCY },
      productSubtotal: { type: Number, default: 0 },
      deliveryFeeCharged: { type: Number, default: 0 },
      handlingFeeCharged: { type: Number, default: 0 },
      packingFeeCharged: { type: Number, default: 0 },
      tipTotal: { type: Number, default: 0 },
      discountTotal: { type: Number, default: 0 },
      taxTotal: { type: Number, default: 0 },
      cgstTotal: { type: Number, default: 0 },
      sgstTotal: { type: Number, default: 0 },
      igstTotal: { type: Number, default: 0 },
      taxJurisdiction: { type: String, enum: ["intra_state", "inter_state", null], default: null },
      customerSurchargeAmount: { type: Number, default: 0 },
      customerSurchargeReason: { type: String, default: "" },
      oddHourSurchargeAmount: { type: Number, default: 0 },
      weatherSurchargeAmount: { type: Number, default: 0 },
      // City-wise billing (Slice 1 — populated once checkout wires the
      // resolver in Slice 2). All fields are additive; existing consumers
      // remain unaffected.
      billingSource: { type: String, enum: ["CITY", "GLOBAL", null], default: null },
      billingCityKey: { type: String, default: "" },
      billingCityName: { type: String, default: "" },
      extraChargesTotal: { type: Number, default: 0 },
      extraCharges: {
        type: [
          {
            _id: false,
            name: { type: String, default: "" },
            type: { type: String, default: "flat" },
            amount: { type: Number, default: 0 },
            appliesTo: { type: String, default: "all_orders" },
            revenueType: { type: String, default: "platform" },
            platformShare: { type: Number, default: 0 },
            sellerShare: { type: Number, default: 0 },
            riderShare: { type: Number, default: 0 },
          },
        ],
        default: [],
      },
      isBulkOrder: { type: Boolean, default: false },
      bulkOrderReason: { type: String, enum: ["value_threshold", "qty_threshold", null], default: null },
      bulkOrderLineIndexes: { type: [Number], default: [] },
      packagingChargeAmount: { type: Number, default: 0 },
      productPackagingChargeAmount: { type: Number, default: 0 },
      grandTotal: { type: Number, default: 0 },
      sellerPayoutTotal: { type: Number, default: 0 },
      adminProductCommissionTotal: { type: Number, default: 0 },
      riderPayoutBase: { type: Number, default: 0 },
      riderPayoutDistance: { type: Number, default: 0 },
      riderPayoutBonus: { type: Number, default: 0 },
      riderTipAmount: { type: Number, default: 0 },
      riderPayoutTotal: { type: Number, default: 0 },
      platformLogisticsMargin: { type: Number, default: 0 },
      platformTotalEarning: { type: Number, default: 0 },
      codCollectedAmount: { type: Number, default: 0 },
      codGrossCollectedAmount: { type: Number, default: 0 },
      codRiderCommissionRetained: { type: Number, default: 0 },
      codRemittedAmount: { type: Number, default: 0 },
      codPendingAmount: { type: Number, default: 0 },
      walletAmount: { type: Number, default: 0 },
      distanceKmActual: { type: Number, default: 0 },
      distanceKmRounded: { type: Number, default: 0 },
      snapshots: {
        deliverySettings: { type: Object, default: {} },
        categoryCommissionSettings: { type: Array, default: [] },
        handlingFeeStrategy: { type: String, default: null },
        handlingCategoryUsed: { type: Object, default: {} },
        packingFeeStrategy: { type: String, default: null },
        packingCategoryUsed: { type: Object, default: {} },
        // Frozen city billing config used to price this order. Once set,
        // never mutated — historical orders remain immutable even after
        // the live CityBillingConfig doc changes.
        cityBillingConfig: { type: Object, default: null },
      },
      lineItems: {
        type: Array,
        default: [],
      },
    },
    couponId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Coupon",
      default: null,
    },
    couponCode: { type: String, default: null, trim: true },
    freeDeliveryApplied: { type: Boolean, default: false },
    isBulkOrder: { type: Boolean, default: false, index: true },
    bulkOrderReason: { type: String, enum: ["value_threshold", "qty_threshold", null], default: null },
    rewardGrants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "RewardGrant",
      },
    ],
    financeFlags: {
      onlinePaymentCaptured: { type: Boolean, default: false },
      codMarkedCollected: { type: Boolean, default: false },
      deliveredSettlementApplied: { type: Boolean, default: false },
      sellerPayoutQueued: { type: Boolean, default: false },
      riderPayoutQueued: { type: Boolean, default: false },
      adminEarningCredited: { type: Boolean, default: false },
      guestCourierAdminEarningCredited: { type: Boolean, default: false },
      guestReturnAdminEarningCredited: { type: Boolean, default: false },
      rewardsApplied: { type: Boolean, default: false },
      sellerPayoutHeld: { type: Boolean, default: false },
      // Distinct from the automatic return-window hold: set only when an
      // admin explicitly places a payout on hold (see
      // adminFinanceController.js holdSellerPayoutController). Excluded
      // from returnWindowReleaseJob.js's auto-release query — a manual
      // hold only clears via the matching manual release action, even if
      // the return window has since expired.
      manualSettlementHold: { type: Boolean, default: false },
      manualSettlementHoldReason: { type: String, default: "" },
      // Set once reverseOrderFinanceOnCancellation has run for this order —
      // prevents a double wallet credit/debit if cancellation compensation
      // is ever triggered more than once for the same order.
      cancellationReversed: { type: Boolean, default: false },
      // Set when a customer adds items to an already-placed ONLINE order and
      // their wallet balance doesn't fully cover the extra cost (see
      // addItemsToOrder in orderPriceAdjustmentService.js). The uncollected
      // remainder is tracked in paymentBreakdown.codPendingAmount and must be
      // collected as cash at delivery, same as a COD order, even though
      // paymentMode stays "ONLINE" for the original portion.
      hasExtraCashDue: { type: Boolean, default: false },
      deliverySettlementRetryCount: { type: Number, default: 0 },
      deliverySettlementRetryAt: { type: Date, default: null },
    },
    status: {
      type: String,
      enum: [
        "pending",
        "confirmed",
        "packed",
        "handed_over_to_logistics",
        "ready_for_pickup",
        "out_for_delivery",
        "delivered",
        "cancelled",
        "reschedule_requested",
        "rescheduled",
        "price_revised",
        "awaiting_extra_payment",
        "partial_cancelled",
        "partial_updated",
        "customer_confirmation",
        "preparing",
        "completed",
        "refunded",
        "disputed",
        "preorder_confirmed",
      ],
      default: "pending",
    },
    workflowStatus: {
      type: String,
      enum: Object.values(WORKFLOW_STATUS),
    },
    workflowVersion: {
      type: Number,
      default: 1,
    },
    // BRD OPR-01/84: which operator first reviewed this order, for the
    // Operations Console's dashboard table — distinct from
    // ExceptionQueue.acknowledgedBy (Phase 3/6), which is about claiming a
    // STALLED order. This is informational only: it never gates any action.
    acknowledgedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    acknowledgedAt: {
      type: Date,
      default: null,
    },
    // Absolute cutoff for the seller to accept: 24 h after placement by
    // default. The reminder job pings the seller every N minutes until
    // this deadline is reached; on hit the order is auto-cancelled.
    sellerPendingExpiresAt: Date,
    sellerAcceptDeadline: Date,
    sellerReminderCount: { type: Number, default: 0 },
    lastSellerReminderAt: Date,
    deliverySearchExpiresAt: Date,
    sellerAcceptedAt: Date,
    assignedAt: Date,
    assignedByAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    assignmentVersion: {
      type: Number,
      default: 0,
    },
    // Set when an admin/operator places this order for a customer over the
    // phone, distinct from assignedByAdmin (reassignment of an existing
    // order to a different store) to keep the two audit trails separate.
    placedByAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    // Set when a seller (or their sub-staff) places this order for a
    // customer who called their shop directly — same ADMIN_PHONE_ORDER
    // placementChannel as the admin flow (it denotes "operator phone order",
    // not literally admin), but a distinct actor field so attribution
    // doesn't collide with placedByAdmin.
    placedBySeller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      default: null,
    },
    placementChannel: {
      type: String,
      enum: ["CUSTOMER_APP", "ADMIN_PHONE_ORDER"],
      default: "CUSTOMER_APP",
    },
    // Record of the pay-by-link sent for an admin phone order. The signed
    // token itself (not this record) is the source of truth for validity;
    // this is just a support/audit trail of what was sent and when.
    paymentLink: {
      token: String,
      url: String,
      sentVia: [String],
      sentAt: Date,
      expiresAt: Date,
      createdByAdmin: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Admin",
        default: null,
      },
      createdBySeller: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Store",
        default: null,
      },
    },
    deliverySearchMeta: {
      radiusMeters: { type: Number, default: 5000 },
      attempt: { type: Number, default: 1 },
      lastBroadcastAt: Date,
    },
    pickupConfirmedAt: Date,
    pickupReadyAt: Date,
    handedOverToLogisticsAt: Date,
    // Seller-signaled "I've finished packing" for platform-logistics orders —
    // distinct from the rider-driven PICKUP_READY workflow status, which still
    // only flips once the rider physically arrives at the store. Lets the
    // seller communicate readiness even though they don't own that transition.
    sellerPackedAt: Date,
    outForDeliveryAt: Date,
    deliveryRiderStep: {
      type: Number,
      min: 0,
      max: 4,
    },
    timeSlot: {
      type: String,
      default: "now",
    },
    fulfillmentType: {
      type: String,
      enum: ["instant", "scheduled", "preorder"],
      default: "instant",
      index: true,
    },
    schedule: {
      deliveryDate: { type: Date, default: null },
      windowLabel: { type: String, default: "" },
      windowStart: { type: String, default: "" },
      windowEnd: { type: String, default: "" },
      cutoffAt: { type: Date, default: null },
      activationAt: { type: Date, default: null },
      activationJobId: { type: String, default: null },
      activatedAt: { type: Date, default: null },
      timezone: { type: String, default: "Asia/Kolkata" },
    },
    // Delivery countdown. limitHours is snapshotted from Setting.delivery at
    // placement (editable per order); startAt is null for an instant order
    // until the seller accepts. Seller/admin can override startAt/limitHours.
    deliveryTimer: {
      limitHours: { type: Number, default: null },
      startAt: { type: Date, default: null },
      deadlineAt: { type: Date, default: null },
      startSource: { type: String, enum: ["auto", "manual"], default: "auto" },
      delayAlertedAt: { type: Date, default: null },
      history: [
        {
          _id: false,
          at: { type: Date, default: Date.now },
          by: { type: String, default: "" },
          byModel: { type: String, default: "" },
          fromStartAt: { type: Date, default: null },
          toStartAt: { type: Date, default: null },
          fromLimitHours: { type: Number, default: null },
          toLimitHours: { type: Number, default: null },
          reason: { type: String, default: "" },
        },
      ],
    },
    preOrderCampaign: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PreOrderCampaign",
      default: null,
      index: true,
    },
    reschedule: {
      status: {
        type: String,
        enum: ["none", "requested", "approved", "rejected"],
        default: "none",
      },
      requestedDeliveryDate: { type: Date, default: null },
      requestedWindowLabel: { type: String, default: "" },
      requestedWindowStart: { type: String, default: "" },
      requestedWindowEnd: { type: String, default: "" },
      reason: { type: String, default: "" },
      requestedAt: { type: Date, default: null },
      requestedBy: {
        type: String,
        enum: ["customer", "seller", "admin", "assistant"],
        default: undefined,
      },
      reviewedAt: { type: Date, default: null },
      reviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        refPath: "reschedule.reviewedByModel",
        default: null,
      },
      reviewedByModel: {
        type: String,
        enum: ["Admin", "Seller"],
        default: undefined,
      },
      reviewNote: { type: String, default: "" },
      history: {
        type: [
          {
            fromDate: Date,
            fromWindowLabel: String,
            toDate: Date,
            toWindowLabel: String,
            changedBy: String,
            changedAt: { type: Date, default: Date.now },
            note: String,
          },
        ],
        default: [],
      },
    },
    priceAdjustment: {
      status: {
        type: String,
        enum: ["none", "pending", "awaiting_payment", "applied", "cancelled"],
        default: "none",
      },
      direction: {
        type: String,
        enum: ["none", "increase", "decrease"],
        default: "none",
      },
      deltaAmount: { type: Number, default: 0 },
      previousGrandTotal: { type: Number, default: 0 },
      newGrandTotal: { type: Number, default: 0 },
      reason: { type: String, default: "" },
      creditNoteId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "CreditNote",
        default: null,
      },
      extraPaymentRef: { type: String, default: "" },
      extraPaymentGatewayOrderId: { type: String, default: "" },
      extraPaymentGatewayPaymentId: { type: String, default: "" },
      extraPaymentAmountPaise: { type: Number, default: 0 },
      extraPaymentDeadlineAt: { type: Date, default: null },
      extraPaymentJobId: { type: String, default: null },
      priorWorkflowStatus: { type: String, default: "" },
      priorLegacyStatus: { type: String, default: "" },
      // Every adjustment (any direction, any payment mode) is staged here and
      // only copied onto the order's real items/pricing once the customer
      // approves (or pays, for an online increase) — order.items/pricing
      // never change until then, so a rejection or timeout needs no revert.
      requiresPayment: { type: Boolean, default: false },
      proposedItems: {
        type: [
          {
            product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
            name: String,
            quantity: Number,
            price: Number,
            variantSlot: String,
            variantName: String,
            image: String,
          },
        ],
        default: [],
      },
      proposedPartialCancelIndexes: { type: [Number], default: [] },
      proposedBreakdown: { type: mongoose.Schema.Types.Mixed, default: null },
      history: {
        type: [
          {
            direction: String,
            deltaAmount: Number,
            reason: String,
            changedBy: String,
            changedAt: { type: Date, default: Date.now },
          },
        ],
        default: [],
      },
    },
    itemAdditionRequest: {
      status: {
        type: String,
        enum: ["none", "requested", "approved", "rejected", "cancelled"],
        default: "none",
      },
      requestedItems: [
        {
          product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
          name: String,
          variantSku: String,
          variantLabel: String,
          quantity: Number,
          price: Number,
          image: String,
        },
      ],
      proposedItems: [
        {
          product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
          name: String,
          quantity: Number,
          price: Number,
          variantSlot: String,
          variantName: String,
          image: String,
        },
      ],
      deltaAmount: { type: Number, default: 0 },
      walletUsed: { type: Number, default: 0 },
      cashDueAtDelivery: { type: Number, default: 0 },
      previousGrandTotal: { type: Number, default: 0 },
      newGrandTotal: { type: Number, default: 0 },
      proposedBreakdown: { type: mongoose.Schema.Types.Mixed, default: null },
      requestedAt: { type: Date, default: null },
      reviewedAt: { type: Date, default: null },
      reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Seller", default: null },
      reviewNote: { type: String, default: "" },
      reason: { type: String, default: "" },
    },
    modificationVersion: {
      type: Number,
      default: 0,
    },
    modificationTimeline: {
      type: [
        {
          version: { type: Number, default: 0 },
          type: { type: String, default: "" },
          actorRole: { type: String, default: "" },
          actorId: { type: String, default: "" },
          note: { type: String, default: "" },
          meta: { type: Object, default: {} },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    /** Latest admin store reassignment (also mirrored in modificationTimeline). */
    storeReassignment: {
      fromStoreId: { type: String, default: "" },
      toStoreId: { type: String, default: "" },
      fromShopName: { type: String, default: "" },
      toShopName: { type: String, default: "" },
      reason: { type: String, default: "" },
      note: { type: String, default: "" },
      reassignedAt: { type: Date, default: null },
      reassignedBy: { type: String, default: "" },
      previousWorkflowStatus: { type: String, default: "" },
      // Price-difference settlement between the old and new store's catalog
      // prices for the same items — see orderReassignService.js.
      priceDirection: { type: String, enum: ["increase", "decrease", "none"], default: "none" },
      priceDeltaAmount: { type: Number, default: 0 },
      priceDifferenceHandling: { type: String, enum: ["customer_pays", "platform_absorbs", null], default: null },
      walletCreditedToCustomer: { type: Number, default: 0 },
      walletDebitedFromCustomer: { type: Number, default: 0 },
      codPendingAdded: { type: Number, default: 0 },
      platformAbsorbedAmount: { type: Number, default: 0 },
    },
    replacementRequests: {
      type: [
        {
          requestId: { type: String, required: true },
          status: {
            type: String,
            enum: ["requested", "approved", "rejected", "expired"],
            default: "requested",
          },
          itemIndex: { type: Number, required: true },
          originalItem: { type: Object, default: {} },
          alternatives: {
            type: [
              {
                product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
                name: { type: String, default: "" },
                price: { type: Number, default: 0 },
                variantSlot: { type: String, default: "" },
                quantity: { type: Number, default: 1 },
              },
            ],
            default: [],
          },
          requestedBy: { type: String, enum: ["seller", "admin", "assistant"], default: "seller" },
          requestedAt: { type: Date, default: Date.now },
          reason: { type: String, default: "" },
          customerDecision: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
          customerDecisionAt: { type: Date, default: null },
          selectedAlternativeIndex: { type: Number, default: null },
          customerNote: { type: String, default: "" },
        },
      ],
      default: [],
    },
    splitDeliveries: {
      type: [
        {
          splitId: { type: String, required: true },
          label: { type: String, default: "" },
          itemIndexes: { type: [Number], default: [] },
          status: {
            type: String,
            enum: ["pending", "processing", "out_for_delivery", "delivered", "cancelled"],
            default: "pending",
          },
          deliveryDate: { type: Date, default: null },
          windowLabel: { type: String, default: "" },
          additionalDeliveryFee: { type: Number, default: 0 },
          assignedDeliveryBoy: { type: mongoose.Schema.Types.ObjectId, ref: "Delivery", default: null },
          trackingLink: { type: String, default: "" },
          createdAt: { type: Date, default: Date.now },
          deliveredAt: { type: Date, default: null },
        },
      ],
      default: [],
    },
    revisedInvoices: {
      type: [
        {
          version: { type: Number, default: 1 },
          source: { type: String, default: "" },
          grandTotal: { type: Number, default: 0 },
          deltaAmount: { type: Number, default: 0 },
          direction: { type: String, default: "none" },
          note: { type: String, default: "" },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    disputeRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Dispute",
      default: null,
      index: true,
    },
    // Complaint Window ticket for this order (replaces disputeRef once the
    // Complaint module is cut over in Phase 8). Set when a COMPLAINT (not plain
    // feedback) is raised; holds the seller settlement until Admin closes it.
    complaintRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Complaint",
      default: null,
      index: true,
    },
    // End of the 24h complaint window = deliveredAt + Setting.complaint.windowHours.
    // Computed and frozen when the order is delivered; after this, no feedback or
    // complaint can be created (enforced in app AND API). Null until delivered.
    complaintWindowClosesAt: { type: Date, default: null, index: true },
    partialCancellation: {
      isPartial: { type: Boolean, default: false },
      cancelledItemIndexes: { type: [Number], default: [] },
      cancelledAt: { type: Date, default: null },
      reason: { type: String, default: "" },
      updatedEtaAt: { type: Date, default: null },
    },
    deliveryBoy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Delivery",
    },
    deliveryPartner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Delivery",
    },
    deliveryAssigneeType: {
      type: String,
      enum: ["none", "registered", "guest", "external"],
      default: "none",
      index: true,
    },
    guestCourierAssignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "GuestCourierAssignment",
      default: null,
    },
    // Server-persisted fallback for temporary-courier tracking. Firebase is
    // still the primary high-frequency channel, but this snapshot also feeds
    // Socket.IO and lets customer tracking recover when RTDB is unavailable.
    guestCourierLiveLocation: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      accuracy: { type: Number, default: null },
      heading: { type: Number, default: null },
      speed: { type: Number, default: null },
      lastUpdatedAt: { type: Date, default: null },
      deliveryId: { type: String, default: "" },
      source: { type: String, default: "" },
    },
    externalLogisticsProvider: String,
    externalTrackingLink: String,
    fulfillmentMethod: {
      type: String,
      enum: ["customer_pickup", "seller_delivery", "platform_logistics"],
      default: "platform_logistics",
    },
    logisticsMode: {
      type: String,
      enum: ["zinto", "external", "pickup"],
      default: "zinto",
    },
    customerPickup: {
      readyAt: { type: Date, default: null },
      // Hidden from every query by default: the seller must not learn the code (an unsalted 6-digit
      // hash is trivially reversible). The plain code/qrToken are returned only to the owning customer.
      otpHash: { type: String, default: null, select: false },
      qrTokenHash: { type: String, default: null, select: false },
      code: { type: String, default: null, select: false },
      qrToken: { type: String, default: null, select: false },
      expiresAt: { type: Date, default: null },
      verifiedAt: { type: Date, default: null },
      verifiedBy: { type: String, enum: ["customer", "seller", ""], default: "" },
      handoverPhotoUrl: { type: String, default: null },
      lastOtpSentAt: { type: Date, default: null },
    },
    fulfillmentMeta: {
      autoSwitched: { type: Boolean, default: false },
      switchReason: { type: String, default: "" },
    },
    cancelledBy: {
      type: String,
      enum: ["customer", "seller", "admin", "system"],
    },
    cancelReason: String,
    cancellationRequest: {
      status: {
        type: String,
        enum: ["none", "pending", "approved", "rejected"],
        default: "none",
      },
      reason: {
        type: String,
        default: "",
      },
      requestedAt: {
        type: Date,
        default: null,
      },
      requestedBy: {
        type: String,
        enum: ["customer", "seller"],
        default: undefined,
      },
      reviewedAt: {
        type: Date,
        default: null,
      },
      reviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Admin",
        default: null,
      },
      adminNote: {
        type: String,
        default: "",
      },
    },
    deviceType: {
      type: String,
      enum: ["Mobile", "Desktop", "Tablet"],
      default: "Mobile",
    },
    trafficSource: {
      type: String,
      enum: ["Direct", "Search", "Social", "Referral"],
      default: "Direct",
    },
    expiresAt: {
      type: Date,
    },
    acceptedAt: {
      type: Date,
    },
    deliveredAt: {
      type: Date,
    },
    skippedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Delivery",
      },
    ],
    returnStatus: {
      type: String,
      enum: [
        "none",
        "return_requested",
        "return_approved",
        "return_rejected",
        "return_pickup_assigned",
        "return_in_transit",
        "return_drop_pending",
        "returned",
        "qc_passed",
        "qc_failed",
        "refund_initiated",
        "refund_completed",
      ],
      default: "none",
    },
    returnRequestedAt: {
      type: Date,
    },
    returnEligibleAt: {
      type: Date,
    },
    returnWindowExpiresAt: {
      type: Date,
    },
    returnDeadline: {
      type: Date,
    },
    returnReason: {
      type: String,
    },
    returnReasonDetail: {
      type: String,
    },
    returnConditionAssurance: {
      type: Boolean,
      default: false,
    },
    returnImages: [{ type: String }],
    returnItems: [
      {
        product: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Product",
          required: true,
        },
        name: String,
        image: {
          type: String,
          default: "",
        },
        quantity: {
          type: Number,
          required: true,
          min: 1,
        },
        price: {
          type: Number,
          required: true,
        },
        variantSlot: String,
        variantName: String,
        itemIndex: {
          type: Number,
        },
        status: {
          type: String,
          enum: ["requested", "approved", "rejected", "returned"],
          default: "requested",
        },
      },
    ],
    returnRejectedReason: {
      type: String,
    },
    returnDeliveryBoy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Delivery",
    },
    returnDeliveryAssigneeType: {
      type: String,
      enum: ["none", "registered", "guest"],
      default: "none",
      index: true,
    },
    returnGuestCourierAssignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "GuestCourierAssignment",
      default: null,
    },
    returnDeliveryCommission: {
      type: Number,
      default: 0,
    },
    returnRefundAmount: {
      type: Number,
      default: 0,
    },
    returnRestockFeeDeducted: {
      type: Number,
      default: 0,
    },
    // The seller's/admin's actual clawback on this return — computed in
    // completeReturnAndRefund but previously never persisted anywhere, so
    // there was no way to show "how much was taken back and from whom" once
    // the return had processed (only the reduced, post-clawback totals were
    // visible on paymentBreakdown, with no record of the delta itself).
    returnSellerClawback: {
      type: Number,
      default: 0,
    },
    returnAdminCommissionClawback: {
      type: Number,
      default: 0,
    },
    returnPickedAt: {
      type: Date,
    },
    returnDeliveredBackAt: {
      type: Date,
    },
    returnQcStatus: {
      type: String,
      enum: ["passed", "failed"],
    },
    returnQcAt: {
      type: Date,
    },
    returnQcBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
    },
    returnQcNote: {
      type: String,
    },
    returnPickupImages: [{ type: String }],
    returnPickupCondition: {
      type: String,
      enum: ["good", "damaged", "suspicious"],
    },
    returnPickupConditionNote: { type: String },
    returnDropVerifiedAt: { type: Date },
    returnDropVerifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Delivery",
    },
    refundIssuedAt: { type: Date },
    sellerPayoutReleasedAt: { type: Date },

    // ---- Seller Settlement detail (BRD section 5) ------------------------
    // All money in rupees (Number) to match the rest of the Order money model.
    // settled = quoted − complaint − packing − extra − quality − priceMismatch
    // − misc, recalculated server-side at pay time (never trust the browser).
    sellerSettlement: {
      // Quoted price the seller deserves, frozen at settlement time from the
      // order's saved per-item seller quote.
      quotedAmount: { type: Number, default: 0 },
      deductions: {
        complaint: { type: Number, default: 0 }, // linked to complaintRef
        packing: { type: Number, default: 0 },
        extra: { type: Number, default: 0 },
        quality: { type: Number, default: 0 },
        priceMismatch: { type: Number, default: 0 },
        misc: { type: Number, default: 0 },
      },
      settledAmount: { type: Number, default: 0 },

      // Review gate (payment blocked until reviewed; SET-17).
      reviewed: { type: Boolean, default: false },
      reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
      reviewedAt: { type: Date, default: null },

      // Payment execution.
      mode: { type: String, enum: [...ALL_PAYOUT_MODES, null], default: null },
      txnNo: { type: String, default: "" }, // manual transaction number
      razorpayPayoutId: { type: String, default: "" }, // RazorpayX payout id
      utr: { type: String, default: "" }, // bank UTR from payout webhook
      payout: { type: mongoose.Schema.Types.ObjectId, ref: "Payout", default: null },

      // Idempotency key — one per settlement so a retry / double click can't pay
      // twice (BRD SET-23, test scenario 10).
      idempotencyKey: { type: String, default: null },

      // Invoice + bulk reference.
      invoiceNo: { type: String, default: "" }, // INV-xxxx
      bulkRef: { type: String, default: "" }, // BS-YYMM-NNN if part of a bulk settlement

      paidAt: { type: Date, default: null },
      // Amounts/deductions are immutable after this is set (BRD: lock after Settled).
      lockedAt: { type: Date, default: null },
      failureReason: { type: String, default: "" },
    },
    pickupProofImages: [{ type: String }],
    deliveryProofImages: [{ type: String }],
    otpValidatedAt: {
      type: Date,
    },
    otpValidationLocation: {
      lat: Number,
      lng: Number,
    },
  },
  { timestamps: true },
);

orderSchema.index({ status: 1, seller: 1, deliveryBoy: 1, createdAt: -1 });
// backend/app/services/databaseIndexManager.js separately (and already,
// per its startup.js wiring) creates {seller:1,status:1,createdAt:-1} and
// {seller:1,workflowStatus:1,createdAt:-1} — good for the seller's
// status-filtered tabs, but neither can serve a sorted, unfiltered
// {seller}-only query (the seller's default "All Orders" view, and
// sellerStatsController's {seller, status:{$ne:"cancelled"}} dashboard
// $match) without an in-memory sort, since status/workflowStatus sits
// between seller and createdAt in the index key order. This one fills
// that specific gap.
orderSchema.index({ seller: 1, createdAt: -1 });
orderSchema.index({ customer: 1, status: 1, createdAt: -1 });
// Seller Settlement idempotency — most orders never settle via this path, so
// the field is null almost always. A unique+SPARSE index does NOT exclude
// that: sparse only skips a field that is truly ABSENT, and Mongoose
// auto-vivifies sellerSettlement (it has nested defaults) on every order,
// writing idempotencyKey: null literally. That made the second order ever
// created collide with the first on the shared null key, and every order
// since (E11000 duplicate key on sellerSettlement.idempotencyKey_1) — see
// the identical, already-fixed case right above: placement.idempotencyKey
// uses the same partialFilterExpression pattern for the same reason.
orderSchema.index(
  { "sellerSettlement.idempotencyKey": 1 },
  {
    unique: true,
    partialFilterExpression: { "sellerSettlement.idempotencyKey": { $type: "string" } },
  },
);
orderSchema.index({ "sellerSettlement.bulkRef": 1 });
orderSchema.index({ complaintWindowClosesAt: 1, "settlementStatus.settlementState": 1 });
orderSchema.index({ status: 1, expiresAt: 1 });
orderSchema.index({ seller: 1, returnStatus: 1, returnRequestedAt: -1 });
orderSchema.index({ workflowStatus: 1, sellerPendingExpiresAt: 1 });
orderSchema.index({ workflowStatus: 1, deliverySearchExpiresAt: 1 });
orderSchema.index({ fulfillmentType: 1, "schedule.deliveryDate": 1, workflowStatus: 1 });
orderSchema.index({ seller: 1, "schedule.deliveryDate": 1, fulfillmentType: 1 });
orderSchema.index({ "schedule.activationAt": 1, workflowStatus: 1 });
orderSchema.index({ "reschedule.status": 1, createdAt: -1 });
orderSchema.index({ "priceAdjustment.status": 1, createdAt: -1 });
orderSchema.index({ preOrderCampaign: 1, workflowStatus: 1 });
orderSchema.index({ deliveryBoy: 1, workflowStatus: 1 });
orderSchema.index({ "cancellationRequest.status": 1, createdAt: -1 });
orderSchema.index({ paymentMode: 1, paymentStatus: 1, createdAt: -1 });
orderSchema.index({ orderStatus: 1, "settlementStatus.overall": 1, createdAt: -1 });
orderSchema.index({ seller: 1, "settlementStatus.sellerPayout": 1, status: 1 });
orderSchema.index({ deliveryBoy: 1, "settlementStatus.riderPayout": 1, status: 1 });
orderSchema.index(
  { customer: 1, "placement.idempotencyKey": 1, createdAt: -1 },
  {
    partialFilterExpression: {
      "placement.idempotencyKey": { $type: "string" },
    },
  },
);
orderSchema.index({ "stockReservation.status": 1, "stockReservation.expiresAt": 1 });
orderSchema.index({ checkoutGroupId: 1, createdAt: -1 });
orderSchema.index({ checkoutGroupId: 1, checkoutGroupIndex: 1 });
// DANGER — DO NOT reintroduce a TTL (expireAfterSeconds) index on Order.
// A previous version of this file declared `{ expireAfterSeconds: 0 }`
// on `placement.idempotencyKeyExpiry`, which caused MongoDB's TTL
// monitor to physically DELETE every order document 24 hours after
// placement (TTL indexes delete the whole document, not a field).
// The idempotency key only needs to live long enough to dedupe a
// retried checkout request; it does not need to control the order's
// lifetime. We keep a plain index for the cleanup job (see
// scripts/cleanupExpiredIdempotencyKeys.js) which nulls the two
// fields after their TTL, without touching the order itself.
orderSchema.index(
  { "placement.idempotencyKeyExpiry": 1 },
  {
    partialFilterExpression: { "placement.idempotencyKeyExpiry": { $type: "date" } },
  },
);

orderSchema.pre('save', function() {
  if (!this.orderStatus) {
    this.orderStatus = this.status || "pending";
  }
  if (!this.status && this.orderStatus) {
    this.status = this.orderStatus;
  }
  if (!this.paymentMode) {
    const method = String(this.payment?.method || "").toLowerCase();
    this.paymentMode = method === "online" ? "ONLINE" : "COD";
  }
  if (!this.paymentStatus) {
    const paymentStatusLegacy = String(this.payment?.status || "").toLowerCase();
    if (this.paymentMode === "ONLINE") {
      this.paymentStatus = paymentStatusLegacy === "completed" ? "PAID" : "CREATED";
    } else {
      this.paymentStatus = paymentStatusLegacy === "completed" ? "CASH_COLLECTED" : "PENDING_CASH_COLLECTION";
    }
  }
  if (!this.settlementStatus?.overall) {
    this.settlementStatus = {
      ...(this.settlementStatus || {}),
      overall: this.settlementStatus?.overall || "PENDING",
      sellerPayout: this.settlementStatus?.sellerPayout || "PENDING",
      riderPayout: this.settlementStatus?.riderPayout || "PENDING",
      adminEarningCredited: Boolean(this.settlementStatus?.adminEarningCredited),
      reconciledAt: this.settlementStatus?.reconciledAt || null,
    };
  }
  if (!this.deliveryPartner && this.deliveryBoy) {
    this.deliveryPartner = this.deliveryBoy;
  }
  if (!this.deliveryBoy && this.deliveryPartner) {
    this.deliveryBoy = this.deliveryPartner;
  }
  if (!this.customer) {
    const error = new Error('Order must have a valid customer reference');
    error.name = 'ValidationError';
    throw error;
  }
});

orderSchema.pre('findOneAndUpdate', function() {
  const update = this.getUpdate();
  if (update.$unset && update.$unset.customer) {
    const error = new Error('Cannot unset customer field from order');
    error.name = 'ValidationError';
    throw error;
  }
  if (update.$set && update.$set.customer === null) {
    const error = new Error('Cannot set customer field to null');
    error.name = 'ValidationError';
    throw error;
  }
});

orderSchema.pre("save", function () {
  return attachVariantNames(this);
});
// Also covers orders saved before variantName existed.
orderSchema.post(/^find/, function (result) {
  return attachVariantNames(result);
});

export default mongoose.model("Order", orderSchema);
