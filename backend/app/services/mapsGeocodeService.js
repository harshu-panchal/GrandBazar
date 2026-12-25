import axios from "axios";
import { installOutboundTracking } from "./systemTelemetry.js";
import crypto from "crypto";
import { getRedisClient } from "../config/redis.js";
import GeocodeCache from "../models/geocodeCache.js";

const GEOCODE_V4_BASE = "https://geocode.googleapis.com/v4/geocode";
const http = axios.create({ timeout: 10000, validateStatus: () => true });
installOutboundTracking(http);

const GEOCODE_CACHE_TTL_SEC = () =>
  parseInt(process.env.GEOCODE_CACHE_TTL_SEC || "2592000", 10); // 30d

function getApiKey() {
  return (
    process.env.GOOGLE_MAPS_API_KEY?.trim() ||
    process.env.GOOGLE_MAPS_SERVER_KEY?.trim() ||
    ""
  );
}

function cacheKeyAddress(address, country) {
  const raw = `geocode:v2:addr:${country || ""}:${address || ""}`.toLowerCase();
  const h = crypto.createHash("sha1").update(raw).digest("hex");
  return `geocode:v2:${h}`;
}

function cacheKeyPlaceId(placeId) {
  const raw = `geocode:v2:pid:${placeId || ""}`.toLowerCase();
  const h = crypto.createHash("sha1").update(raw).digest("hex");
  return `geocode:v2:${h}`;
}

/**
 * Forward geocode an address string or placeId -> { lat, lng, formattedAddress }.
 * Uses Redis cache when available.
 *
 * Requires Geocoding API enabled in Google Cloud.
 */
