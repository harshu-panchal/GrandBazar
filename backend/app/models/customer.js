import mongoose from "mongoose";
import { normalizePhoneNumber } from "../utils/phone.js";

const addressSchema = new mongoose.Schema({
    label: {
        type: String,
        enum: ["home", "work", "other"],
        default: "home",
    },
    fullAddress: {
        type: String,
        required: true,
    },
    formattedAddress: String,
    placeId: String,
    landmark: String,
    city: String,
    state: String,
    pincode: {
        type: String,
        trim: true,
        validate: {
            validator: (v) => !v || /^\d{6}$/.test(String(v).trim()),
            message: "Pincode must be a valid 6-digit number",
        },
    },
    location: {
        lat: Number,
        lng: Number,
    },
    isDefault: {
        type: Boolean,
        default: false,
    },
});

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            trim: true,
        },

        email: {
            type: String,
            lowercase: true,
            unique: true,
            sparse: true, // phone login users ke liye
        },

        phone: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },

        role: {
            type: String,
            enum: ["user", "admin", "delivery", "seller"],
            default: "user",
        },

        isVerified: {
            type: Boolean,
            default: false,
        },

        /** Created by an operator/seller phone order for an unregistered caller; no OTP login until they sign up (verify clears it). */
        isGuest: {
            type: Boolean,
            default: false,
        },

        /** When the customer accepted Terms & Conditions / Privacy Policy at signup (null for pre-existing accounts). */
        termsAcceptedAt: {
            type: Date,
            default: null,
        },

        otp: {
            type: String,
            select: false,
        },

        otpExpiry: {
            type: Date,
            select: false,
        },

        otpHash: {
            type: String,
            select: false,
        },

        otpExpiresAt: {
            type: Date,
            select: false,
        },

        otpFailedAttempts: {
            type: Number,
            default: 0,
            select: false,
        },

        otpLockedUntil: {
            type: Date,
            select: false,
        },

        otpLastSentAt: {
            type: Date,
            select: false,
        },

        otpSessionVersion: {
            type: Number,
            default: 0,
            select: false,
        },

        addresses: [addressSchema],

        walletBalance: {
            type: Number,
            default: 0,
        },

        referralCode: {
            type: String,
            unique: true,
            sparse: true,
            trim: true,
            uppercase: true,
        },

        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        dateOfBirth: {
            type: Date,
            default: null,
        },

        profileImage: {
            type: String,
            default: null,
        },

        isActive: {
            type: Boolean,
            default: true,
        },

        /**
         * Set when an ADMIN deactivates (blocks) this account via
         * updateUserStatusData. Unlike a customer self-deletion (isActive=false
         * via deleteCustomerAccount), an admin block must NOT be reversible by
         * the customer re-signing-up on the same phone/email — the signup
         * reactivation path in otpAuthService checks this flag and refuses.
         * Cleared only when an admin re-activates the account.
         */
        blockedByAdmin: {
            type: Boolean,
            default: false,
        },

        blockedAt: {
            type: Date,
            default: null,
        },

        /** Customer-controlled preference: whether push notifications should be sent to this account. */
        notificationsEnabled: {
            type: Boolean,
            default: true,
        },

        lastLogin: Date,
    },
    {
        timestamps: true,
    }
);

userSchema.index({ role: 1, isActive: 1 });

userSchema.pre("validate", function() {
    if (this.phone) {
        this.phone = normalizePhoneNumber(this.phone);
    }
});

export default mongoose.model("User", userSchema);
