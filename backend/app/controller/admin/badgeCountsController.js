import Delivery from "../../models/delivery.js";
import Order from "../../models/order.js";
import handleResponse from "../../utils/helper.js";
import { countPendingSellerApplications } from "../../services/admin/sellerApplicationService.js";
import { countOpenComplaints } from "../../services/complaintService.js";

// Same rule as the admin panel's hasPermission: a key, or its parent module ("orders.x" -> "orders").
const can = (user, key) => {
  if (user?.role === "admin" || user?.role === "superadmin") return true;
  const allowed = user?.allowedPermissions || [];
  return allowed.includes(key) || (key.includes(".") && allowed.includes(key.split(".")[0]));
};

// One request for every sidebar badge (replaces five separate list requests). A count is null when the caller lacks that permission.
export const getBadgeCounts = async (req, res) => {
  try {
    const { complaintsAfter } = req.query;
    const user = req.user;
    const [delivery, sellers, returns, complaints] = await Promise.all([
      can(user, "delivery") ? Delivery.countDocuments({ isVerified: false }) : null,
      can(user, "sellers") ? countPendingSellerApplications() : null,
      can(user, "orders") ? Order.countDocuments({ returnStatus: { $in: ["return_requested", "returned"] } }) : null,
      can(user, "orders") ? countOpenComplaints({ createdAfter: complaintsAfter }) : null,
    ]);
    return handleResponse(res, 200, "Badge counts", {
      pendingDelivery: delivery,
      pendingSellerAdmin: sellers ? sellers.sellerAdmin : null,
      pendingSellerShop: sellers ? sellers.store : null,
      pendingReturns: returns,
      openComplaints: complaints,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
