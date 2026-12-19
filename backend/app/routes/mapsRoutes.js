import express from "express";
import { geocodeAddressController } from "../controller/mapsController.js";
import { verifyToken } from "../middleware/authMiddleware.js";
import { mapsRateLimit } from "../middleware/mapsRateLimit.js";
import { createRateLimiter } from "../middleware/rateLimiter.js";
import { recordBrowserMapsUsage } from "../services/systemTelemetry.js";

const router = express.Router();

// Forward geocode: address string -> lat/lng (server-side key).
// Auth required to avoid public abuse of the server API key.
router.get("/geocode", verifyToken, mapsRateLimit, geocodeAddressController);

// Browser-side Google Maps usage counts (map loads, Places, JS Geocoder) for the admin System Health page.
// Public because guests load maps too; sent as text/plain via fetch keepalive so there is no CORS preflight.
const mapsUsageRateLimit = createRateLimiter({ namespace: "maps-usage", windowMs: 60_000, max: 10 });
router.post("/usage", mapsUsageRateLimit, express.text({ type: "*/*", limit: "2kb" }), (req, res) => {
  let counts = null;
  try {
    counts = JSON.parse(typeof req.body === "string" ? req.body : "");
  } catch {
    return res.status(400).json({ success: false, error: true, message: "Invalid usage report" });
  }
  recordBrowserMapsUsage(counts?.counts);
  return res.status(204).end();
});

export default router;
