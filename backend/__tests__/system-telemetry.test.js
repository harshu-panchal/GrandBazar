import { jest } from "@jest/globals";

const bulkWrite = jest.fn(async () => ({}));
jest.unstable_mockModule("../app/models/systemTrafficBucket.js", () => ({ default: { bulkWrite } }));

const mongoose = (await import("mongoose")).default;
const { trafficTracker, flushTelemetry, getLiveTraffic, parseUserAgent, recordBrowserMapsUsage, __testing } = await import(
  "../app/services/systemTelemetry.js"
);
const { pending, providerOf } = __testing;

function fakeRequest({ status = 200, user = null, url = "/api/orders/abc", routePath = "/:id", baseUrl = "/api/orders" } = {}) {
  const handlers = {};
  const req = {
    method: "GET",
    path: url,
    originalUrl: `${url}?x=1`,
    baseUrl,
    route: routePath ? { path: routePath } : undefined,
    headers: { "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile", "x-forwarded-for": "1.2.3.4" },
    user,
  };
  const res = { statusCode: status, locals: { errorMessage: status >= 500 ? "boom" : undefined }, on: (e, fn) => (handlers[e] = fn) };
  trafficTracker(req, res, () => {});
  handlers.finish();
}

describe("systemTelemetry", () => {
  beforeEach(() => pending.clear());

  test("aggregates requests per route, app, status and IP with error classes", () => {
    fakeRequest();
    fakeRequest({ status: 404 });
    fakeRequest({ status: 500, user: { id: "u1", role: "seller" } });

    const entries = [...pending].map(([id, s]) => [id.split("|").slice(1).join("|"), s]);
    const get = (k) => entries.find(([key]) => key === k)?.[1];
    expect(get("total|all")).toMatchObject({ count: 3, err4: 1, err5: 1 });
    expect(get("route|GET /api/orders/:id").count).toBe(3);
    expect(get("app|seller").count).toBe(1);
    expect(get("app|public").count).toBe(2);
    expect(get("status|500").err5).toBe(1);
    expect(get("ip|1.2.3.4").count).toBe(3);
    expect(get("ua|Mobile · Chrome").count).toBe(3);

    const live = getLiveTraffic();
    expect(live.series).toHaveLength(60);
    expect(live.series.at(-1).count).toBeGreaterThanOrEqual(3);
    expect(live.recentErrors[0]).toMatchObject({ status: 500, path: "/api/orders/abc", message: "boom" });
  });

  test("unmatched routes collapse to one key instead of one per URL", () => {
    fakeRequest({ url: "/api/nope/123", routePath: null });
    fakeRequest({ url: "/api/nope/456", routePath: null });
    const keys = [...pending.keys()].filter((k) => k.includes("|route|"));
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/GET \(unmatched\)$/);
  });

  test("flush writes hourly $inc upserts with a shorter TTL for IP buckets", async () => {
    Object.defineProperty(mongoose.connection, "readyState", { value: 1, configurable: true });
    fakeRequest();
    await flushTelemetry();
    expect(pending.size).toBe(0);
    const ops = bulkWrite.mock.calls.at(-1)[0];
    const ip = ops.find((o) => o.updateOne.filter.kind === "ip").updateOne;
    const route = ops.find((o) => o.updateOne.filter.kind === "route").updateOne;
    expect(ip.update.$inc.count).toBe(1);
    expect(ip.upsert).toBe(true);
    const hour = ip.filter.hour.getTime();
    expect(hour % 3_600_000).toBe(0);
    expect(ip.update.$setOnInsert.expireAt.getTime() - hour).toBe(7 * 86_400_000);
    expect(route.update.$setOnInsert.expireAt.getTime() - hour).toBe(90 * 86_400_000);
  });

  test("classifies outbound providers and user agents", () => {
    expect(providerOf({ url: "https://maps.googleapis.com/maps/api/geocode/json" })).toBe("google_maps:geocode");
    expect(providerOf({ url: "https://geocode.googleapis.com/v4/geocode/address/Indore" })).toBe("google_maps:geocode");
    expect(providerOf({ url: "/payments", baseURL: "https://api.razorpay.com/v1" })).toBe("razorpay");
    expect(providerOf({ url: "not a url" })).toBe("unknown");
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537 Edg/120").browser).toBe("Edge");
    expect(parseUserAgent("Googlebot/2.1").device).toBe("Bot");
    expect(parseUserAgent("")).toEqual({ device: "Unknown", browser: "Unknown" });
  });
});

describe("browser Google Maps usage reports", () => {
  beforeEach(() => pending.clear());

  test("records known APIs, caps counts and ignores junk", () => {
    const n = recordBrowserMapsUsage({ map_load: 3, places_autocomplete: 9999, evil: 50, geocode: -2, directions: 1.5 });
    expect(n).toBe(503);
    const get = (api) => [...pending].find(([id]) => id.endsWith(`|outbound|google_maps_browser:${api}`))?.[1];
    expect(get("map_load")).toMatchObject({ count: 3, err4: 0, err5: 0 });
    expect(get("places_autocomplete").count).toBe(500);
    expect(get("geocode")).toBeUndefined();
    expect(get("directions")).toBeUndefined();
    expect([...pending.keys()].some((k) => k.includes("evil"))).toBe(false);
    expect(recordBrowserMapsUsage(null)).toBe(0);
    expect(recordBrowserMapsUsage([1, 2])).toBe(0);
  });
});
