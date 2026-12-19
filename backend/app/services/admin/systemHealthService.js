/**
 * Builds the admin System Health page data. Collection side lives in services/systemTelemetry.js.
 */
import os from "os";
import fs from "fs/promises";
import path from "path";
import mongoose from "mongoose";
import { getRedisClient, isRedisEnabled } from "../../config/redis.js";
import { getProcessRole } from "../../core/processRole.js";
import { checkMongoHealth, checkRedisHealth } from "../healthCheck.js";
import { getInFlightRequestCount } from "../../middleware/metricsMiddleware.js";
import { getIO } from "../../socket/socketManager.js";
import { PUBLIC_UPLOAD_ROOT, PRIVATE_UPLOAD_ROOT } from "../../utils/localStorage.js";
import SystemTrafficBucket from "../../models/systemTrafficBucket.js";
import LoginActivity from "../../models/loginActivity.js";
import User from "../../models/customer.js";
import Seller from "../../models/seller.js";
import Delivery from "../../models/delivery.js";
import Admin from "../../models/admin.js";
import {
  HEARTBEAT_PREFIX,
  JOBS_KEY,
  JOB_STATS_KEY,
  UV_PREFIX,
  REPORT_TZ,
  reportDayKey,
  getProcessSnapshot,
  getLiveTraffic,
} from "../systemTelemetry.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const ONLINE_WINDOW_MS = 15 * 60_000; // same "online" window SessionMonitor uses
const APPS = ["customer", "seller", "delivery", "admin", "public"];
const RANGES = { "24h": DAY_MS, "7d": 7 * DAY_MS, "30d": 30 * DAY_MS, "90d": 90 * DAY_MS };

const bool = (...names) => names.some((n) => Boolean(String(process.env[n] || "").trim()));

async function settle(promise, fallback = null) {
  try {
    return await promise;
  } catch (err) {
    return fallback ?? { error: err.message };
  }
}

async function readFirst(paths) {
  for (const p of paths) {
    const value = await fs.readFile(p, "utf8").then((v) => v.trim()).catch(() => null);
    if (value != null) return value;
  }
  return null;
}

async function getContainerMemory() {
  const limitRaw = await readFirst(["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]);
  const usedRaw = await readFirst(["/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory/memory.usage_in_bytes"]);
  if (limitRaw == null && usedRaw == null) return null;
  const limit = Number(limitRaw);
  // cgroup v1 reports "no limit" as a huge number close to 2^63.
  return {
    limitBytes: Number.isFinite(limit) && limit < 2 ** 60 ? limit : null,
    usedBytes: Number(usedRaw) || null,
  };
}

async function getDisk() {
  for (const dir of [PUBLIC_UPLOAD_ROOT, process.cwd()]) {
    try {
      const s = await fs.statfs(dir);
      const total = s.blocks * s.bsize;
      const free = s.bavail * s.bsize;
      return { path: dir, totalBytes: total, freeBytes: free, usedBytes: total - free, usedPercent: total ? Math.round(((total - free) / total) * 1000) / 10 : 0 };
    } catch {
      // try next path
    }
  }
  return null;
}

async function getServerInfo() {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    cpuModel: cpus[0]?.model || "unknown",
    cpuCores: cpus.length,
    loadAvg: os.loadavg().map((n) => Math.round(n * 100) / 100),
    memory: { totalBytes: totalMem, freeBytes: freeMem, usedBytes: totalMem - freeMem, usedPercent: Math.round(((totalMem - freeMem) / totalMem) * 1000) / 10 },
    container: await getContainerMemory(),
    disk: await getDisk(),
    osUptimeSec: Math.round(os.uptime()),
    nodeEnv: process.env.NODE_ENV || "development",
    timezone: REPORT_TZ,
    serverTime: new Date().toISOString(),
  };
}

async function scanKeys(redis, pattern) {
  const keys = [];
  let cursor = "0";
  do {
    const [next, batch] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 200);
    cursor = next;
    keys.push(...batch);
  } while (cursor !== "0");
  return keys;
}

