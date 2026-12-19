import express from "express";
import request from "supertest";
import { createLoadShedder } from "../app/middleware/securityMiddlewares.js";

function buildApp(shedder) {
  const app = express();
  app.use(shedder);
  app.get("/health/ready", (req, res) => res.json({ ok: true }));
  app.get("/api/thing", (req, res) => res.json({ ok: true }));
  return app;
}

describe("loadShedder", () => {
  test("passes requests through when in-flight is below the cap", async () => {
    const app = buildApp(createLoadShedder({ getCount: () => 5, maxInFlight: 1000 }));
    const res = await request(app).get("/api/thing");
    expect(res.status).toBe(200);
  });

  test("sheds with 503 + Retry-After once in-flight reaches the cap", async () => {
    const app = buildApp(createLoadShedder({ getCount: () => 1000, maxInFlight: 1000 }));
    const res = await request(app).get("/api/thing");
    expect(res.status).toBe(503);
    expect(res.headers["retry-after"]).toBe("2");
    expect(res.body.result.code).toBe("SERVER_BUSY");
  });

  test("never sheds health checks, even when saturated", async () => {
    const app = buildApp(createLoadShedder({ getCount: () => 99999, maxInFlight: 1000 }));
    const res = await request(app).get("/health/ready");
    expect(res.status).toBe(200);
  });

  test("disabled when cap is 0", async () => {
    const app = buildApp(createLoadShedder({ getCount: () => 99999, maxInFlight: 0 }));
    const res = await request(app).get("/api/thing");
    expect(res.status).toBe(200);
  });
});
