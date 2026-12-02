import mongoose from "mongoose";

// Operator daily-workflow call log (BRD §4.3/§4.9, OPR-12/13/41-45) — distinct
// from models/callLog.js, which is the Admin-to-customer complaint call log
// (BRD CMP-11, requires a `complaint` ref). This one is order-scoped and
// covers both the seller-availability call and the customer-confirmation
// call every operator tier makes on every order.
const operatorCallLogSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    operator: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", required: true, index: true },
    operatorRole: { type: String, default: "" },
    party: { type: String, enum: ["seller", "customer"], required: true },
    // "completion" = the post-delivery call to the customer required before
    // an order can be marked Delivered/Completed (OPR-51/64); "confirmation"
    // = the pre-delivery call confirming the order/address (OPR-45).
    callType: { type: String, enum: ["confirmation", "completion"], default: "confirmation" },
    // Seller-call fields (OPR-44: product availability + delivery mode).
    productAvailability: { type: String, enum: ["available", "partly", "unavailable", null], default: null },
    deliveryMode: { type: String, enum: ["seller_delivery", "zinto_rider", null], default: null },
    // Customer-call fields (OPR-45: order confirmed + address verified).
    orderConfirmed: { type: Boolean, default: null },
    addressVerified: { type: Boolean, default: null },
    // Common to both (OPR-13: every call logged with outcome/duration).
    outcome: { type: String, enum: ["connected", "no_answer"], required: true },
    durationSeconds: { type: Number, default: 0, min: 0 },
    note: { type: String, default: "" },
  },
  { timestamps: true },
);

operatorCallLogSchema.index({ order: 1, createdAt: -1 });
operatorCallLogSchema.index({ operator: 1, createdAt: -1 });

export default mongoose.model("OperatorCallLog", operatorCallLogSchema);