async function getProcesses() {
  const self = getProcessSnapshot();
  const redis = getRedisClient();
  let list = [];
  if (redis && redis.status === "ready") {
    const keys = await scanKeys(redis, `${HEARTBEAT_PREFIX}*`);
    const values = keys.length ? await redis.mget(keys) : [];
    list = values.filter(Boolean).map((v) => JSON.parse(v));
  }
  if (!list.some((p) => p.instanceId === self.instanceId)) list.push(self);
  else list = list.map((p) => (p.instanceId === self.instanceId ? self : p));

  const roles = new Set(list.map((p) => p.role));
  const expected = roles.has("all") ? [] : ["api", "worker", "scheduler"];
  const missing = expected.filter((r) => !roles.has(r));
  return { list: list.sort((a, b) => a.role.localeCompare(b.role)), missingRoles: missing };
}

function parseRedisInfo(text) {
  const out = {};
  for (const line of String(text).split("\n")) {
    const i = line.indexOf(":");
    if (i > 0 && !line.startsWith("#")) out[line.slice(0, i)] = line.slice(i + 1).trim();
  }
  return out;
}

async function getRedisInfo() {
  const health = await checkRedisHealth();
  const redis = getRedisClient();
  if (!redis || health.status !== "UP") return { ...health };
  const [info, dbsize] = await Promise.all([redis.info(), redis.dbsize()]);
  const i = parseRedisInfo(info);
  const hits = Number(i.keyspace_hits || 0);
  const misses = Number(i.keyspace_misses || 0);
  return {
    ...health,
    version: i.redis_version,
    uptimeSec: Number(i.uptime_in_seconds || 0),
    connectedClients: Number(i.connected_clients || 0),
    blockedClients: Number(i.blocked_clients || 0),
    usedMemoryBytes: Number(i.used_memory || 0),
    peakMemoryBytes: Number(i.used_memory_peak || 0),
    maxMemoryBytes: Number(i.maxmemory || 0),
    maxMemoryPolicy: i.maxmemory_policy,
    fragmentationRatio: Number(i.mem_fragmentation_ratio || 0),
    opsPerSec: Number(i.instantaneous_ops_per_sec || 0),
    totalCommands: Number(i.total_commands_processed || 0),
    hitRate: hits + misses ? Math.round((hits / (hits + misses)) * 1000) / 10 : null,
    evictedKeys: Number(i.evicted_keys || 0),
    rejectedConnections: Number(i.rejected_connections || 0),
    aofEnabled: i.aof_enabled === "1",
    lastSaveAt: i.rdb_last_save_time ? new Date(Number(i.rdb_last_save_time) * 1000).toISOString() : null,
    keys: dbsize,
  };
}

async function getQueues() {
  if (!isRedisEnabled()) return { enabled: false, list: [] };
  const [orderQ, pricingQ, notifQ, rewardQ, searchSync] = await Promise.all([
    import("../../queues/orderQueues.js"),
    import("../../queues/pricingQueues.js"),
    import("../../modules/notifications/notification.queue.js"),
    import("../../modules/rewards/reward.queue.js"),
    import("../searchSyncService.js"),
  ]);
  const queues = [
    orderQ.sellerTimeoutQueue,
    orderQ.deliveryTimeoutQueue,
    orderQ.orderActivationQueue,
    orderQ.preorderActivationQueue,
    orderQ.extraPaymentDeadlineQueue,
    pricingQ.customerPriceRecalcQueue,
    notifQ.notificationQueue,
    notifQ.notificationDeadQueue,
    rewardQ.rewardQueue,
    searchSync.getSearchIndexQueue(),
  ].filter((q) => q && typeof q.getJobCounts === "function");

  const list = await Promise.all(
    queues.map(async (q) => {
      try {
        const [counts, paused] = await Promise.all([q.getJobCounts(), q.isPaused()]);
        return { name: q.name, ...counts, paused };
      } catch (err) {
        return { name: q.name, error: err.message };
      }
    }),
  );
  return { enabled: true, list };
}

