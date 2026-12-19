import { byIp, byUserOrIp, createRateLimiter } from "./rateLimiter.js";
import { getInFlightRequestCount } from "./metricsMiddleware.js";
import { incrementCounter } from "../services/metrics.js";

const GLOBAL_RATE_LIMIT_WINDOW_MS = () =>
  parseInt(process.env.GLOBAL_RATE_LIMIT_WINDOW_MS || "60000", 10);
const GLOBAL_RATE_LIMIT_MAX = () =>
  parseInt(process.env.GLOBAL_RATE_LIMIT_MAX || "240", 10);

const AUTH_RATE_LIMIT_WINDOW_MS = () =>
  parseInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS || "60000", 10);
const AUTH_RATE_LIMIT_MAX = () =>
  parseInt(process.env.AUTH_RATE_LIMIT_MAX || "80", 10);

const OTP_RATE_LIMIT_WINDOW_MS = () =>
  parseInt(process.env.OTP_RATE_LIMIT_WINDOW_MS || "60000", 10);
const OTP_RATE_LIMIT_MAX = () =>
  parseInt(process.env.OTP_RATE_LIMIT_MAX || "30", 10);

const PAYMENT_RATE_LIMIT_WINDOW_MS = () =>
  parseInt(process.env.PAYMENT_RATE_LIMIT_WINDOW_MS || "60000", 10);
const PAYMENT_RATE_LIMIT_MAX = () =>
  parseInt(process.env.PAYMENT_RATE_LIMIT_MAX || "25", 10);

const ADMIN_BOOTSTRAP_RATE_LIMIT_WINDOW_MS = () =>
  parseInt(process.env.ADMIN_BOOTSTRAP_RATE_LIMIT_WINDOW_MS || "900000", 10);
const ADMIN_BOOTSTRAP_RATE_LIMIT_MAX = () =>
  parseInt(process.env.ADMIN_BOOTSTRAP_RATE_LIMIT_MAX || "10", 10);

export const globalApiRateLimiter = createRateLimiter({
  namespace: "global",
  windowMs: GLOBAL_RATE_LIMIT_WINDOW_MS(),
  max: GLOBAL_RATE_LIMIT_MAX(),
  keyGenerator: byIp,
  message: "Too many requests from this IP. Please retry shortly.",
});

export const authRouteRateLimiter = createRateLimiter({
  namespace: "auth",
  windowMs: AUTH_RATE_LIMIT_WINDOW_MS(),
  max: AUTH_RATE_LIMIT_MAX(),
  keyGenerator: byIp,
  message: "Too many authentication requests. Please wait and retry.",
});

export const otpRouteRateLimiter = createRateLimiter({
  namespace: "otp",
  windowMs: OTP_RATE_LIMIT_WINDOW_MS(),
  max: OTP_RATE_LIMIT_MAX(),
  keyGenerator: byIp,
  message: "Too many OTP requests. Please wait before retrying.",
});

export const paymentRouteRateLimiter = createRateLimiter({
  namespace: "payment",
  windowMs: PAYMENT_RATE_LIMIT_WINDOW_MS(),
  max: PAYMENT_RATE_LIMIT_MAX(),
  keyGenerator: byUserOrIp,
  message: "Too many payment requests. Please wait before retrying.",
});

export const adminBootstrapRateLimiter = createRateLimiter({
  namespace: "admin_bootstrap",
  windowMs: ADMIN_BOOTSTRAP_RATE_LIMIT_WINDOW_MS(),
  max: ADMIN_BOOTSTRAP_RATE_LIMIT_MAX(),
  keyGenerator: byIp,
  message: "Too many admin bootstrap attempts. Please wait before retrying.",
});

// Load shedding: a flood past the DB pool's capacity otherwise queues without bound (in-flight
// requests climbed to 25k in load testing, the event loop never drained, and the API only
// recovered on restart). Reject new work with 503 + Retry-After once concurrency exceeds the cap
// so the server stays responsive and clients back off, instead of collapsing.
const LOAD_SHED_MAX_IN_FLIGHT = () =>
  parseInt(process.env.LOAD_SHED_MAX_IN_FLIGHT || "1000", 10);

export function createLoadShedder({
  getCount = getInFlightRequestCount,
  maxInFlight = LOAD_SHED_MAX_IN_FLIGHT,
} = {}) {
  const maxFn = typeof maxInFlight === "function" ? maxInFlight : () => maxInFlight;
  return (req, res, next) => {
    // Never shed health/metrics (monitoring must work during overload) or CORS preflight.
    if (req.method === "OPTIONS" || req.path.startsWith("/health") || req.path.startsWith("/metrics")) {
      return next();
    }
    const max = maxFn();
    if (max > 0 && getCount() >= max) {
      incrementCounter("http_requests_shed_total");
      res.setHeader("Retry-After", "2");
      return res.status(503).json({
        success: false,
        error: true,
        message: "Server is busy. Please retry shortly.",
        result: { code: "SERVER_BUSY" },
      });
    }
    return next();
  };
}

export const loadShedder = createLoadShedder();

export function createContentLengthGuard(maxBytes, message = "Payload too large") {
  const safeMax = Math.max(1024, Number(maxBytes || 1024 * 1024));
  return (req, res, next) => {
    const raw = Number(req.headers["content-length"] || 0);
    if (Number.isFinite(raw) && raw > safeMax) {
      return res.status(413).json({
        success: false,
        error: true,
        message,
        result: {
          code: "PAYLOAD_TOO_LARGE",
          maxBytes: safeMax,
        },
      });
    }
    return next();
  };
}
