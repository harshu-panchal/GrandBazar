/**
 * System telemetry collector, used by the admin System Health page.
 *
 * Runs in every process role (api, worker, scheduler):
 *  - counts API requests (api role) and outbound third-party calls (all roles) in memory,
 *    flushing hourly rollups to Mongo (SystemTrafficBucket) every 60s;
 *  - adds visitors to Redis HyperLogLogs for unique-visitor counts per day;
 *  - publishes a process heartbeat to Redis every 15s so the API can show all processes;
 *  - keeps the last 60 minutes of request stats, recent 5xx errors and slow requests in memory.
 *
 * shortcut: live minute stats, recent errors and slow requests are per API process and reset on
 * restart; fine for the single-VPS deploy, move them to Redis if the API is ever scaled out.
 */
import os from "os";
import crypto from "crypto";
import axios from "axios";
import mongoose from "mongoose";
import { monitorEventLoopDelay } from "perf_hooks";
import SystemTrafficBucket from "../models/systemTrafficBucket.js";
import { getRedisClient } from "../config/redis.js";
import { getClientIp } from "../middleware/rateLimiter.js";
import { getProcessRole } from "../core/processRole.js";
import logger from "./logger.js";

const FLUSH_MS = 60_000;
const HEARTBEAT_MS = 15_000;
const HEARTBEAT_TTL_SEC = 45;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const RETENTION_DAYS = { ip: 7, default: 90 };
const UV_TTL_SEC = 95 * 86_400;
const SLOW_REQUEST_MS = parseInt(process.env.SLOW_REQUEST_MS || "2000", 10);
const MAX_MINUTE_SAMPLES = 1000;

export const HEARTBEAT_PREFIX = "sys:hb:";
export const JOBS_KEY = "sys:jobs";
export const JOB_STATS_KEY = "sys:jobs:stats";
export const UV_PREFIX = "sys:uv:";
export const REPORT_TZ = process.env.REPORT_TIMEZONE || "Asia/Kolkata";

const instanceId = `${os.hostname()}:${process.pid}`;
const startedAt = Date.now();
const pending = new Map(); // "hourMs|kind|key" -> counters
const pendingVisitors = new Map(); // HLL key -> Set of visitor ids
const minutes = []; // last 60 one-minute slots
const recentErrors = [];
const slowRequests = [];
const loopDelay = monitorEventLoopDelay({ resolution: 20 });
loopDelay.enable();

let cpuPercent = 0;
let lastCpu = process.cpuUsage();
let lastCpuAt = Date.now();
let eventLoop = { meanMs: 0, p99Ms: 0, maxMs: 0 };
let started = false;

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: REPORT_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const reportDayKey = (ts) => dayFormatter.format(new Date(ts)); // YYYY-MM-DD in REPORT_TZ

function bump(kind, key, ms, status, now = Date.now(), n = 1) {
  const id = `${Math.floor(now / HOUR_MS) * HOUR_MS}|${kind}|${key}`;
  let s = pending.get(id);
  if (!s) pending.set(id, (s = { count: 0, err4: 0, err5: 0, totalMs: 0, maxMs: 0 }));
  s.count += n;
  if (status >= 500) s.err5 += n;
  else if (status >= 400) s.err4 += n;
  s.totalMs += ms * n;
  if (ms > s.maxMs) s.maxMs = ms;
}

// Google Maps calls made directly by the browser (map loads, Places, JS Geocoder…), reported by the frontend.
export const BROWSER_MAPS_APIS = Object.freeze([
  "map_load", "geocode", "directions", "distance_matrix", "places_autocomplete",
  "places_autocomplete_widget", "places_details", "places_search", "geocode_rest",
]);
const MAX_BROWSER_COUNT = 500; // per API per report; a real tab sends a handful every 30s

/** Validates a browser usage report and adds it to the outbound counters. Returns calls recorded. */
export function recordBrowserMapsUsage(counts) {
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return 0;
  let total = 0;
  for (const api of BROWSER_MAPS_APIS) {
    const n = Number(counts[api]);
    if (!Number.isInteger(n) || n <= 0) continue;
    const capped = Math.min(n, MAX_BROWSER_COUNT);
    bump("outbound", `google_maps_browser:${api}`, 0, 200, Date.now(), capped);
    total += capped;
  }
  return total;
}

