import { roundCurrency } from "../../utils/money.js";

export function sumSplitDeliveryFees(legs) {
  return roundCurrency(
    (legs || []).reduce((sum, leg) => sum + Number(leg.additionalDeliveryFee || 0), 0),
  );
}

// The breakdown fields a split delivery fee moves. It belongs to whoever delivers:
// the store for self-delivery and pickup, else the platform.
export function deliveryFeeFields(fulfillmentMethod, breakdown, fee) {
  const add = (key) => roundCurrency(Number(breakdown[key] || 0) + fee);
  const fields = { grandTotal: add("grandTotal"), deliveryFeeCharged: add("deliveryFeeCharged") };
  if (["seller_delivery", "customer_pickup"].includes(fulfillmentMethod)) {
    fields.sellerPayoutTotal = add("sellerPayoutTotal");
  } else {
    fields.platformLogisticsMargin = add("platformLogisticsMargin");
    fields.platformTotalEarning = add("platformTotalEarning");
  }
  return fields;
}

// Pricing rebuilds a breakdown from items alone, so the order's split fee must be put back.
export function keepSplitDeliveryFee(order, breakdown) {
  const fee = sumSplitDeliveryFees(order.splitDeliveries);
  if (!fee || !breakdown) return breakdown;
  return { ...breakdown, ...deliveryFeeFields(order.fulfillmentMethod, breakdown, fee) };
}