export async function geocodeAddress(address, { country } = {}) {
  if (!address || typeof address !== "string" || address.trim().length < 3) {
    const err = new Error("address is required");
    err.statusCode = 400;
    throw err;
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    const err = new Error(
      "Google Maps API key missing. Set GOOGLE_MAPS_API_KEY (Geocoding API).",
    );
    err.statusCode = 500;
    err.code = "MAPS_KEY_MISSING";
    throw err;
  }

  const addr = address.trim();
  const redis = getRedisClient();
  const key = cacheKeyAddress(addr, country);

  if (redis) {
    try {
      const cached = await redis.get(key);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch {
      // ignore cache errors
    }
  }

  // Mongo fallback cache (also used when Redis is disabled)
  try {
    const doc = await GeocodeCache.findOne({ key }).lean();
    if (doc && doc.expiresAt && doc.expiresAt > new Date()) {
      return {
        lat: doc.lat,
        lng: doc.lng,
        formattedAddress: doc.formattedAddress || addr,
        placeId: doc.placeId || null,
        types: Array.isArray(doc.types) ? doc.types : [],
      };
    }
  } catch {
    // ignore cache errors
  }

  const params = { key: apiKey, languageCode: "en" };

  // Optional country bias (e.g. IN). This doesn't hardcode business rules; it just improves accuracy.
  if (country && typeof country === "string" && country.trim()) {
    params.regionCode = country.trim().toUpperCase();
  } else if (process.env.MAPS_DEFAULT_COUNTRY?.trim()) {
    params.regionCode = process.env.MAPS_DEFAULT_COUNTRY.trim().toUpperCase();
  }

  // Geocoding API v4 works on new Google Cloud projects where legacy v3 endpoints are blocked.
  const resp = await http.get(`${GEOCODE_V4_BASE}/address/${encodeURIComponent(addr)}`, { params });
  if (resp.status >= 400) {
    const apiErr = resp.data?.error;
    const err = new Error(`Geocoding failed: ${apiErr?.message || `HTTP ${resp.status}`}`);
    err.statusCode = resp.status === 404 ? 404 : 502;
    err.code = apiErr?.status || "GEOCODE_FAILED";
    throw err;
  }

  const first = resp.data?.results?.[0];
  const loc = first?.location;
  if (!first || !loc || typeof loc.latitude !== "number" || typeof loc.longitude !== "number") {
    const err = new Error("Geocoding returned no coordinates");
    err.statusCode = 404;
    err.code = "ZERO_RESULTS";
    throw err;
  }

  const result = {
    lat: loc.latitude,
    lng: loc.longitude,
    formattedAddress: first.formattedAddress || addr,
    placeId: first.placeId || null,
    types: Array.isArray(first.types) ? first.types : [],
  };

  const expiresAt = new Date(Date.now() + GEOCODE_CACHE_TTL_SEC() * 1000);

  if (redis) {
    try {
      await redis.set(key, JSON.stringify(result), "EX", GEOCODE_CACHE_TTL_SEC());
    } catch {
      // ignore cache errors
    }
  }

  try {
    await GeocodeCache.updateOne(
      { key },
      {
        $set: {
          lat: result.lat,
          lng: result.lng,
          formattedAddress: result.formattedAddress,
          placeId: result.placeId,
          types: result.types,
          expiresAt,
        },
      },
      { upsert: true },
    );
  } catch {
    // ignore mongo cache errors
  }

  return result;
}

export async function geocodePlaceId(placeId) {
  if (!placeId || typeof placeId !== "string" || placeId.trim().length < 5) {
    const err = new Error("placeId is required");
    err.statusCode = 400;
    throw err;
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    const err = new Error(
      "Google Maps API key missing. Set GOOGLE_MAPS_API_KEY (Geocoding API).",
    );
    err.statusCode = 500;
    err.code = "MAPS_KEY_MISSING";
    throw err;
  }

  const pid = placeId.trim();
  const key = cacheKeyPlaceId(pid);
  const redis = getRedisClient();

  if (redis) {
    try {
      const cached = await redis.get(key);
      if (cached) return JSON.parse(cached);
    } catch {
      // ignore
    }
  }

  try {
    const doc = await GeocodeCache.findOne({ key }).lean();
    if (doc && doc.expiresAt && doc.expiresAt > new Date()) {
      return {
        lat: doc.lat,
        lng: doc.lng,
        formattedAddress: doc.formattedAddress || "",
        placeId: doc.placeId || pid,
        types: Array.isArray(doc.types) ? doc.types : [],
      };
    }
  } catch {
    // ignore
  }

  // Geocoding API v4 /places/{placeId} returns the result object at top level.
  const resp = await http.get(`${GEOCODE_V4_BASE}/places/${encodeURIComponent(pid)}`, {
    params: { key: apiKey, languageCode: "en" },
  });
  if (resp.status >= 400) {
    const apiErr = resp.data?.error;
    const err = new Error(`Geocoding failed: ${apiErr?.message || `HTTP ${resp.status}`}`);
    err.statusCode = resp.status === 404 ? 404 : 502;
    err.code = apiErr?.status || "GEOCODE_FAILED";
    throw err;
  }

  const first = resp.data?.location ? resp.data : resp.data?.results?.[0];
  const loc = first?.location;
  if (!first || !loc || typeof loc.latitude !== "number" || typeof loc.longitude !== "number") {
    const err = new Error("Geocoding returned no coordinates");
    err.statusCode = 404;
    err.code = "ZERO_RESULTS";
    throw err;
  }

  const result = {
    lat: loc.latitude,
    lng: loc.longitude,
    formattedAddress: first.formattedAddress || "",
    placeId: first.placeId || pid,
    types: Array.isArray(first.types) ? first.types : [],
  };

  const expiresAt = new Date(Date.now() + GEOCODE_CACHE_TTL_SEC() * 1000);

  if (redis) {
    try {
      await redis.set(key, JSON.stringify(result), "EX", GEOCODE_CACHE_TTL_SEC());
    } catch {
      // ignore
    }
  }

  try {
    await GeocodeCache.updateOne(
      { key },
      {
        $set: {
          lat: result.lat,
          lng: result.lng,
          formattedAddress: result.formattedAddress,
          placeId: result.placeId,
          types: result.types,
          expiresAt,
        },
      },
      { upsert: true },
    );
  } catch {
    // ignore
  }

  return result;
}

/**
 * Best-effort reverse geocode (lat, lng) -> { area, city, formattedAddress }.
 * Cached by ~110m grid cell so live rider location pings never spam the API.
 */
export async function reverseGeocodeCoords(lat, lng) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return null;
  const apiKey = getApiKey();
  if (!apiKey) return null;

  const gridKey = `revgeo:v1:${numLat.toFixed(3)},${numLng.toFixed(3)}`;
  const redis = getRedisClient();
  if (redis) {
    try {
      const cached = await redis.get(gridKey);
      if (cached) return JSON.parse(cached);
    } catch {
      // ignore redis read failure
    }
  }

  try {
    const resp = await http.get("https://maps.googleapis.com/maps/api/geocode/json", {
      params: { latlng: `${numLat},${numLng}`, key: apiKey },
    });
    if (resp.status !== 200 || resp.data?.status !== "OK") return null;
    const first = resp.data?.results?.[0];
    if (!first) return null;
    const comps = first.address_components || [];
    const pick = (type) => comps.find((c) => Array.isArray(c.types) && c.types.includes(type))?.long_name || "";
    const sublocality = pick("sublocality_level_1") || pick("sublocality") || pick("neighborhood");
    const city = pick("locality") || pick("administrative_area_level_2");
    const area = [sublocality, city].filter(Boolean).join(", ") || first.formatted_address || "";
    const out = { area, city, formattedAddress: first.formatted_address || area };
    if (redis && area) {
      await redis.set(gridKey, JSON.stringify(out), "EX", 86400).catch(() => {});
    }
    return out;
  } catch {
    return null;
  }
}
