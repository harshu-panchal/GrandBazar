import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { jest } from "@jest/globals";

// Set JWT secret for test tokens
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-key";

const mockSellerFindById = jest.fn();
const mockStoreFindById = jest.fn();
const mockLoginActivityFindOne = jest.fn();

jest.unstable_mockModule("../app/models/seller.js", () => ({
  default: {
    findById: mockSellerFindById,
    findOne: jest.fn(),
  },
}));
jest.unstable_mockModule("../app/models/store.js", () => ({
  default: {
    findById: mockStoreFindById,
    findOne: jest.fn(),
  },
}));
jest.unstable_mockModule("../app/models/loginActivity.js", () => ({
  default: {
    findOne: mockLoginActivityFindOne,
  },
}));

// Import real routers AFTER mocking auth DB models
const { default: sellerRoutes } = await import("../app/routes/sellerAuth.js");
const { default: productRoutes } = await import("../app/routes/productRoutes.js");
const { default: orderRoutes } = await import("../app/routes/orderRoutes.js");
const { default: complaintRoutes } = await import("../app/routes/complaintRoutes.js");
const { default: settlementRoutes } = await import("../app/routes/settlementRoutes.js");
const { default: rewardRoutes } = await import("../app/modules/rewards/reward.routes.js");
const { checkSubSellerPermission } = await import("../app/middleware/authMiddleware.js");
const { SELLER_PERMISSION_MODULES } = await import("../app/constants/sellerPermissions.js");

const app = express();
app.use(express.json());
app.use("/api/seller", sellerRoutes);
app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/complaints", complaintRoutes);
app.use("/api/settlements", settlementRoutes);
app.use("/api/rewards", rewardRoutes);

function makeStaffToken(permissions) {
  return jwt.sign(
    {
      id: "store-1",
      role: "seller",
      subSellerId: "staff-1",
      accountType: "staff",
      accountId: "store-1",
      activeStoreId: "store-1",
      allowedPermissions: permissions,
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

describe("Remaining QA Cases — Seller App (14 Staff Permissions *:read Guards)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLoginActivityFindOne.mockResolvedValue(null);
    mockSellerFindById.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: "staff-1",
          accountType: "staff",
          isActive: true,
          isVerified: true,
          applicationStatus: "approved",
          permissions: [],
        }),
      }),
    });
    mockStoreFindById.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: "store-1",
          isActive: true,
          isVerified: true,
          applicationStatus: "approved",
        }),
      }),
    });
  });

  // Verify middleware directly for all 14 modules: :read allows read, blocks write (403)
  test.each(SELLER_PERMISSION_MODULES.map((m) => m.id))(
    "[sno 163-176] checkSubSellerPermission('%s', 'write') blocks staff with only ':read'",
    async (mod) => {
      mockSellerFindById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            _id: "staff-1",
            accountType: "staff",
            isActive: true,
            permissions: [`${mod}:read`],
          }),
        }),
      });
      const req = {
        user: {
          id: "store-1",
          role: "seller",
          subSellerId: "staff-1",
          accountType: "staff",
          allowedPermissions: [`${mod}:read`],
        },
      };
      const res = {
        statusCode: 200,
        body: null,
        status(c) { this.statusCode = c; return this; },
        json(d) { this.body = d; return this; },
      };
      const next = jest.fn();
      await checkSubSellerPermission(mod, "write")(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
    }
  );

  test("[sno 163] storefront:read blocks PUT /api/seller/storefront-layout/draft with 403", async () => {
    const token = makeStaffToken(["storefront:read"]);
    const res = await request(app)
      .put("/api/seller/storefront-layout/draft")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 164] products:read blocks POST /api/products with 403", async () => {
    const token = makeStaffToken(["products:read"]);
    const res = await request(app)
      .post("/api/products")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 165] inventory:read blocks POST /api/products/adjust-stock with 403", async () => {
    const token = makeStaffToken(["inventory:read"]);
    const res = await request(app)
      .post("/api/products/adjust-stock")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 166] orders:read blocks PUT /api/orders/status/507f1f77bcf86cd799439011 with 403", async () => {
    const token = makeStaffToken(["orders:read"]);
    const res = await request(app)
      .put("/api/orders/status/507f1f77bcf86cd799439011")
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "confirmed" });
    expect(res.status).toBe(403);
  });

  test("[sno 167] returns:read blocks PUT /api/orders/returns/507f1f77bcf86cd799439011/approve with 403", async () => {
    const token = makeStaffToken(["returns:read"]);
    const res = await request(app)
      .put("/api/orders/returns/507f1f77bcf86cd799439011/approve")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 168] tracking:read blocks PUT /api/orders/507f1f77bcf86cd799439011/logistics/self with 403", async () => {
    const token = makeStaffToken(["tracking:read"]);
    const res = await request(app)
      .put("/api/orders/507f1f77bcf86cd799439011/logistics/self")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 169] scheduling:read blocks PUT /api/orders/delivery-policy with 403", async () => {
    const token = makeStaffToken(["scheduling:read"]);
    const res = await request(app)
      .put("/api/orders/delivery-policy")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 170] campaigns:read blocks POST /api/orders/campaigns with 403", async () => {
    const token = makeStaffToken(["campaigns:read"]);
    const res = await request(app)
      .post("/api/orders/campaigns")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 171] adjustments:read blocks PUT /api/orders/507f1f77bcf86cd799439011/adjust with 403", async () => {
    const token = makeStaffToken(["adjustments:read"]);
    const res = await request(app)
      .put("/api/orders/507f1f77bcf86cd799439011/adjust")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 172] disputes:read blocks POST /api/complaints/507f1f77bcf86cd799439011/seller-decision with 403", async () => {
    const token = makeStaffToken(["disputes:read"]);
    const res = await request(app)
      .post("/api/complaints/507f1f77bcf86cd799439011/seller-decision")
      .set("Authorization", `Bearer ${token}`)
      .send({ decision: "approve" });
    expect(res.status).toBe(403);
  });

  test("[sno 173] coupons:read blocks POST /api/seller/coupons with 403", async () => {
    const token = makeStaffToken(["coupons:read"]);
    const res = await request(app)
      .post("/api/seller/coupons")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 174] rewards:read blocks POST /api/rewards/seller/campaigns with 403", async () => {
    const token = makeStaffToken(["rewards:read"]);
    const res = await request(app)
      .post("/api/rewards/seller/campaigns")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
  });

  test("[sno 176] withdrawals:read blocks POST /api/seller/request-withdrawal with 403", async () => {
    const token = makeStaffToken(["withdrawals:read"]);
    const res = await request(app)
      .post("/api/seller/request-withdrawal")
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 100 });
    expect(res.status).toBe(403);
  });
});
