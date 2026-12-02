import { WORKFLOW_STATUS, workflowFromLegacyStatus } from "../constants/orderWorkflow.js";

// OPR-79: "Reassign is blocked after the rider has picked up the order."
// HANDED_OVER_TO_LOGISTICS is the exact moment the seller hands the package
// to the rider (pickup); OUT_FOR_DELIVERY/DELIVERED are further along the
// same physical handoff. PICKUP_READY ("ready for pickup", not yet picked
// up) and CUSTOMER_PICKUP_READY (no rider involved) are intentionally not
// included — reassignment before an actual pickup is still fine.
const TERMINAL_REASSIGNMENT_STATUSES = new Set([
  WORKFLOW_STATUS.HANDED_OVER_TO_LOGISTICS,
  WORKFLOW_STATUS.OUT_FOR_DELIVERY,
  WORKFLOW_STATUS.DELIVERED,
  WORKFLOW_STATUS.CANCELLED,
]);

export function workflowStatusForReassignment(order) {
  return order?.workflowStatus
    || workflowFromLegacyStatus(order?.status || order?.orderStatus);
}

export function canReassignOrderBeforeDelivery(order) {
  return !TERMINAL_REASSIGNMENT_STATUSES.has(
    workflowStatusForReassignment(order),
  );
}