async function getJobs() {
  const redis = getRedisClient();
  if (!redis || redis.status !== "ready") return { available: false, list: [] };
  const [runs, stats] = await Promise.all([redis.hgetall(JOBS_KEY), redis.hgetall(JOB_STATS_KEY)]);
  const now = Date.now();
  const list = Object.values(runs).map((raw) => {
    const run = JSON.parse(raw);
    const ageMs = now - new Date(run.at).getTime();
    const stale = run.intervalMs > 0 && ageMs > run.intervalMs * 3 + 60_000;
    return {
      ...run,
      runs: Number(stats[`${run.name}:runs`] || 0),
      fails: Number(stats[`${run.name}:fails`] || 0),
      status: !run.ok ? "failing" : stale ? "stale" : "ok",
    };
  });
  return { available: true, list: list.sort((a, b) => a.name.localeCompare(b.name)) };
}

function getSockets() {
  let io = null;
  try {
    io = getIO();
  } catch {
    return null;
  }
  if (!io) return null;
  const byRole = {};
  for (const socket of io.of("/").sockets.values()) {
    const role = socket.user?.role || "anonymous";
    byRole[role] = (byRole[role] || 0) + 1;
  }
  return { connected: io.engine?.clientsCount ?? 0, byRole };
}

async function getOnlineUsers() {
  const rows = await LoginActivity.aggregate([
    { $match: { status: "active", lastActiveAt: { $gte: new Date(Date.now() - ONLINE_WINDOW_MS) } } },
    { $group: { _id: { model: "$userModel", user: "$userId" } } },
    { $group: { _id: "$_id.model", count: { $sum: 1 } } },
  ]);
  const byType = Object.fromEntries(rows.map((r) => [r._id, r.count]));
  return { windowMinutes: ONLINE_WINDOW_MS / 60_000, total: rows.reduce((n, r) => n + r.count, 0), byType };
}

function getIntegrations() {
  return [
    { key: "google_maps", label: "Google Maps", configured: bool("GOOGLE_MAPS_API_KEY", "GOOGLE_MAPS_SERVER_KEY") },
    { key: "razorpay", label: "Razorpay checkout", configured: bool("RAZORPAY_KEY_ID") && bool("RAZORPAY_KEY_SECRET") },
    { key: "razorpay_webhook", label: "Razorpay webhook", configured: bool("RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_CHECKOUT_WEBHOOK_SECRET") },
    { key: "razorpayx", label: "RazorpayX payouts", configured: bool("RAZORPAYX_ACCOUNT_NUMBER"), mode: process.env.RAZORPAY_PAYOUT_MODE || null },
    { key: "firebase", label: "Firebase (push)", configured: bool("FIREBASE_SERVICE_ACCOUNT") },
    { key: "smtp", label: "Email (SMTP)", configured: bool("SMTP_USER", "EMAIL_FROM", "MAIL_FROM") && bool("SMTP_PASS", "EMAIL_PASSWORD", "MAIL_PASSWORD") },
    { key: "whatsapp", label: "WhatsApp (BhashSMS)", configured: bool("BHASHSMS_API_KEY") },
    { key: "sms", label: "SMS (SMS India Hub)", configured: bool("SMS_INDIA_HUB_API_KEY"), mode: process.env.USE_REAL_SMS === "true" ? "live" : "mock" },
  ];
}

