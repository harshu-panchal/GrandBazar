import { get as cacheGet, set as cacheSet, getTTL } from "../services/cacheService.js";

/**
 * Response cache for anonymous public GET endpoints.
 *
 * The deep-browse endpoints (similar products, other sellers, store profile, trending, discover,
 * reviews, product/category lists) run uncached DB-heavy geo queries; under browsing concurrency
 * they saturate the Mongo connection pool and the single JS thread (p95 2-11s in load testing).
 * This caches their full 2xx JSON envelope in Redis so nearby visitors share one result.
 *
 * - Only GET, and only when there is no Authorization header: logged-in responses may be
 *   personalized, so they bypass the cache and are never stored.
 * - lat/lng (and latitude/longitude) are rounded to a ~5km bucket so near-identical coordinates
 *   share a cache entry instead of each exact pair creating its own (same approach as the
 *   recommended-stores fix). Other query params are matched exactly.
 * - Bodies come from handleResponse, a pure {success,error,message,result} envelope with no
 *   per-request fields, so a cached copy is safe to replay verbatim.
 */
const geoKeys = ["lat", "lng", "latitude", "longitude"];
export const geoBucket = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 20) / 20) : String(v); // 0.05deg ~ 5.5km
};

export function cachePublicResponse({ ttlKey = "productList", ttlSeconds } = {}) {
  const ttl = ttlSeconds || getTTL(ttlKey);
  return async (req, res, next) => {
    if (req.method !== "GET" || req.headers.authorization) return next();

    const q = { ...req.query };
    for (const k of geoKeys) if (q[k] != null) q[k] = geoBucket(q[k]);
    const qs = Object.keys(q)
      .sort()
      .map((k) => `${k}=${q[k]}`)
      .join("&");
    const key = `rc:${req.baseUrl}${req.path}?${qs}`;

    const hit = await cacheGet(key);
    if (hit != null) {
      res.setHeader("X-Cache", "HIT");
      return res.status(200).json(hit);
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode === 200) cacheSet(key, body, ttl).catch(() => {});
      return originalJson(body);
    };
    res.setHeader("X-Cache", "MISS");
    return next();
  };
}
