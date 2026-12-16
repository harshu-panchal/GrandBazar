// approvalCenter keys that make up the Pending Approvals total, with the permission each page needs
const PERMISSIONS = {
  sellerRegistrations: "sellers",
  shopApprovals: "sellers",
  subscriptionRequests: "sellers",
  deliveryPartners: "delivery",
};

/** Largest non-empty queue the user may open, or undefined */
export const pendingTarget = (approvalCenter, canAccess) =>
  (approvalCenter || [])
    .filter((i) => PERMISSIONS[i.key] && i.count > 0 && canAccess(PERMISSIONS[i.key]))
    .sort((a, b) => b.count - a.count)[0];
