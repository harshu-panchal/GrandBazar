import express from "express";
import request from "supertest";
import { jest } from "@jest/globals";

const mockSettingFindOneAndUpdate = jest.fn();
const mockSettingFindOne = jest.fn();
const mockAdminFindById = jest.fn();
const mockAdminFindOne = jest.fn();
const mockLoginActivityUpdateMany = jest.fn();

jest.unstable_mockModule("../app/models/setting.js", () => ({
  default: {
    findOne: mockSettingFindOne,
    findOneAndUpdate: mockSettingFindOneAndUpdate,
  },
}));
jest.unstable_mockModule("../app/models/admin.js", () => ({
  default: {
    findById: mockAdminFindById,
    findOne: mockAdminFindOne,
    create: jest.fn(),
  },
}));
jest.unstable_mockModule("../app/models/loginActivity.js", () => ({
  default: { updateMany: mockLoginActivityUpdateMany },
}));
jest.unstable_mockModule("../app/services/cacheService.js", () => ({
  buildKey: jest.fn((k) => k),
  getOrSet: jest.fn((_, fn) => fn()),
  getTTL: jest.fn(() => 60),
  invalidate: jest.fn(),
}));

const { default: couponRoutes } = await import("../app/routes/couponRoutes.js");
const { default: orderRoutes } = await import("../app/routes/orderRoutes.js");
const { updateSettings } = await import("../app/controller/settingsController.js");
const { disableStaff, createStaff } = await import("../app/controller/admin/staffController.js");
const { createExpenseController } = await import("../app/controller/admin/expenseController.js");
const { broadcastNotification } = await import("../app/modules/notifications/notification.controller.js");
const { default: PreOrderCampaign } = await import("../app/models/preOrderCampaign.js");

function mockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (d) => { res.body = d; return res; };
  return res;
}

describe("Remaining QA Cases — Admin App", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("[sno 547] orderRoutes exposes NO DELETE /orders/:id endpoint (order deletion on refresh safety)", async () => {
    const app = express();
    app.use("/api/orders", orderRoutes);
    const res = await request(app).delete("/api/orders/507f1f77bcf86cd799439011");
    expect(res.status).toBe(404);
  });

  test("[sno 352/security] /api/coupons/admin/coupons requires authentication (blocks unauthenticated)", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/coupons", couponRoutes);
    const res = await request(app).post("/api/coupons/admin/coupons").send({ code: "HACK99" });
    expect([401, 403]).toContain(res.status);
  });

  test("[sno 361] updateSettings persists complaint.windowHours from AdminSettings", async () => {
    mockSettingFindOneAndUpdate.mockResolvedValue({ complaint: { windowHours: 48 } });
    const req = { body: { complaint: { windowHours: 48 } } };
    const res = mockRes();
    await updateSettings(req, res);
    expect(mockSettingFindOneAndUpdate).toHaveBeenCalled();
    const updatePayload = mockSettingFindOneAndUpdate.mock.calls[0][1];
    expect(updatePayload.$set["complaint.windowHours"]).toBe(48);
  });

  test("[sno 365] PreOrderCampaign supports 'paused' status", () => {
    const statusEnum = PreOrderCampaign.schema.path("status").enumValues;
    expect(statusEnum).toContain("paused");
  });

  test("[sno 592] SuperAdmin cannot disable their own admin account (400)", async () => {
    const req = {
      params: { id: "admin-self-1" },
      user: { id: "admin-self-1", role: "superadmin" },
    };
    const res = mockRes();
    await disableStaff(req, res);
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/own admin account/i);
  });

  test("[sno 593] createStaff blocks duplicate operator email with 409", async () => {
    mockAdminFindOne.mockResolvedValue({ _id: "existing-op", email: "op@zinto.in" });
    const req = {
      body: { name: "Op 2", email: "op@zinto.in", password: "Password123!", roleId: "507f1f77bcf86cd799439011" },
      user: { id: "super-1" },
    };
    const res = mockRes();
    await createStaff(req, res);
    expect(res.statusCode).toBe(409);
  });

  test("[sno 594] createExpenseController blocks 0 or negative expense amount (400)", async () => {
    const req = {
      body: { title: "Fuel", category: "logistics", amount: -50 },
      user: { id: "admin-1" },
    };
    const res = mockRes();
    await createExpenseController(req, res);
    expect(res.statusCode).toBe(400);
  });

  test("[sno 596] broadcastNotification blocks empty title or message (400)", async () => {
    const req = { body: { title: "", message: "" }, user: { id: "admin-1", role: "superadmin", scope: "admin" } };
    const res = mockRes();
    await broadcastNotification(req, res);
    expect(res.statusCode).toBe(400);
  });
});
