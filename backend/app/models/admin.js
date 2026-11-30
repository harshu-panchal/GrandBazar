import mongoose from "mongoose";
import bcrypt from "bcrypt";

const adminSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
    },

    password: {
      type: String,
      required: true,
      select: false,
    },

    // Role is a free-form string so admins can define custom staff roles at
    // runtime. "admin" and "superadmin" remain reserved for root-level
    // accounts; anything else is a custom staff role whose capabilities are
    // governed by allowedPermissions (optionally inherited from customRoleId).
    role: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      default: "admin",
    },
    customRoleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AdminRole",
      default: null,
    },
    allowedPermissions: {
      type: [String],
      default: [],
    },
    // Permission keys this admin may only REQUEST (not execute directly) —
    // a key here routes the action to an ApprovalRequest instead of running
    // it, mirroring allowedPermissions' "on" set as the BRD's third,
    // "request" switch state. A key in both arrays is treated as "on"
    // (allowedPermissions wins); a key in neither is "off".
    requestOnlyPermissions: {
      type: [String],
      default: [],
    },
    // Per-operator ceilings, overriding AdminRole.moneyLimit when set.
    // null = inherit the role's limit (existing resolveMoneyLimit behavior).
    moneyLimitPerOrder: {
      type: Number,
      default: null,
      min: 0,
    },
    moneyLimitPerDay: {
      type: Number,
      default: null,
      min: 0,
    },
    // After this date the account can no longer authenticate, independent of
    // password validity — for temporary/contract operators. null = no expiry.
    accessExpiresAt: {
      type: Date,
      default: null,
    },
    // Order/seller queries are filtered to these cities when non-empty.
    // Empty = unscoped (matches today's behavior for every existing admin).
    cityScope: {
      type: [String],
      default: [],
    },
    // How long a PII reveal window (RevealWindow) stays open for this
    // operator once they request one. null = platform default
    // (REVEAL_WINDOW_DEFAULT_SECONDS, orderMaskingService.js).
    revealWindowSeconds: {
      type: Number,
      default: null,
      min: 1,
    },
    isVerified: {
      type: Boolean,
      default: true, // Internal admins might be verified by default or via admin code
    },

    lastLogin: Date,
  },
  { timestamps: true },
);

// Hash password before saving
adminSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare password
adminSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

export default mongoose.model("Admin", adminSchema);
