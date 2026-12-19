import handleResponse from "../../utils/helper.js";
import logger from "../../services/logger.js";
import {
  getSystemOverview,
  getTrafficReport,
  getStorageReport,
  getDatabaseReport,
} from "../../services/admin/systemHealthService.js";

const handle = (label, build) => async (req, res) => {
  try {
    return handleResponse(res, 200, `${label} loaded`, await build(req));
  } catch (error) {
    logger.error(`System health: ${label} failed`, { message: error.message });
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const getSystemHealth = handle("System health", () => getSystemOverview());
export const getSystemTraffic = handle("Traffic report", (req) => getTrafficReport(String(req.query.range || "24h")));
export const getSystemStorage = handle("Storage report", (req) => getStorageReport({ refresh: req.query.refresh === "1" }));
export const getSystemDatabase = handle("Database report", () => getDatabaseReport());
