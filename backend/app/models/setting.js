import mongoose from "mongoose";
import {
    ALL_DELIVERY_PRICING_MODES,
    ALL_HANDLING_FEE_STRATEGIES,
} from "../constants/finance.js";

const settingSchema = new mongoose.Schema(
    {
        // General
        appName: {
            type: String,
            default: "Zinto",
        },
        supportEmail: {
            type: String,
            default: "support@zinto.in",
        },
        supportPhone: {
            type: String,
            default: "",
        },
        currencySymbol: {
            type: String,
            default: "₹",
        },
        currencyCode: {
            type: String,
            default: "INR",
        },
        timezone: {
            type: String,
            default: "Asia/Kolkata",
        },

        // Branding
        logoUrl: String,
        faviconUrl: String,
        primaryColor: {
            type: String,
            default: "#0ea5e9",
        },
        secondaryColor: {
            type: String,
            default: "#64748b",
        },

        // Legal
        companyName: String,
        taxId: String,
        address: String,

        // Tax (GST/TCS) — rate the Accountant's GST/TCS module applies to
        // GMV to compute TCS liability under section 52 for e-commerce
        // operators. Configurable since it's a government-set rate that can
        // change.
        tcsRatePercent: {
            type: Number,
            default: 1,
            min: 0,
        },
        // Rate applied to the platform's own commission + subscription
        // income to estimate output GST liability (see gstTcsService.js).
        // Defaults to the standard services slab; confirm with your CA.
        commissionSubscriptionGstRatePercent: {
            type: Number,
            default: 18,
            min: 0,
        },

        // Social
        facebook: String,
        twitter: String,
        instagram: String,
        linkedin: String,
        youtube: String,

        // Apps
        playStoreLink: String,
        appStoreLink: String,

        // SEO
        metaTitle: String,
        metaDescription: String,
        metaKeywords: String,
        keywords: [{ type: String }], // Array for structured SEO keywords

        // Optional: multi-tenant (null = default tenant)
        tenantId: {
            type: mongoose.Schema.Types.ObjectId,
            default: null,
            index: true,
        },

        // Returns / logistics configuration
        returnDeliveryCommission: {
            // Flat amount per return pickup, paid by seller
            type: Number,
            default: 30,
        },

        /**
         * Finance / delivery pricing rules (single source of truth).
         * Existing keys are kept for backward compatibility.
         */
        deliveryPricingMode: {
            type: String,
            enum: ALL_DELIVERY_PRICING_MODES,
            default: "distance_based",
        },
        pricingMode: {
            type: String,
            enum: ALL_DELIVERY_PRICING_MODES,
            default: "distance_based",
        },
        customerBaseDeliveryFee: {
            type: Number,
            default: 30,
            min: 0,
        },
        riderBasePayout: {
            type: Number,
            default: 30,
            min: 0,
        },
        baseDeliveryCharge: {
            type: Number,
            default: 30,
            min: 0,
        },
        baseDistanceCapacityKm: {
            type: Number,
            default: 0.5,
            min: 0,
        },
        incrementalKmSurcharge: {
            type: Number,
            default: 10,
            min: 0,
        },
        deliveryPartnerRatePerKm: {
            type: Number,
            default: 5,
            min: 0,
        },
        fleetCommissionRatePerKm: {
            type: Number,
            default: 5,
            min: 0,
        },
        fixedDeliveryFee: {
            type: Number,
            default: 30,
            min: 0,
        },
        handlingFeeStrategy: {
            type: String,
            enum: ALL_HANDLING_FEE_STRATEGIES,
            default: "highest_category_fee",
        },
        codEnabled: {
            type: Boolean,
            default: true,
        },
        onlineEnabled: {
            type: Boolean,
            default: true,
        },
        /**
         * Legacy generic customer surcharge — superseded by the distinct
         * oddHourSurcharge/weatherSurcharge blocks below. Kept only so old
         * Setting documents that haven't been migrated still resolve to
         * something sensible (see scripts/migrate_surcharge_split.js).
         */
        customerSurchargeEnabled: {
            type: Boolean,
            default: false,
        },
        customerSurchargeAmount: {
            type: Number,
            default: 0,
            min: 0,
        },
        customerSurchargeReason: {
            type: String,
            trim: true,
            default: "",
        },
        /**
         * Odd-hour delivery surcharge — auto-applied when an order is placed
         * inside the configured time window (e.g. 22:00-06:00). Independently
         * split between platform and seller.
         */
        oddHourSurcharge: {
            enabled: { type: Boolean, default: false },
            amount: { type: Number, default: 0, min: 0 },
            windowStart: { type: String, default: "22:00" }, // HH:mm
            windowEnd: { type: String, default: "06:00" },   // HH:mm
            revenueSplit: {
                platform: { type: Number, default: 100, min: 0, max: 100 },
                seller: { type: Number, default: 0, min: 0, max: 100 },
            },
        },
        /**
         * Weather surcharge — manually toggled by admin (no automated weather
         * feed is integrated). Independently split between platform and seller.
         */
        weatherSurcharge: {
            enabled: { type: Boolean, default: false },
            amount: { type: Number, default: 0, min: 0 },
            activatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
            activatedAt: { type: Date, default: null },
            revenueSplit: {
                platform: { type: Number, default: 100, min: 0, max: 100 },
                seller: { type: Number, default: 0, min: 0, max: 100 },
            },
        },
        /** Flat fee added to every order on top of the resolved customer surcharge. */
        platformFee: {
            type: Number,
            default: 0,
            min: 0,
        },
        /** Orders with a subtotal at/above this amount get free delivery. 0 = disabled. */
        freeDeliveryThreshold: {
            type: Number,
            default: 0,
            min: 0,
        },
        bulkOrderQtyThreshold: {
            type: Number,
            default: 20,
            min: 1,
        },
        bulkOrderValueThreshold: {
            type: Number,
            default: 15000,
            min: 0,
        },
        bulkOrderCommissionRate: {
            type: Number,
            default: 0, // 0 = use standard resolved commission, no bulk override
            min: 0,
        },
        freeTierProductLimit: {
            type: Number,
            default: 30,
            min: 1,
        },
        overLimitCommissionSurchargePercent: {
            type: Number,
            default: 5,
            min: 0,
        },
        // Controls what happens once a commission-model seller publishes past
        // freeTierProductLimit: "soft" (default) keeps publishing allowed and
        // only applies the surcharge above; "hard" blocks creating further
        // products until the seller picks a subscription plan. Admin-set —
        // there's no code-level "right answer" here.
        freeTierEnforcementMode: {
            type: String,
            enum: ["soft", "hard"],
            default: "soft",
        },
        sellerSettlementModuleEnabled: {
            type: Boolean,
            default: true,
        },
        replacementPriceTolerancePercent: {
            type: Number,
            default: 0, // 0 = replacement must match original item price exactly
            min: 0,
        },
        alternativesDisplayLimit: {
            type: Number,
            default: 6,
            min: 1,
            max: 20,
        },
        lowStockAlertsEnabled: {
            type: Boolean,
            default: true,
        },
        productApproval: {
            sellerCreateRequiresApproval: {
                type: Boolean,
                default: false,
            },
            sellerEditRequiresApproval: {
                type: Boolean,
                default: false,
            },
        },
        defaultDeliveryProvider: {
            type: String,
            enum: ['zinto', 'external'],
            default: 'zinto',
        },

        subscriptionPayment: {
            bankName: { type: String, trim: true, default: "" },
            accountHolder: { type: String, trim: true, default: "" },
            accountNumber: { type: String, trim: true, default: "" },
            ifsc: { type: String, trim: true, default: "" },
            upiId: { type: String, trim: true, default: "" },
            paymentInstructions: { type: String, trim: true, default: "" },
        },

        // Platform Operating Hours & Refund Rules
        operatingHours: {
            enabled: { type: Boolean, default: false },
            startHour: { type: String, default: "06:00" }, // HH:mm format (24h)
            endHour: { type: String, default: "22:00" },   // 10:00 PM default cutoff
            cutoffMessage: { type: String, default: "Orders are currently closed. We accept orders between 6:00 AM and 10:00 PM." },
        },
        refundWindowHours: {
            type: Number,
            default: 24,
            min: 0,
        },

        // Global delivery-time limit. Customers see a countdown to
        // (start + windowHours); instant orders start at seller acceptance,
        // scheduled/pre-orders at the end of the chosen slot.
        delivery: {
            windowHours: { type: Number, default: 3, min: 0.25, max: 72 },
        },

        // Complaint Window + Seller Settlement configuration (BRD section 9:
        // "the 24-hour window, 7-day limit, GST rate, commission rate and
        // delivery charge are settings, not fixed in code"). GST/commission/
        // delivery already live in the finance settings above; these cover the
        // complaint/settlement-specific knobs.
        complaint: {
            windowHours: { type: Number, default: 24, min: 0 },   // raise window after delivery
            slaDays: { type: Number, default: 7, min: 1 },         // must be closed within
            day5AlertEnabled: { type: Boolean, default: true },    // alert Admin + Owner on day 5
            day5AlertDay: { type: Number, default: 5, min: 1 },    // which day the alert fires
            photosRequired: { type: Boolean, default: false },     // open question — default per BRD assumption
            maxPhotosPerItem: { type: Number, default: 4, min: 1 },
            settlementHoldScope: {
                type: String,
                enum: ["whole_order", "complained_amount"],
                default: "whole_order",
            },
        },

        // Razorpay integration (per the BRD: Payments status for Check 2,
        // RazorpayX Payouts for automatic settlement, webhook for payout
        // success/failure). Secrets should come from env in production — these
        // fields are for non-secret config + the webhook enable flag.
        razorpay: {
            enabled: { type: Boolean, default: false },
            keyId: { type: String, default: "" },
            payoutAccountNumber: { type: String, default: "" }, // RazorpayX source account
            payoutMode: { type: String, default: "IMPS" },       // IMPS/NEFT/UPI
            webhookEnabled: { type: Boolean, default: false },
            // BRD open question: "the Razorpay deduction is about 2.35%... also
            // mentioned ₹200. Confirm the correct figure." Shown informationally
            // in the Admin/Finance "Order money" box only (BRD SET-11) — it is
            // NEVER subtracted from the seller's settled amount; the BRD formula
            // (quoted − complaint − packing − extra − quality − priceMismatch −
            // misc) never lists a gateway-fee deduction, so Zinto absorbs it.
            payoutFeePercent: { type: Number, default: 2.35, min: 0 },
        },

        // Seller Settlement maker/checker control (BRD SEC-05, open question:
        // "confirm whether the reviewer and payer must be different people").
        // Defaults to false (today's behavior, unchanged) so this is opt-in.
        settlement: {
            requireDifferentReviewerAndPayer: { type: Boolean, default: false },
        },

        // Delivery-time estimate shown on store cards / store detail / checkout —
        // one computed value (see deliveryEtaService.js) instead of independent
        // hardcoded strings scattered across frontend components.
        deliveryEta: {
            basePrepTimeMinutes: { type: Number, default: 8, min: 0 },
            minutesPerKm: { type: Number, default: 4, min: 0 },
            rangeSpreadMinutes: { type: Number, default: 7, min: 0 },
        },
    },
    {
        timestamps: true,
    }
);

