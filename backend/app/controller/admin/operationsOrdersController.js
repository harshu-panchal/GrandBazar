import handleResponse from "../../utils/helper.js";
import { listOperationsOrders, acknowledgeOrder } from "../../services/operationsOrdersService.js";

// The mock gives the operator a narrower filter set than the accountant:
// no settlement, business mode or coupon — none of which are their job.
const OPS_FILTER_KEYS = [
  "search", "city", "product", "sellerId", "status", "deliveryType",
  "complaint", "from", "to", "minAmount", "maxAmount",
];

export const getOperationsOrdersOverview = async (req, res) => {
  try {
    const { tab, page, limit } = req.query;
    const filters = Object.fromEntries(
      OPS_FILTER_KEYS.filter((k) => req.query[k] !== undefined && req.query[k] !== "").map((k) => [k, req.query[k]]),
    );
    const result = await listOperationsOrders({
      tab,
      cityScope: req.user?.cityScope || [],
      // Drives operator PII masking inside the service (maskOrdersForViewer).
      viewer: req.user,
      page: Number(page) || 1,
      limit: Math.min(Number(limit) || 25, 100),
      filters,
    });
    return handleResponse(res, 200, "Orders overview fetched successfully", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const acknowledgeOrderController = async (req, res) => {
  try {
    const { orderId } = req.params;
    const result = await acknowledgeOrder({ orderId, operatorId: req.user.id });
    return handleResponse(res, 200, "Order acknowledged", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};