function buildAlerts({ server, processes, mongo, redis, jobs, live, queues }) {
  const alerts = [];
  const add = (level, message) => alerts.push({ level, message });
  const isProd = process.env.NODE_ENV === "production";

  if (mongo.status !== "UP") add("critical", `MongoDB is ${mongo.status}${mongo.error ? `: ${mongo.error}` : ""}`);
  if (redis.status === "DOWN") add(isProd ? "critical" : "warning", `Redis is DOWN${redis.error ? `: ${redis.error}` : ""}`);
  for (const role of processes.missingRoles) add("critical", `No heartbeat from the ${role} process in the last 45s`);
  if (server.disk?.usedPercent >= 90) add("critical", `Disk ${server.disk.usedPercent}% full`);
  else if (server.disk?.usedPercent >= 80) add("warning", `Disk ${server.disk.usedPercent}% full`);
  if (server.memory.usedPercent >= 92) add("warning", `Server memory ${server.memory.usedPercent}% used`);
  if (redis.maxMemoryBytes && redis.usedMemoryBytes / redis.maxMemoryBytes >= 0.85) {
    add("critical", `Redis memory at ${Math.round((redis.usedMemoryBytes / redis.maxMemoryBytes) * 100)}% of maxmemory (noeviction: writes fail when full)`);
  }
  for (const p of processes.list) {
    if (p.eventLoop?.p99Ms >= 200) add("warning", `${p.role} event loop lag p99 ${p.eventLoop.p99Ms}ms`);
  }
  for (const j of jobs.list) {
    if (j.status === "failing") add("warning", `Scheduled job ${j.name} failed: ${j.error || "unknown error"}`);
    if (j.status === "stale") add("warning", `Scheduled job ${j.name} has not run since ${j.at}`);
  }
  for (const q of queues.list) {
    if (q.error) add("warning", `Queue ${q.name}: ${q.error}`);
    else if (q.waiting > 500) add("warning", `Queue ${q.name} backlog: ${q.waiting} waiting`);
  }
  if (live.last5m.requests >= 20 && live.last5m.errorRate >= 5) add("critical", `5xx error rate ${live.last5m.errorRate}% over the last 5 minutes`);
  else if (live.last5m.requests >= 20 && live.last5m.errorRate >= 1) add("warning", `5xx error rate ${live.last5m.errorRate}% over the last 5 minutes`);

  const status = alerts.some((a) => a.level === "critical") ? "critical" : alerts.length ? "degraded" : "healthy";
  return { status, alerts };
}

/** Fast snapshot: polled by the page every 15s. */
export async function getSystemOverview() {
  const [server, processes, mongo, redis, queues, jobs, online] = await Promise.all([
    getServerInfo(),
    settle(getProcesses(), { list: [getProcessSnapshot()], missingRoles: [] }),
    checkMongoHealth(),
    settle(getRedisInfo(), { status: "DOWN" }),
    settle(getQueues(), { enabled: false, list: [] }),
    settle(getJobs(), { available: false, list: [] }),
    settle(getOnlineUsers(), null),
  ]);
  const live = { ...getLiveTraffic(), inFlight: getInFlightRequestCount() };
  const health = buildAlerts({ server, processes, mongo, redis, jobs, live, queues });
  return {
    ...health,
    role: getProcessRole(),
    server,
    processes,
    dependencies: { mongodb: mongo, redis },
    queues,
    jobs,
    sockets: getSockets(),
    onlineUsers: online,
    integrations: getIntegrations(),
    live,
    generatedAt: new Date().toISOString(),
  };
}

const sumFields = {
  count: { $sum: "$count" },
  err4: { $sum: "$err4" },
  err5: { $sum: "$err5" },
  totalMs: { $sum: "$totalMs" },
  maxMs: { $max: "$maxMs" },
};

const finish = (r) => ({
  count: r.count,
  err4: r.err4,
  err5: r.err5,
  avgMs: r.count ? Math.round(r.totalMs / r.count) : 0,
  maxMs: r.maxMs,
});

async function groupByKey(kind, from, limit = 0) {
  const pipeline = [
    { $match: { kind, hour: { $gte: from } } },
    { $group: { _id: "$key", ...sumFields } },
    { $sort: { count: -1 } },
  ];
  if (limit) pipeline.push({ $limit: limit });
  const rows = await SystemTrafficBucket.aggregate(pipeline);
  return rows.map((r) => ({ key: r._id, ...finish(r) }));
}

async function getUserStats() {
  const since = (ms) => ({ createdAt: { $gte: new Date(Date.now() - ms) } });
  const one = async (Model) => {
    const [total, d1, d7, d30] = await Promise.all([
      Model.estimatedDocumentCount(),
      Model.countDocuments(since(DAY_MS)),
      Model.countDocuments(since(7 * DAY_MS)),
      Model.countDocuments(since(30 * DAY_MS)),
    ]);
    return { total, new24h: d1, new7d: d7, new30d: d30 };
  };
  const [customers, sellers, delivery, admins] = await Promise.all([one(User), one(Seller), one(Delivery), one(Admin)]);
  return { customers, sellers, delivery, admins };
}

