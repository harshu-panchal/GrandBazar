import React, { useState, useEffect } from "react";
import { customerApi } from "../../services/customerApi";
import DeliverySlotPicker from "../checkout/DeliverySlotPicker";
import AddOrderItemsModal from "./AddOrderItemsModal";
import ComplaintWindowModal from "./ComplaintWindowModal";
import { canCustomerAddItems, getLegacyStatusFromOrder } from "@/shared/utils/orderStatus";
import { toast } from "sonner";
import { openRazorpayCheckout } from "@shared/hooks/useRazorpayCheckout";
import { qtyLabel } from "@shared/utils/variantLabel";

// Complaints share the exact same post-delivery window as returns/refunds
// (see backend/app/utils/returnWindow.js) — same admin setting, same
// countdown semantics as the return-request flow on OrderDetailPage.
export default function OrderLifecycleActions({ order, onRefresh, onComplaintSubmitted, returnWindowMinutes = 1440 }) {
  const [showReschedule, setShowReschedule] = useState(false);
  const [schedulePayload, setSchedulePayload] = useState(null);
  const [paying, setPaying] = useState(false);
  const [resolvingAdjustment, setResolvingAdjustment] = useState("");
  const [reviewingReplacement, setReviewingReplacement] = useState("");
  const [disputeCountdown, setDisputeCountdown] = useState(null);
  const [showAddItems, setShowAddItems] = useState(false);
  const [disputeSubmitted, setDisputeSubmitted] = useState(false);
  const [showComplaint, setShowComplaint] = useState(false);

  const isDelivered = getLegacyStatusFromOrder(order) === "delivered";

  useEffect(() => {
    if (!order || !isDelivered) {
      setDisputeCountdown(null);
      return undefined;
    }
    const windowStart = new Date(order.deliveredAt || order.createdAt).getTime();
    const windowMs = returnWindowMinutes * 60 * 1000;
    const tick = () => {
      const remaining = Math.max(0, windowStart + windowMs - Date.now());
      if (remaining <= 0) {
        setDisputeCountdown(0);
        return;
      }
      const totalSeconds = Math.floor(remaining / 1000);
      const hours = Math.floor(totalSeconds / 3600);
      const mins = Math.floor((totalSeconds % 3600) / 60);
      const secs = totalSeconds % 60;
      
      const formattedHours = hours.toString().padStart(2, "0");
      const formattedMins = mins.toString().padStart(2, "0");
      const formattedSecs = secs.toString().padStart(2, "0");
      
      setDisputeCountdown(`${formattedHours}:${formattedMins}:${formattedSecs}`);
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [order, isDelivered, returnWindowMinutes]);

  if (!order) return null;

  const legacyStatus = getLegacyStatusFromOrder(order);
  const canReschedule = ["pending", "confirmed", "reschedule_requested", "preorder_confirmed"].includes(
    legacyStatus,
  );
  const hasDispute = Boolean(
    disputeSubmitted ||
    order.disputeRef ||
    order.complaintRef ||
    order.dispute ||
    order.status === "disputed" ||
    order.orderStatus === "disputed" ||
    order.workflowStatus === "DISPUTED" ||
    legacyStatus === "disputed"
  );

  // The server is always the source of truth and will reject a late
  // request regardless — this just keeps the button from inviting a
  // complaint the backend is going to refuse anyway.
  const canDispute = isDelivered && disputeCountdown !== 0 && !hasDispute;
  const canAddItems = canCustomerAddItems(order);
  const pendingReplacementRequests = Array.isArray(order.replacementRequests)
    ? order.replacementRequests.filter((request) => request?.customerDecision === "pending")
    : [];

  const submitReschedule = async () => {
    try {
      const fn =
        order.status === "confirmed" || order.workflowStatus === "SCHEDULED_HOLD"
          ? customerApi.requestReschedule
          : customerApi.rescheduleOrder;
      await fn(order.orderId, {
        deliveryDate: schedulePayload?.deliveryDate,
        windowLabel: schedulePayload?.windowLabel,
        reason: "Customer requested reschedule",
      });
      toast.success("Reschedule submitted");
      setShowReschedule(false);
      onRefresh?.();
    } catch (e) {
      toast.error(e.response?.data?.message || "Reschedule failed");
    }
  };

  const payDifference = async () => {
    try {
      setPaying(true);
      const response = await customerApi.payOrderDifference(order.orderId, {});
      const checkout = response?.data?.result;
      if (!checkout?.razorpayOrderId) {
        throw new Error("Unable to start Razorpay checkout");
      }
      await openRazorpayCheckout({
        razorpayOrderId: checkout.razorpayOrderId,
        amount: checkout.amount,
        currency: checkout.currency,
        keyId: checkout.keyId,
        description: `Price adjustment for order #${order.orderId}`,
        onSuccess: async ({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) => {
          try {
            await customerApi.verifyOrderDifferencePayment(order.orderId, {
              razorpayOrderId,
              razorpayPaymentId,
              razorpaySignature,
            });
            toast.success("Extra payment received");
            onRefresh?.();
          } catch (error) {
            toast.error(error?.response?.data?.message || "Payment verification failed");
          } finally {
            setPaying(false);
          }
        },
        onFailure: (error) => {
          toast.error(error?.description || "Payment failed");
          setPaying(false);
        },
        onDismiss: () => {
          toast.info("Payment cancelled");
          setPaying(false);
        },
      });
    } catch (e) {
      toast.error(e.response?.data?.message || "Payment failed");
      setPaying(false);
    }
  };

  const approveAdjustment = async () => {
    try {
      setResolvingAdjustment("approve");
      await customerApi.approveOrderAdjustment(order.orderId);
      toast.success("Adjustment approved");
      onRefresh?.();
    } catch (e) {
      toast.error(e.response?.data?.message || "Could not approve adjustment");
    } finally {
      setResolvingAdjustment("");
    }
  };

  const rejectAdjustment = async () => {
    try {
      setResolvingAdjustment("reject");
      await customerApi.rejectOrderAdjustment(order.orderId, {});
      toast.success("Adjustment declined — order continues at the original price");
      onRefresh?.();
    } catch (e) {
      toast.error(e.response?.data?.message || "Could not decline adjustment");
    } finally {
      setResolvingAdjustment("");
    }
  };

  // The legacy free-text "raise dispute" flow was replaced by the Complaint
  // Window (ComplaintWindowModal) in the settlement/complaint workstream.

  const reviewReplacement = async (requestId, decision, selectedAlternativeIndex = 0) => {
    try {
      setReviewingReplacement(`${requestId}:${decision}`);
      await customerApi.reviewReplacementRequest(order.orderId, requestId, {
        decision,
        selectedAlternativeIndex,
      });
      toast.success(
        decision === "approved"
          ? "Replacement approved. Order price/status updated."
          : "Replacement rejected. Seller has been notified.",
      );
      onRefresh?.();
    } catch (e) {
      toast.error(e.response?.data?.message || "Could not update replacement request");
    } finally {
      setReviewingReplacement("");
    }
  };

  // A seller price adjustment (any direction, any payment mode) now pauses
  // the order until the customer explicitly approves it — nothing is applied
  // to the order until then, so there's always something to review here
  // rather than a silent after-the-fact notice.
  const priceAdjustment = order.priceAdjustment;
  const showPriceAdjustmentNotice =
    priceAdjustment?.status === "applied" && priceAdjustment?.direction && priceAdjustment.direction !== "none";
  const isAdjustmentPending = priceAdjustment?.status === "pending";
  const adjustmentNeedsPayment = isAdjustmentPending && priceAdjustment?.requiresPayment;
  const adjustmentNeedsApproval = isAdjustmentPending && !priceAdjustment?.requiresPayment;

  const hasVisibleActions = Boolean(
    showPriceAdjustmentNotice ||
    order.itemAdditionRequest?.status === "requested" ||
    order.itemAdditionRequest?.status === "rejected" ||
    adjustmentNeedsPayment ||
    adjustmentNeedsApproval ||
    canAddItems ||
    canReschedule ||
    canDispute ||
    pendingReplacementRequests.length > 0
  );

  if (!hasVisibleActions) {
    return null;
  }

  return (
    <div className="space-y-3 rounded-2xl border border-slate-100 bg-white p-4">
      <h3 className="text-sm font-bold text-slate-800">Order actions</h3>

      {showPriceAdjustmentNotice && (
        <div
          className={`rounded-xl border p-3 text-sm ${
            priceAdjustment.direction === "decrease"
              ? "border-brand-200 bg-brand-50 text-brand-800"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          <p className="font-bold">
            {priceAdjustment.direction === "decrease"
              ? `The seller reduced your order total by ₹${priceAdjustment.deltaAmount || 0}`
              : `The seller increased your order total by ₹${priceAdjustment.deltaAmount || 0}`}
          </p>
          {priceAdjustment.reason && (
            <p className="mt-0.5 text-xs opacity-80">Reason: {priceAdjustment.reason}</p>
          )}
          {priceAdjustment.direction === "decrease" && (
            <p className="mt-0.5 text-xs opacity-80">The difference has been credited to your wallet.</p>
          )}
        </div>
      )}

      {order.itemAdditionRequest?.status === "requested" && (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
              Item Addition Pending Store Approval
            </span>
            <span className="text-xs font-bold text-amber-900">
              +₹{Number(order.itemAdditionRequest.deltaAmount || 0).toFixed(2)}
            </span>
          </div>
          <p className="text-xs text-slate-700">
            You requested to add {order.itemAdditionRequest.requestedItems?.length || 1} item(s) to this order. The store is reviewing your request.
          </p>
          <div className="space-y-1 bg-white/80 p-2 rounded-lg border border-amber-200/60 text-xs">
            {order.itemAdditionRequest.requestedItems?.map((item, idx) => (
              <div key={idx} className="flex justify-between text-slate-800 font-medium">
                <span className="truncate">{item.name} {item.variantLabel ? `(${item.variantLabel})` : ""}</span>
                <span className="font-bold shrink-0">Qty {item.quantity} × ₹{item.price}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {order.itemAdditionRequest?.status === "rejected" && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-800">
          <p className="font-bold">Item Addition Request Declined</p>
          <p className="mt-0.5 text-slate-600">The store was unable to accommodate the added items. Any wallet deduction has been refunded.</p>
        </div>
      )}

      {(adjustmentNeedsPayment || adjustmentNeedsApproval) && (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700">
            {priceAdjustment.direction === "decrease" ? "Seller reduced your order total" : "Seller increased your order total"}
          </h4>
          <p className="text-xs text-slate-700">
            {priceAdjustment.direction === "decrease"
              ? `The seller reduced your order total by ₹${priceAdjustment.deltaAmount || 0}. Approve to receive the refund, or decline to keep the order as it was.`
              : `The seller increased your order total by ₹${priceAdjustment.deltaAmount || 0}. Your order won't continue until you respond.`}
          </p>
          {priceAdjustment.reason && (
            <p className="text-xs text-slate-500">Reason: {priceAdjustment.reason}</p>
          )}
          {Array.isArray(priceAdjustment.proposedPartialCancelIndexes) && priceAdjustment.proposedPartialCancelIndexes.length > 0 && (
            <div className="mt-2 space-y-1 rounded-lg bg-rose-50 p-2.5 border border-rose-200 text-xs">
              <p className="font-bold text-rose-800 uppercase tracking-wide text-[10px]">Removed Items (Unavailable):</p>
              {priceAdjustment.proposedPartialCancelIndexes.map((idx) => {
                const item = order.items?.[idx];
                if (!item) return null;
                return (
                  <div key={idx} className="flex justify-between text-rose-900">
                    <span className="font-medium">{item.name}</span>
                    <span className="font-bold">Qty: {qtyLabel(item)}</span>
                  </div>
                );
              })}
            </div>
          )}
          {Array.isArray(priceAdjustment.proposedItems) && priceAdjustment.proposedItems.length > 0 && (
            <div className="mt-2 space-y-1.5 rounded-lg bg-white p-2.5 border border-amber-200 text-xs">
              <p className="font-bold text-slate-700 uppercase tracking-wide text-[10px]">Updated Order Items:</p>
              {priceAdjustment.proposedItems.map((pi, idx) => {
                const orig = order.items?.find((item) => String(item.product?._id || item.product) === String(pi.product?._id || pi.product)) || order.items?.[idx];
                const qtyChanged = orig && orig.quantity !== pi.quantity;
                return (
                  <div key={idx} className="flex items-center justify-between py-0.5 border-b border-slate-100 last:border-0">
                    <div>
                      <p className="font-semibold text-slate-800">{pi.name}</p>
                      {qtyChanged && (
                        <p className="text-[10px] text-amber-700">Quantity: {orig.quantity} → {pi.quantity}</p>
                      )}
                    </div>
                    <span className="font-bold text-slate-700">Qty: {qtyLabel(pi)} · ₹{(pi.price * pi.quantity).toFixed(0)}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex gap-2 pt-1">
            {adjustmentNeedsPayment ? (
              <button
                type="button"
                disabled={paying}
                onClick={payDifference}
                className="flex-1 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
              >
                Pay difference ₹{priceAdjustment.deltaAmount || 0}
              </button>
            ) : (
              <button
                type="button"
                disabled={resolvingAdjustment === "approve"}
                onClick={approveAdjustment}
                className="flex-1 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
              >
                Approve
              </button>
            )}
            <button
              type="button"
              disabled={resolvingAdjustment === "reject"}
              onClick={rejectAdjustment}
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-60"
            >
              Decline
            </button>
          </div>
        </div>
      )}

      {canAddItems && (
        <button
          type="button"
          onClick={() => setShowAddItems(true)}
          className="w-full rounded-xl border border-primary/30 bg-primary/5 px-4 py-2 text-sm font-semibold text-primary"
        >
          Add items to this order
        </button>
      )}
      {showAddItems && (
        <AddOrderItemsModal
          order={order}
          onClose={() => setShowAddItems(false)}
          onAdded={() => onRefresh?.()}
        />
      )}

      {canReschedule && (
        <>
          <button
            type="button"
            onClick={() => setShowReschedule((v) => !v)}
            className="w-full rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold"
          >
            Reschedule delivery
          </button>
          {showReschedule && (
            <div className="space-y-2">
              <DeliverySlotPicker
                sellerId={order.seller?._id || order.seller}
                fulfillmentType={order.fulfillmentType === "preorder" ? "preorder" : "scheduled"}
                onChange={setSchedulePayload}
              />
              <button
                type="button"
                onClick={submitReschedule}
                className="w-full rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white"
              >
                Confirm reschedule
              </button>
            </div>
          )}
        </>
      )}

      {canDispute && (
        <div className="space-y-2">
          {disputeCountdown && disputeCountdown !== 0 && (
            <p className="text-xs font-semibold text-red-600">
              Complaint window ends in {disputeCountdown}
            </p>
          )}
          <button
            type="button"
            onClick={() => setShowComplaint(true)}
            className="w-full rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700"
          >
            Report a problem
          </button>
        </div>
      )}
      {showComplaint && (
        <ComplaintWindowModal
          order={order}
          onClose={() => setShowComplaint(false)}
          onSubmitted={(type) => {
            setDisputeSubmitted(true);
            toast.success(type === "feedback" ? "Feedback sent" : "Complaint raised");
            onRefresh?.();
            onComplaintSubmitted?.(type);
          }}
        />
      )}
      {isDelivered && disputeCountdown === 0 && !hasDispute && (
        <p className="text-xs font-semibold text-slate-400">
          The complaint window for this order has closed.
        </p>
      )}

      {pendingReplacementRequests.length > 0 && (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700">
            Replacement approval required
          </h4>
          {pendingReplacementRequests.map((request) => (
            <div key={request.requestId} className="rounded-lg border border-amber-200 bg-white p-3">
              <p className="text-xs font-semibold text-slate-700">
                Seller requested replacement for <span className="font-bold text-slate-900">{request.originalItem?.name || order?.items?.[request.itemIndex]?.name || `item #${Number(request.itemIndex) + 1}`}</span>
              </p>
              <p className="mt-0.5 text-xs text-slate-500">{request.reason || "No reason provided"}</p>
              <div className="mt-2 space-y-2">
                {(request.alternatives || []).map((alt, idx) => (
                  <div key={`${request.requestId}-${idx}`} className="rounded-md border border-slate-200 p-2">
                    <p className="text-xs font-semibold text-slate-700">
                      {alt.name || "Alternative product"} - ₹{Number(alt.price || 0).toFixed(2)}
                    </p>
                    <button
                      type="button"
                      disabled={reviewingReplacement === `${request.requestId}:approved`}
                      onClick={() => reviewReplacement(request.requestId, "approved", idx)}
                      className="mt-2 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      Approve this option
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                disabled={reviewingReplacement === `${request.requestId}:rejected`}
                onClick={() => reviewReplacement(request.requestId, "rejected")}
                className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 disabled:opacity-60"
              >
                Reject replacement
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