function pushCapped(list, item, cap) {
  list.unshift(item);
  if (list.length > cap) list.length = cap;
}

export function parseUserAgent(uaString = "") {
  const ua = String(uaString).toLowerCase();
  if (!ua) return { device: "Unknown", browser: "Unknown" };
  if (/bot|crawl|spider|slurp|preview|monitor|uptime/.test(ua)) return { device: "Bot", browser: "Bot" };
  const device = /ipad|tablet/.test(ua) ? "Tablet" : /mobi|android|iphone/.test(ua) ? "Mobile" : "Desktop";
  let browser = "Other";
  if (ua.includes("edg/")) browser = "Edge";
  else if (ua.includes("opr/") || ua.includes("opera")) browser = "Opera";
  else if (ua.includes("samsungbrowser")) browser = "Samsung";
  else if (ua.includes("firefox")) browser = "Firefox";
  else if (ua.includes("chrome") || ua.includes("crios")) browser = "Chrome";
  else if (ua.includes("safari")) browser = "Safari";
  else if (ua.includes("postman")) browser = "Postman";
  else if (ua.includes("curl") || ua.includes("wget") || ua.includes("axios") || ua.includes("node")) browser = "Script";
  else if (ua.includes("okhttp") || ua.includes("dart")) browser = "Native app";
  return { device, browser };
}

function appOf(req) {
  const role = String(req.user?.role || "").toLowerCase();
  if (req.user?.scope === "admin" || role === "admin" || role === "superadmin") return "admin";
  if (role === "seller") return "seller";
  if (role === "delivery") return "delivery";
  if (role === "customer" || role === "user") return "customer";
  const p = req.originalUrl || "";
  if (p.startsWith("/api/admin")) return "admin";
  if (p.startsWith("/api/seller")) return "seller";
  if (p.startsWith("/api/delivery") || p.startsWith("/api/guest-deliveries")) return "delivery";
  if (p.startsWith("/api/customer")) return "customer";
  return "public";
}

function routeKeyOf(req) {
  if (req.route?.path) return `${req.method} ${req.baseUrl || ""}${req.route.path}`;
  const p = req.path || "";
  if (p.startsWith("/uploads")) return `${req.method} /uploads/*`;
  if (p.startsWith("/sitemap") || p === "/robots.txt") return `${req.method} (seo files)`;
  return `${req.method} (unmatched)`;
}

function minuteSlot(now) {
  const t = Math.floor(now / 60_000) * 60_000;
  let slot = minutes[minutes.length - 1];
  if (!slot || slot.t !== t) {
    slot = { t, count: 0, err4: 0, err5: 0, totalMs: 0, samples: [] };
    minutes.push(slot);
    if (minutes.length > 60) minutes.shift();
  }
  return slot;
}

/** Express middleware: records every API request once its response finishes. */
export function trafficTracker(req, res, next) {
  if (req.method === "OPTIONS" || req.path.startsWith("/health") || req.path.startsWith("/metrics") || req.path === "/ready") {
    return next();
  }
  const start = Date.now();
  res.on("finish", () => {
    try {
      const now = Date.now();
      const ms = now - start;
      const status = res.statusCode;
      const route = routeKeyOf(req);
      const app = appOf(req);
      const ua = req.headers["user-agent"] || "";
      const { device, browser } = parseUserAgent(ua);
      const ip = getClientIp(req);

      bump("total", "all", ms, status, now);
      bump("route", route, ms, status, now);
      bump("app", app, ms, status, now);
      bump("status", String(status), ms, status, now);
      bump("ua", `${device} · ${browser}`, ms, status, now);
      bump("ip", ip, ms, status, now);

      const visitor = req.user?.id
        ? `u:${req.user.id}`
        : `a:${crypto.createHash("sha1").update(`${ip}|${ua}`).digest("hex").slice(0, 16)}`;
      const day = reportDayKey(now);
      for (const key of [`${UV_PREFIX}${day}`, `${UV_PREFIX}${day}:${app}`]) {
        if (!pendingVisitors.has(key)) pendingVisitors.set(key, new Set());
        pendingVisitors.get(key).add(visitor);
      }

      const slot = minuteSlot(now);
      slot.count += 1;
      slot.totalMs += ms;
      if (status >= 500) slot.err5 += 1;
      else if (status >= 400) slot.err4 += 1;
      if (slot.samples.length < MAX_MINUTE_SAMPLES) slot.samples.push(ms);

      const path = String(req.originalUrl || "").split("?")[0];
      if (status >= 500) {
        pushCapped(recentErrors, {
          at: new Date(now).toISOString(),
          method: req.method,
          path,
          route,
          status,
          ms,
          message: res.locals?.errorMessage || null,
          correlationId: req.correlationId || null,
          app,
        }, 100);
      }
      if (ms >= SLOW_REQUEST_MS) {
        pushCapped(slowRequests, { at: new Date(now).toISOString(), method: req.method, path, route, status, ms, app }, 50);
      }
    } catch (err) {
      logger.warn("trafficTracker failed", { message: err.message });
    }
  });
  next();
}