async function getUniqueVisitors(dayKeys) {
  const redis = getRedisClient();
  if (!redis || redis.status !== "ready") return { available: false, series: [] };
  const pipe = redis.pipeline();
  for (const day of dayKeys) {
    pipe.pfcount(`${UV_PREFIX}${day}`);
    for (const app of APPS) pipe.pfcount(`${UV_PREFIX}${day}:${app}`);
  }
  const res = await pipe.exec();
  let i = 0;
  const series = dayKeys.map((day) => {
    const row = { day, total: Number(res[i++][1] || 0) };
    for (const app of APPS) row[app] = Number(res[i++][1] || 0);
    return row;
  });
  return { available: true, series };
}

/** Historical traffic for the selected range, from the hourly rollups. */
export async function getTrafficReport(range = "24h") {
  const span = RANGES[range] || RANGES["24h"];
  const hourly = span <= DAY_MS;
  const now = Date.now();
  const from = new Date(Math.floor((now - span) / HOUR_MS) * HOUR_MS + HOUR_MS);

  // Ordered bucket labels so the charts have no gaps.
  const labels = [];
  const dayKeys = [];
  for (let t = from.getTime(); t <= now; t += HOUR_MS) {
    const day = reportDayKey(t);
    if (!dayKeys.includes(day)) dayKeys.push(day);
    labels.push(hourly ? new Date(t).toISOString() : day);
  }
  const bucketLabels = [...new Set(labels)];
  const bucketExpr = hourly ? "$hour" : { $dateToString: { date: "$hour", format: "%Y-%m-%d", timezone: REPORT_TZ } };
  const labelOf = (id) => (hourly ? new Date(id).toISOString() : id);

  const [timelineRows, appRows, outboundRows, routes, apps, statuses, devices, ips, outbound, visitors, users] = await Promise.all([
    SystemTrafficBucket.aggregate([
      { $match: { kind: "total", hour: { $gte: from } } },
      { $group: { _id: bucketExpr, ...sumFields } },
    ]),
    SystemTrafficBucket.aggregate([
      { $match: { kind: "app", hour: { $gte: from } } },
      { $group: { _id: { b: bucketExpr, k: "$key" }, count: { $sum: "$count" } } },
    ]),
    SystemTrafficBucket.aggregate([
      { $match: { kind: "outbound", hour: { $gte: from } } },
      { $group: { _id: { b: bucketExpr, k: "$key" }, count: { $sum: "$count" } } },
    ]),
    groupByKey("route", from),
    groupByKey("app", from),
    groupByKey("status", from),
    groupByKey("ua", from),
    groupByKey("ip", from, 50),
    groupByKey("outbound", from),
    settle(getUniqueVisitors(dayKeys), { available: false, series: [] }),
    settle(getUserStats(), null),
  ]);

  const tl = new Map(timelineRows.map((r) => [labelOf(r._id), finish(r)]));
  const timeline = bucketLabels.map((label) => ({ label, ...(tl.get(label) || { count: 0, err4: 0, err5: 0, avgMs: 0, maxMs: 0 }) }));

  const pivot = (rows) => {
    const map = new Map(bucketLabels.map((label) => [label, { label }]));
    for (const r of rows) {
      const row = map.get(labelOf(r._id.b));
      if (row) row[r._id.k] = (row[r._id.k] || 0) + r.count;
    }
    return [...map.values()];
  };

  const totals = timelineRows.reduce(
    (t, r) => ({ requests: t.requests + r.count, err4: t.err4 + r.err4, err5: t.err5 + r.err5, totalMs: t.totalMs + r.totalMs }),
    { requests: 0, err4: 0, err5: 0, totalMs: 0 },
  );

  return {
    range,
    granularity: hourly ? "hour" : "day",
    from: from.toISOString(),
    timezone: REPORT_TZ,
    totals: {
      requests: totals.requests,
      err4: totals.err4,
      err5: totals.err5,
      errorRate: totals.requests ? Math.round((totals.err5 / totals.requests) * 10000) / 100 : 0,
      avgMs: totals.requests ? Math.round(totals.totalMs / totals.requests) : 0,
    },
    timeline,
    appTimeline: pivot(appRows),
    outboundTimeline: pivot(outboundRows),
    routes: routes.map((r) => {
      const [method, ...rest] = r.key.split(" ");
      return { ...r, method, path: rest.join(" ") };
    }),
    apps,
    statuses,
    devices,
    topIps: ips,
    ipRetentionDays: 7,
    outbound,
    visitors,
    users,
    generatedAt: new Date().toISOString(),
  };
}

