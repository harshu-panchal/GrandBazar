import { jest } from "@jest/globals";
import jwt from "jsonwebtoken";

const find = jest.fn(() => ({
  populate() { return this; }, sort() { return this; }, skip() { return this; },
  limit() { return this; }, lean: async () => [],
}));
const distinct = jest.fn(async () => ["6b1b147033fde6be50b059e1"]);
const findSession = jest.fn(() => ({ select: () => ({ lean: async () => { throw new Error("db timeout"); } }) }));
jest.unstable_mockModule("../app/models/operatorAuditLog.js", () => ({
  default: { find, countDocuments: async () => 0 },
}));
jest.unstable_mockModule("../app/models/order.js", () => ({ default: { distinct } }));
jest.unstable_mockModule("../app/models/loginActivity.js", () => ({ default: { findById: findSession } }));

const { listOperatorAuditLogs } = await import("../app/services/operatorAuditLogService.js");
const { verifyToken } = await import("../app/middleware/authMiddleware.js");

const call = async (token) => {
  const res = { status: jest.fn(function () { return this; }), json: jest.fn() };
  await verifyToken({ headers: { authorization: `Bearer ${token}` } }, res, jest.fn());
  return res.status.mock.calls[0][0];
};

test("audit log accepts the public order id", async () => {
  await listOperatorAuditLogs({ orderId: "ORD-01ABC" });
  expect(distinct).toHaveBeenCalledWith("_id", { orderId: "ORD-01ABC" });
  expect(find).toHaveBeenCalledWith({ orderId: { $in: ["6b1b147033fde6be50b059e1"] } });
});

test("a database failure is a 503, a bad token stays a 401", async () => {
  process.env.JWT_SECRET = "test-secret";
  jest.spyOn(console, "error").mockImplementation(() => {});
  expect(await call(jwt.sign({ id: "a", role: "seller", sid: "s" }, "test-secret"))).toBe(503);
  expect(await call("not-a-token")).toBe(401);
});
