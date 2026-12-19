import express from "express";
import request from "supertest";
import { cachePublicResponse, geoBucket } from "../app/middleware/responseCache.js";

// No Redis in the test env, so cacheService.get returns null (miss) and set is a no-op — enough to
// verify the bypass rules and that anonymous GETs are marked cacheable (MISS) while others pass through.
function buildApp() {
  const app = express();
  app.use(express.json());
  app.get("/api/products", cachePublicResponse(), (req, res) =>
    res.status(200).json({ success: true, result: [] }),
  );
  app.post("/api/products", cachePublicResponse(), (req, res) => res.status(200).json({ ok: true }));
  return app;
}

describe("geoBucket", () => {
  test("rounds nearby coordinates to the same ~5km bucket", () => {
    expect(geoBucket("22.7196")).toBe(geoBucket("22.7231")); // within 0.05deg
    expect(geoBucket("22.7196")).not.toBe(geoBucket("22.9000"));
  });
  test("passes non-numeric through as string", () => {
    expect(geoBucket("abc")).toBe("abc");
  });
});

describe("cachePublicResponse", () => {
  test("anonymous GET is marked cacheable (MISS) and served", async () => {
    const res = await request(buildApp()).get("/api/products?lat=22.7196&lng=75.8577");
    expect(res.status).toBe(200);
    expect(res.headers["x-cache"]).toBe("MISS");
  });

  test("GET with Authorization bypasses the cache entirely", async () => {
    const res = await request(buildApp())
      .get("/api/products?lat=22.7196&lng=75.8577")
      .set("Authorization", "Bearer x");
    expect(res.status).toBe(200);
    expect(res.headers["x-cache"]).toBeUndefined();
  });

  test("non-GET is never cached", async () => {
    const res = await request(buildApp()).post("/api/products").send({});
    expect(res.status).toBe(200);
    expect(res.headers["x-cache"]).toBeUndefined();
  });
});