const TYPE_BY_EXT = {
  jpg: "image", jpeg: "image", png: "image", webp: "image", gif: "image", svg: "image", avif: "image", heic: "image", bmp: "image", ico: "image",
  pdf: "pdf",
  mp4: "video", mov: "video", webm: "video", mkv: "video", avi: "video", m4v: "video", "3gp": "video",
  mp3: "audio", wav: "audio", ogg: "audio", m4a: "audio",
  doc: "document", docx: "document", xls: "document", xlsx: "document", csv: "document", txt: "document", ppt: "document", pptx: "document",
  zip: "archive", rar: "archive", gz: "archive", "7z": "archive",
};
const STORAGE_CACHE_MS = 10 * 60_000;
let storageCache = { data: null, at: 0, promise: null };

async function walk(root, visit) {
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue; // root not created yet, or unreadable
    }
    const files = [];
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) files.push(full);
    }
    const stats = await Promise.all(files.map((f) => fs.stat(f).then((s) => [f, s]).catch(() => null)));
    for (const entry of stats) if (entry) visit(entry[0], entry[1]);
  }
}

async function scanStorage() {
  const started = Date.now();
  const emptyAgg = () => ({ files: 0, bytes: 0 });
  const totals = emptyAgg();
  const byType = {};
  const byExt = {};
  const byFolder = {};
  const byRoot = { public: emptyAgg(), private: emptyAgg() };
  const growth = {};
  const largest = [];
  const growthFrom = Date.now() - 30 * DAY_MS;
  let oldest = null;
  let newest = null;
  const add = (map, key, size) => {
    const a = map[key] || (map[key] = { files: 0, bytes: 0 });
    a.files += 1;
    a.bytes += size;
  };

  for (const [rootName, root] of [["public", PUBLIC_UPLOAD_ROOT], ["private", PRIVATE_UPLOAD_ROOT]]) {
    await walk(root, (file, stat) => {
      const rel = path.relative(root, file).split(path.sep).join("/");
      const ext = path.extname(file).slice(1).toLowerCase() || "(none)";
      const type = TYPE_BY_EXT[ext] || "other";
      const segs = rel.split("/");
      const folder = `${rootName}/${segs.length > 2 ? segs.slice(0, 2).join("/") : segs.length > 1 ? segs[0] : "(root)"}`;
      const size = stat.size;
      const mtime = stat.mtimeMs;

      totals.files += 1;
      totals.bytes += size;
      add(byType, type, size);
      add(byExt, ext, size);
      add(byFolder, folder, size);
      add(byRoot, rootName, size);
      if (mtime >= growthFrom) add(growth, reportDayKey(mtime), size);
      if (!oldest || mtime < oldest) oldest = mtime;
      if (!newest || mtime > newest) newest = mtime;
      if (largest.length < 20 || size > largest[largest.length - 1].bytes) {
        largest.push({ path: `${rootName}/${rel}`, bytes: size, modifiedAt: new Date(mtime).toISOString(), type });
        largest.sort((a, b) => b.bytes - a.bytes);
        if (largest.length > 20) largest.length = 20;
      }
    });
  }

  const toList = (map) => Object.entries(map).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.bytes - a.bytes);
  const growthSeries = [];
  for (let t = growthFrom; t <= Date.now(); t += DAY_MS) {
    const day = reportDayKey(t);
    if (!growthSeries.some((g) => g.day === day)) growthSeries.push({ day, ...(growth[day] || emptyAgg()) });
  }

  return {
    totals,
    byType: toList(byType),
    byExtension: toList(byExt),
    byFolder: toList(byFolder),
    byRoot,
    growth: growthSeries,
    largest,
    oldestAt: oldest ? new Date(oldest).toISOString() : null,
    newestAt: newest ? new Date(newest).toISOString() : null,
    disk: await getDisk(),
    maxUploadBytes: parseInt(process.env.MEDIA_MAX_FILE_SIZE || "26214400", 10),
    scanMs: Date.now() - started,
    scannedAt: new Date().toISOString(),
  };
}

