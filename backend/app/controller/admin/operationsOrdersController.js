import handleResponse from "../../utils/helper.js";
import { listOperationsOrders, acknowledgeOrder } from "../../services/operationsOrdersService.js";

export const getOperationsOrdersOverview = async (req, res) => {
  try {
    const { tab, page, limit } = req.query;
    const result = await listOperationsOrders({
      tab,
      cityScope: req.user?.cityScope || [],
      page: Number(page) || 1,
      limit: Math.min(Number(limit) || 25, 100),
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