function providerOf(config = {}) {
  try {
    const url = new URL(config.url || "", config.baseURL || undefined);
    const host = url.hostname;
    if (host === "geocode.googleapis.com") return "google_maps:geocode";
    if (host === "routes.googleapis.com") return "google_maps:directions";
    if (host.endsWith("googleapis.com")) {
      const api = url.pathname.split("/")[3]; // /maps/api/<geocode|directions|...>/json
      return `google_maps:${api || "other"}`;
    }
    if (host.includes("razorpay")) return "razorpay";
    if (host.includes("bhash")) return "whatsapp";
    if (host.includes("smsindiahub")) return "sms";
    return host || "unknown";
  } catch {
    return "unknown";
  }
}

/** Counts every request made through an axios instance (default: the global one). */
export function installOutboundTracking(instance = axios) {
  if (!instance || instance.__sysTelemetry) return;
  instance.__sysTelemetry = true;
  instance.interceptors.request.use((config) => {
    config.__sysStartedAt = Date.now();
    return config;
  });
  const done = (config, status) => {
    if (!config) return;
    bump("outbound", providerOf(config), Date.now() - (config.__sysStartedAt || Date.now()), status);
  };
  instance.interceptors.response.use(
    (response) => {
      done(response.config, response.status);
      return response;
    },
    (error) => {
      done(error.config, error.response?.status || 599); // 599 = no response (timeout/network)
      return Promise.reject(error);
    },
  );
}

/** Times a non-HTTP external call (SMTP, FCM) and counts it under `provider`. */
export async function trackExternal(provider, fn) {
  const t = Date.now();
  try {
    const result = await fn();
    bump("outbound", provider, Date.now() - t, 200);
    return result;
  } catch (err) {
    bump("outbound", provider, Date.now() - t, 599);
    throw err;
  }
}

/** Called by distributedScheduler after each run it actually executed. */
export async function recordJobRun(name, { intervalMs, durationMs, ok, error }) {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    const run = { name, intervalMs, durationMs, ok, error: error || null, at: new Date().toISOString(), instanceId };
    await redis
      .multi()
      .hset(JOBS_KEY, name, JSON.stringify(run))
      .hincrby(JOB_STATS_KEY, `${name}:runs`, 1)
      .hincrby(JOB_STATS_KEY, `${name}:fails`, ok ? 0 : 1)
      .exec();
  } catch (err) {
    logger.warn("recordJobRun failed", { name, message: err.message });
  }
}

export function getProcessSnapshot() {
  const mem = process.memoryUsage();
  return {
    role: getProcessRole(),
    instanceId,
    pid: process.pid,
    hostname: os.hostname(),
    nodeVersion: process.version,
    startedAt: new Date(startedAt).toISOString(),
    uptimeSec: Math.round(process.uptime()),
    cpuPercent,
    memory: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal, external: mem.external },
    eventLoop,
    activeResources: typeof process.getActiveResourcesInfo === "function" ? process.getActiveResourcesInfo().length : null,
    at: new Date().toISOString(),
  };
}

function sampleProcess() {
  const now = Date.now();
  const cpu = process.cpuUsage(lastCpu);
  const elapsedUs = (now - lastCpuAt) * 1000;
  cpuPercent = elapsedUs > 0 ? Math.round(((cpu.user + cpu.system) / elapsedUs) * 1000) / 10 : 0;
  lastCpu = process.cpuUsage();
  lastCpuAt = now;
  eventLoop = {
    meanMs: Math.round((loopDelay.mean / 1e6) * 10) / 10,
    p99Ms: Math.round((loopDelay.percentile(99) / 1e6) * 10) / 10,
    maxMs: Math.round((loopDelay.max / 1e6) * 10) / 10,
  };
  loopDelay.reset();
}