/** Walks uploads/ and uploads_private/; cached for 10 minutes since it touches every file. */
export async function getStorageReport({ refresh = false } = {}) {
  const fresh = storageCache.data && Date.now() - storageCache.at < STORAGE_CACHE_MS;
  if (fresh && !refresh) return { ...storageCache.data, cached: true };
  if (!storageCache.promise) {
    storageCache.promise = scanStorage()
      .then((data) => {
        storageCache = { data, at: Date.now(), promise: null };
        return data;
      })
      .catch((err) => {
        storageCache.promise = null;
        throw err;
      });
  }
  return { ...(await storageCache.promise), cached: false };
}

/** MongoDB server, database and per-collection stats. */
export async function getDatabaseReport() {
  const db = mongoose.connection.db;
  if (!db) throw Object.assign(new Error("MongoDB is not connected"), { statusCode: 503 });
  const admin = db.admin();
  const [ping, build, dbStats, serverStatus, collections] = await Promise.all([
    checkMongoHealth(),
    settle(admin.buildInfo(), {}),
    settle(db.stats(), {}),
    // Atlas shared tiers may refuse serverStatus; the page shows what it gets.
    settle(admin.serverStatus(), null),
    db.listCollections({ type: "collection" }, { nameOnly: true }).toArray(),
  ]);

  const collStats = await Promise.all(
    collections.map(async ({ name }) => {
      try {
        const [s] = await db.collection(name).aggregate([{ $collStats: { storageStats: {} } }]).toArray();
        const st = s?.storageStats || {};
        return {
          name,
          count: st.count ?? 0,
          sizeBytes: st.size ?? 0,
          storageBytes: st.storageSize ?? 0,
          indexBytes: st.totalIndexSize ?? 0,
          indexes: st.nindexes ?? 0,
          avgObjBytes: st.avgObjSize ?? 0,
        };
      } catch (err) {
        return { name, error: err.message };
      }
    }),
  );

  const conn = mongoose.connection;
  return {
    ping,
    version: build.version || null,
    database: conn.name,
    host: conn.host,
    stats: {
      collections: dbStats.collections,
      objects: dbStats.objects,
      dataBytes: dbStats.dataSize,
      storageBytes: dbStats.storageSize,
      indexBytes: dbStats.indexSize,
      indexes: dbStats.indexes,
      fsUsedBytes: dbStats.fsUsedSize ?? null,
      fsTotalBytes: dbStats.fsTotalSize ?? null,
    },
    server: serverStatus && !serverStatus.error
      ? {
          uptimeSec: serverStatus.uptime,
          connections: serverStatus.connections,
          opcounters: serverStatus.opcounters,
          network: serverStatus.network ? { bytesIn: serverStatus.network.bytesIn, bytesOut: serverStatus.network.bytesOut, numRequests: serverStatus.network.numRequests } : null,
          replicaSet: serverStatus.repl?.setName || null,
          isPrimary: serverStatus.repl ? Boolean(serverStatus.repl.ismaster ?? serverStatus.repl.isWritablePrimary) : null,
        }
      : null,
    collections: collStats.sort((a, b) => (b.storageBytes || 0) - (a.storageBytes || 0)),
    mongoosePool: { readyState: conn.readyState, models: mongoose.modelNames().length },
    generatedAt: new Date().toISOString(),
  };
}
