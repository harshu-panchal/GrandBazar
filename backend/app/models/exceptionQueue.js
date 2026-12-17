import mongoose from "mongoose";

// Operator-facing visibility for the few points where the otherwise-
// automated order pipeline (seller self-accept, delivery broadcast, OTP
// handoff — see orderWorkflowService.js) can genuinely stall waiting on
// someone outside the system. One open entry per (orderId, reason); closed
// automatically once the underlying condition clears (exceptionQueueJob.js)
// or manually by an operator who resolved it out-of-band (a phone call,
// not a system action). This is the BRD's "manual fallback" surface,
// scoped to exceptions only — the automated flow stays primary.
//
// Deliberately NOT tracking "rider broadcast stalled" here: the existing
// Unassigned Orders panel (deliveryController.getUnassignedOrders) already
// gives operators live visibility into exactly that state, and the
// delivery-search timeout job already self-heals it (retry → seller
// delivery → customer pickup → cancel) before an operator could act, so a
// duplicate queue entry would just be noise.
const exceptionQueueSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      index: true,
    },
    // Human order code, denormalized so the list/admin UI never needs a
    // populate just to show "#ORD-..." — same convenience as OperatorAuditLog.
    // This is the LONG orderId (what order-detail navigation needs —
    // orderMatchQueryFlexible doesn't resolve by shortOrderId); use
    // shortOrderId below for the human-readable display label.
    orderCode: {
      type: String,
      default: "",
    },
    // The same short code the order-detail page's own header shows — kept
    // separate from orderCode so the UI never has to derive one from the
    // other (slicing orderCode's last 8 characters produces a DIFFERENT,
    // wrong-looking code than the real shortOrderId).
    shortOrderId: {
      type: String,
      default: "",
    },
    reason: {
      type: String,
      enum: ["seller_timeout", "otp_handoff_failed", "operator_escalation", "delivery_delayed"],
      required: true,
      index: true,
    },
    // Only set for reason: "operator_escalation" — the mock's "Escalate"
    // action. Denormalized (name, not just the ref) for the same reason
    // orderCode/shortOrderId are: no populate just to render the list.
    raisedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    raisedByName: {
      type: String,
      default: "",
    },
    note: {
      type: String,
      trim: true,
      default: "",
    },
    enteredExceptionAt: {
      type: Date,
      default: Date.now,
    },
    // Lets one operator claim an exception so a team doesn't duplicate
    // effort on the same stuck order — BRD's "acknowledge" concept (OPR-01/
    // 84), scoped to exceptions rather than every order: the automated
    // pipeline (Phases 3+) already handles routine orders with no operator
    // involved at all, so there's nothing meaningful to "acknowledge" on
    // those. Purely informational — acknowledging doesn't gate who may
    // resolve it.
    acknowledgedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    acknowledgedAt: {
      type: Date,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    // null = resolved automatically once the underlying condition cleared
    // (exceptionQueueJob.js); set = an operator closed it manually.
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    resolutionNote: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true },
);

// One open entry per order+reason — enterException upserts against this.
exceptionQueueSchema.index(
  { orderId: 1, reason: 1 },
  { unique: true, partialFilterExpression: { resolvedAt: null } },
);
exceptionQueueSchema.index({ resolvedAt: 1, enteredExceptionAt: 1 });

export default mongoose.model("ExceptionQueue", exceptionQueueSchema);
