import handleResponse from "../../utils/helper.js";
import {
  listOpenExceptions,
  resolveExceptionManually,
  acknowledgeException,
  escalateOrder,
} from "../../services/exceptionQueueService.js";

export const getOpenExceptions = async (req, res) => {
  try {
    const items = await listOpenExceptions();
    return handleResponse(res, 200, "Open exceptions fetched successfully", items);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const acknowledgeExceptionController = async (req, res) => {
  try {
    const { id } = req.params;
    const entry = await acknowledgeException({ id, operatorId: req.user.id });
    return handleResponse(res, 200, "Exception acknowledged", entry);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

// Manual close: the operator resolved this out-of-band (called the seller
// or customer on their own phone, for example) — not a system action, so a
// reason is required and gets written to the operator audit log.
export const resolveException = async (req, res) => {
  try {
    const { id } = req.params;
    const { note = "" } = req.body || {};
    if (!note.trim()) {
      return handleResponse(res, 400, "A reason is required to resolve an exception manually");
    }
    const entry = await resolveExceptionManually({ id, operatorId: req.user.id, note });
    return handleResponse(res, 200, "Exception resolved", entry);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const escalateOrderController = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { note } = req.body || {};
    await escalateOrder({ orderIdOrCode: orderId, operatorId: req.user.id, operatorName: req.user.name, note });
    return handleResponse(res, 201, "Order escalated");
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};
