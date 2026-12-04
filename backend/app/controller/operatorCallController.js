import handleResponse from "../utils/helper.js";
import {
  initiateOperatorCall,
  logOperatorCall,
  listCallsForOrder,
  listCallsForAdmin,
} from "../services/operatorCallService.js";
import { addOrderNote } from "../services/orderNoteService.js";
import { correctOrderTime } from "../services/orderTimeCorrectionService.js";

export const initiateCallController = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { party } = req.body || {};
    const result = await initiateOperatorCall({
      operatorId: req.user.id,
      operatorRole: req.user.role,
      orderIdOrCode: orderId,
      party,
    });
    return handleResponse(res, 200, "Call ready", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const logCallController = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { party, outcome, callType, productAvailability, deliveryMode, orderConfirmed, addressVerified, durationSeconds, note } =
      req.body || {};
    const result = await logOperatorCall({
      operatorId: req.user.id,
      operatorRole: req.user.role,
      orderIdOrCode: orderId,
      party,
      outcome,
      callType,
      productAvailability,
      deliveryMode,
      orderConfirmed,
      addressVerified,
      durationSeconds,
      note,
    });
    return handleResponse(res, 201, "Call logged", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const getOrderCallsController = async (req, res) => {
  try {
    const { orderId } = req.params;
    const result = await listCallsForOrder(orderId);
    return handleResponse(res, 200, "Call log fetched", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const addOrderNoteController = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { note } = req.body || {};
    const log = await addOrderNote({ orderIdOrCode: orderId, operatorId: req.user.id, operatorRole: req.user.role, note });
    return handleResponse(res, 201, "Note added", log);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const correctOrderTimeController = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { field, time, reason } = req.body || {};
    const result = await correctOrderTime({ orderIdOrCode: orderId, operatorId: req.user.id, operatorRole: req.user.role, field, time, reason });
    return handleResponse(res, 200, "Time corrected", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const getAdminCallLogsController = async (req, res) => {
  try {
    const { operatorId, orderId, dateFrom, dateTo, page, limit } = req.query;
    const result = await listCallsForAdmin({ operatorId, orderId, dateFrom, dateTo, page, limit });
    return handleResponse(res, 200, "Call logs fetched", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};