settingSchema.pre("save", function syncFinanceAliases() {
    if (!this.pricingMode && this.deliveryPricingMode) {
        this.pricingMode = this.deliveryPricingMode;
    }
    if (!this.deliveryPricingMode && this.pricingMode) {
        this.deliveryPricingMode = this.pricingMode;
    }

    if (this.baseDeliveryCharge == null) {
        this.baseDeliveryCharge = this.customerBaseDeliveryFee ?? 30;
    }
    if (this.customerBaseDeliveryFee == null) {
        this.customerBaseDeliveryFee = this.baseDeliveryCharge ?? 30;
    }

    if (this.riderBasePayout == null) {
        this.riderBasePayout = this.baseDeliveryCharge ?? this.customerBaseDeliveryFee ?? 30;
    }

    if (this.fleetCommissionRatePerKm == null && this.deliveryPartnerRatePerKm != null) {
        this.fleetCommissionRatePerKm = this.deliveryPartnerRatePerKm;
    }
    if (this.deliveryPartnerRatePerKm == null && this.fleetCommissionRatePerKm != null) {
        this.deliveryPartnerRatePerKm = this.fleetCommissionRatePerKm;
    }

    if (this.fixedDeliveryFee == null) {
        this.fixedDeliveryFee = this.baseDeliveryCharge ?? this.customerBaseDeliveryFee ?? 30;
    }
});

export default mongoose.model("Setting", settingSchema);
