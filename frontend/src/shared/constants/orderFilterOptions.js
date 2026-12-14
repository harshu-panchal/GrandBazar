// Option lists for the order tables' filter bar (Operations Console,
// Orders / GMV). Values are what the API expects, not display text.
export const DELIVERY_TYPE_OPTIONS = [
  { value: "platform_logistics", label: "Platform Delivery" },
  { value: "seller_delivery", label: "Seller Delivery" },
  { value: "customer_pickup", label: "Customer Pickup" },
];
export const BUSINESS_MODE_OPTIONS = [
  { value: "commission", label: "Commission" },
  { value: "subscription", label: "Subscription" },
];
export const COUPON_TYPE_OPTIONS = [
  { value: "delivery", label: "Delivery" },
  { value: "product", label: "Product" },
  { value: "none", label: "None" },
];
export const COMPLAINT_OPTIONS = [
  { value: "with", label: "With a complaint" },
  { value: "without", label: "No complaint" },
];
export const SETTLEMENT_OPTIONS = [
  { value: "settled", label: "Settled" },
  { value: "pending", label: "Pending" },
];

// Labels for the quick-tab row above Orders / GMV. The API decides which keys
// a role gets (margin tabs are Admin-only) and returns them in `tabs`.
export const QUICK_TAB_LABEL = {
  all: "All",
  today: "Today",
  last7: "Last 7 Days",
  last14: "Last 14 Days",
  last30: "Last 30 Days",
  highest_margin: "Highest Margin",
  loss_making: "Loss-Making",
  open_complaints: "Open Complaints",
  settlement_pending: "Settlement Pending",
  this_month: "This Month",
  last_month: "Last Month",
  this_quarter: "This Quarter",
  refunds: "Refunds / Credit Notes",
};