async function heartbeat() {
  sampleProcess();
  const redis = getRedisClient();
  if (!redis || redis.status !== "ready") return;
  try {
    await redis.set(`${HEARTBEAT_PREFIX}${getProcessRole()}:${instanceId}`, JSON.stringify(getProcessSnapshot()), "EX", HEARTBEAT_TTL_SEC);
  } catch (err) {
    logger.warn("Telemetry heartbeat failed", { message: err.message });
  }
}

export async function flushTelemetry() {
  if (pending.size && mongoose.connection.readyState === 1) {
    const batch = [...pending];
    pending.clear();
    const ops = batch.map(([id, s]) => {
      const [hourMs, kind, ...rest] = id.split("|");
      const days = RETENTION_DAYS[kind] || RETENTION_DAYS.default;
      return {
        updateOne: {
          filter: { hour: new Date(Number(hourMs)), kind, key: rest.join("|") },
          update: {
            $inc: { count: s.count, err4: s.err4, err5: s.err5, totalMs: s.totalMs },
            $max: { maxMs: s.maxMs },
            $setOnInsert: { expireAt: new Date(Number(hourMs) + days * DAY_MS) },
          },
          upsert: true,
        },
      };
    });
    try {
      await SystemTrafficBucket.bulkWrite(ops, { ordered: false });
    } catch (err) {
      // Stats only: drop this minute rather than let the buffer grow while Mongo is unhealthy.
      logger.warn("Telemetry flush failed", { message: err.message, buckets: ops.length });
    }
  }

  const redis = getRedisClient();
  if (pendingVisitors.size && redis && redis.status === "ready") {
    const visitors = [...pendingVisitors];
    pendingVisitors.clear();
    try {
      const pipe = redis.pipeline();
      for (const [key, set] of visitors) pipe.pfadd(key, ...set).expire(key, UV_TTL_SEC);
      await pipe.exec();
    } catch (err) {
      logger.warn("Telemetry visitor flush failed", { message: err.message });
    }
  } else if (!redis) {
    pendingVisitors.clear(); // no Redis (dev): unique visitors are not tracked
  }
}

export function startTelemetry() {
  if (started) return;
  started = true;
  installOutboundTracking();
  heartbeat();
  setInterval(heartbeat, HEARTBEAT_MS).unref();
  setInterval(() => flushTelemetry().catch(() => {}), FLUSH_MS).unref();
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

/** Last 60 minutes of request stats from this API process. */
export function getLiveTraffic() {
  const now = Date.now();
  const nowMinute = Math.floor(now / 60_000) * 60_000;
  const byT = new Map(minutes.map((m) => [m.t, m]));
  const series = [];
  for (let t = nowMinute - 59 * 60_000; t <= nowMinute; t += 60_000) {
    const m = byT.get(t);
    const sorted = m ? [...m.samples].sort((a, b) => a - b) : [];
    series.push({
      t: new Date(t).toISOString(),
      count: m?.count || 0,
      err4: m?.err4 || 0,
      err5: m?.err5 || 0,
      avgMs: m?.count ? Math.round(m.totalMs / m.count) : 0,
      p95Ms: percentile(sorted, 95),
    });
  }
  const recent = minutes.filter((m) => m.t >= nowMinute - 4 * 60_000); // last 5 minutes
  const all = recent.flatMap((m) => m.samples).sort((a, b) => a - b);
  const count5 = recent.reduce((n, m) => n + m.count, 0);
  const errs5 = recent.reduce((n, m) => n + m.err5, 0);
  return {
    series,
    last5m: {
      requests: count5,
      rpm: Math.round((count5 / 5) * 10) / 10,
      err5: errs5,
      err4: recent.reduce((n, m) => n + m.err4, 0),
      errorRate: count5 ? Math.round((errs5 / count5) * 10000) / 100 : 0,
      p50Ms: percentile(all, 50),
      p95Ms: percentile(all, 95),
      p99Ms: percentile(all, 99),
    },
    recentErrors,
    slowRequests,
    slowThresholdMs: SLOW_REQUEST_MS,
  };
}

export const __testing = { bump, pending, providerOf, appOf, routeKeyOf, minutes };
