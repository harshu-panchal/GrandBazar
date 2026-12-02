import handleResponse from "../../utils/helper.js";
import { getAdminDashboardStats } from "../../services/admin/dashboardService.js";
import { getAdminDashboardOverview } from "../../services/admin/dashboardOverviewService.js";
import { buildKey, getOrSet, getTTL } from "../../services/cacheService.js";

export const getAdminStats = async (req, res) => {
  try {
    // Was recomputing ~5 aggregations (some unbounded, full-collection
    // scans) from scratch on every admin dashboard load — a 5-minute cache
    // is a normal, well-established tradeoff for overview-style dashboard
    // numbers (same TTL preset "orders"/"product" list caching already
    // uses elsewhere in this codebase).
    const stats = await getOrSet(
      buildKey("admin", "dashboardStats"),
      () => getAdminDashboardStats(),
      getTTL("dashboard"),
    );
    return handleResponse(res, 200, "Admin stats fetched successfully", stats);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const getAdminDashboard = async (req, res) => {
  try {
    const overview = await getAdminDashboardOverview({
      city: req.query.city || "",
      period: req.query.period || "daily",
    });
    // BRD Guiding Principle #2 — commission/P&L are Admin-only. Every
    // operator tier (and any other custom staff role) also carries the
    // baseline "dashboard" permission for the KPI strip, so this can't be
    // gated at the route level — strip it here for anyone but the real
    // Admin/superadmin or the Accountant role.
    const role = req.user?.role;
    const canSeeFinancials = role === "admin" || role === "superadmin" || role === "accountant";
    if (!canSeeFinancials) {
      delete overview.financialSummary;
    }
    return handleResponse(res, 200, "Dashboard fetched successfully", overview);
  } catch (error) {
    console.error("getAdminDashboard error:", error);
    return handleResponse(res, 500, error.message);
  }
};
