import { getClientIp } from "../app/middleware/rateLimiter.js";

// Fix: the limiter must not trust the client-supplied X-Forwarded-For first hop (spoofable).
// Nginx overwrites X-Real-IP with the real peer address, so that is the trusted identity.
describe("getClientIp", () => {
  test("uses X-Real-IP (set by nginx) over a spoofed X-Forwarded-For", () => {
    const req = {
      headers: { "x-real-ip": "11.11.11.11", "x-forwarded-for": "1.2.3.4" },
      ip: "127.0.0.1",
    };
    expect(getClientIp(req)).toBe("11.11.11.11");
  });

  test("ignores a spoofed X-Forwarded-For when no X-Real-IP, falling back to req.ip", () => {
    const req = { headers: { "x-forwarded-for": "1.2.3.4" }, ip: "9.9.9.9" };
    expect(getClientIp(req)).toBe("9.9.9.9");
  });

  test("two requests differing only in spoofed X-Forwarded-For share one identity", () => {
    const base = { headers: { "x-real-ip": "203.0.0.1" }, ip: "127.0.0.1" };
    const a = getClientIp({ ...base, headers: { ...base.headers, "x-forwarded-for": "1.1.1.1" } });
    const b = getClientIp({ ...base, headers: { ...base.headers, "x-forwarded-for": "2.2.2.2" } });
    expect(a).toBe(b);
  });
});
