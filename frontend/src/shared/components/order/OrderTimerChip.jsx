import { Clock } from "lucide-react";
import { DeliveryCountdownChip } from "@/modules/customer/components/order/DeliveryCountdown";

const DONE = ["delivered", "cancelled", "returned", "disputed"];

// Live delivery countdown for seller/admin order lists and detail pages.
// `order` needs status, workflowStatus, fulfillmentMethod and deliveryTimer.
const OrderTimerChip = ({ order, className = "" }) => {
  if (!order?.deliveryTimer?.limitHours) return null;
  if (DONE.includes(String(order.status || "").toLowerCase())) return null;
  const ws = String(order.workflowStatus || "").toUpperCase();
  if (["DELIVERED", "CANCELLED", "DISPUTED"].includes(ws)) return null;
  if (order.fulfillmentMethod === "customer_pickup" && ws === "CUSTOMER_PICKUP_READY") return null;
  return (
    <div className={`inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 ${className}`}>
      <Clock size={10} className="text-amber-600" />
      <DeliveryCountdownChip timer={order.deliveryTimer} />
    </div>
  );
};

export default OrderTimerChip;
