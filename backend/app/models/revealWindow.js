import mongoose from "mongoose";

// One open "see the real address/phone" window for one operator on one
// order — BRD's time-boxed reveal (OPR-17/18), replacing the old permanent
// mask/unmask split in orderMaskingService.js. `expiresAt` is both the
// live-query cutoff (checked on every masked read) and a TTL index for
// storage cleanup; `revokedAt` lets a window end early (rider booked,
// explicit re-mask, session end) without waiting out the clock.
const revealWindowSchema = new mongoose.Schema(
  {
    operatorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true,
      index: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

revealWindowSchema.index({ operatorId: 1, orderId: 1, expiresAt: -1 });
// TTL cleanup, well after expiresAt so a live check never races the sweep.
revealWindowSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });

export default mongoose.model("RevealWindow", revealWindowSchema);
