import { jest } from "@jest/globals";

const mockOrderFindOneAndUpdate = jest.fn();
const mockOrderFindOne = jest.fn();
const mockDeliveryFindById = jest.fn();
const mockOrderOtpFindOne = jest.fn();

jest.unstable_mockModule("../app/models/order.js", () => ({
  default: {
    findOneAndUpdate: mockOrderFindOneAndUpdate,
    findOne: mockOrderFindOne,
  },
}));
jest.unstable_mockModule("../app/models/delivery.js", () => ({
  default: {
    findById: mockDeliveryFindById,
    findByIdAndUpdate: jest.fn(),
  },
}));
jest.unstable_mockModule("../app/models/orderOtp.js", () => ({
  default: {
    findOne: mockOrderOtpFindOne,
  },
}));

const { deliveryAcceptAtomic } = await import("../app/services/orderWorkflowService.js");
const { validateDeliveryOtp } = await import("../app/services/deliveryOtpService.js");
const { updateDeliveryProfile } = await import("../app/controller/deliveryAuthController.js");

function mockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.body = data;
    return res;
  };
  return res;
}

describe("Remaining QA Cases — Delivery App", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("[sno 179] oversized >10MB KYC upload limit check (default MEDIA_MAX_FILE_SIZE is 25MB)", () => {
    const maxBytes = Number(process.env.MEDIA_MAX_FILE_SIZE || 25 * 1024 * 1024);
    expect(maxBytes).toBeLessThanOrEqual(10 * 1024 * 1024);
  });

  test("[sno 180] pending/unverified rider blocked from going online", async () => {
    mockDeliveryFindById.mockResolvedValue({
      _id: "d1",
      isVerified: false,
      isOnline: false,
      save: jest.fn(),
    });
    const req = { user: { id: "d1" }, body: { isOnline: true } };
    const res = mockRes();
    await updateDeliveryProfile(req, res);
    expect(res.statusCode).toBe(403);
  });

  test("[sno 184] atomic order claim: first rider succeeds, second gets 409", async () => {
    const OID = "507f1f77bcf86cd799439011";
    const claimedOrder = {
      _id: OID,
      orderId: "ORD-1001",
      workflowStatus: "OUT_FOR_DELIVERY",
      deliveryBoy: "d1",
    };
    mockOrderFindOne.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: OID }),
      }),
    });
    mockOrderFindOneAndUpdate.mockResolvedValueOnce(claimedOrder);

    // Second rider loses atomic update, fallback findOne sees already assigned
    mockOrderFindOne.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: OID }),
      }),
    });
    mockOrderFindOneAndUpdate.mockResolvedValueOnce(null);
    mockOrderFindOne.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: OID,
          workflowStatus: "RIDER_ASSIGNED",
          deliveryBoy: "d1",
          deliverySearchExpiresAt: new Date(Date.now() + 60000),
        }),
      }),
    });

    const first = await deliveryAcceptAtomic({ orderId: OID, deliveryId: "d1" });
    expect(first._id).toBe(OID);

    await expect(deliveryAcceptAtomic({ orderId: OID, deliveryId: "d2" })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  test("[sno 577 & 578] blank or non-numeric delivery OTP rejected with INVALID_FORMAT", async () => {
    const OID = "507f1f77bcf86cd799439011";
    const blankRes = await validateDeliveryOtp({ orderId: OID, deliveryId: "d1", otp: "" });
    expect(blankRes.valid).toBe(false);
    const alphaRes = await validateDeliveryOtp({ orderId: OID, deliveryId: "d1", otp: "abcd" });
    expect(alphaRes.valid).toBe(false);
  });
});
