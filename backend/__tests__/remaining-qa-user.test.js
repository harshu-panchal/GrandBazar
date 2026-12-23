import { jest } from "@jest/globals";
import { validateSchema, sendLoginOtpSchema, sendSignupOtpSchema, sendLoginOtpEmailSchema } from "../app/validation/customerAuthValidation.js";
import { normalizePhoneNumber, isValidE164Phone } from "../app/utils/phone.js";

// Mock models/services for unit-level QA checks without touching live DB
const mockCouponFindOne = jest.fn();
const mockCouponFindById = jest.fn();
const mockCouponRedemptionCount = jest.fn();
const mockOrderCount = jest.fn();

jest.unstable_mockModule("../app/models/coupon.js", () => ({
  default: {
    findOne: mockCouponFindOne,
    findById: mockCouponFindById,
    find: jest.fn(),
  },
}));
jest.unstable_mockModule("../app/modules/rewards/models/couponRedemption.model.js", () => ({
  default: { countDocuments: mockCouponRedemptionCount },
}));
jest.unstable_mockModule("../app/models/order.js", () => ({
  default: {
    countDocuments: mockOrderCount,
    find: jest.fn(() => ({
      select: jest.fn(() => ({
        lean: jest.fn().mockResolvedValue([]),
      })),
    })),
  },
}));

const { applySingleCoupon } = await import("../app/services/couponApplicationService.js");

describe("Remaining QA Cases — User App", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCouponRedemptionCount.mockResolvedValue(0);
    mockOrderCount.mockResolvedValue(0);
  });

  test("[sno 2] short phone (<10 digits) fails Indian mobile validation", () => {
    const normalized = normalizePhoneNumber("98765");
    expect(isValidE164Phone(normalized)).toBe(false);
    expect(() => validateSchema(sendLoginOtpSchema, { phone: "12345" })).toThrow();
  });

  test("[sno 3] alphabets / special chars in phone rejected", () => {
    const normalized = normalizePhoneNumber("abc@#$123");
    expect(isValidE164Phone(normalized)).toBe(false);
  });

  test("[sno 9] invalid email format 'abc@' rejected by sendLoginOtpEmailSchema", () => {
    expect(() => validateSchema(sendLoginOtpEmailSchema, { email: "abc@" })).toThrow();
  });

  test("[sno 17] blank required fields rejected by sendSignupOtpSchema", () => {
    expect(() => validateSchema(sendSignupOtpSchema, { name: "   ", phone: "9876543210" })).toThrow();
    expect(() => validateSchema(sendSignupOtpSchema, { name: "Alice", phone: "" })).toThrow();
  });

  test("[sno 549] spaces in phone input normalize to valid E.164", () => {
    const normalized = normalizePhoneNumber("  98765 43210  ");
    expect(normalized).toBe("+919876543210");
    expect(isValidE164Phone(normalized)).toBe(true);
  });

  test("[sno 550] +91 9876543210 paste normalizes cleanly", () => {
    const normalized = normalizePhoneNumber("+91 9876543210");
    expect(normalized).toBe("+919876543210");
    expect(isValidE164Phone(normalized)).toBe(true);
  });

  test("[sno 61] apply flat discount coupon deducts exact flat rupee amount", async () => {
    mockCouponFindOne.mockResolvedValue({
      _id: "c1",
      code: "FLAT50",
      isActive: true,
      discountType: "fixed",
      discountValue: 50,
      minOrderAmount: 100,
    });
    const res = await applySingleCoupon({ code: "FLAT50", cartTotal: 300, customerId: "u1" });
    expect(res.discountAmount).toBe(50);
    expect(res.freeDelivery).toBe(false);
  });

  test("[sno 62] apply percentage coupon caps at maxDiscount", async () => {
    mockCouponFindOne.mockResolvedValue({
      _id: "c2",
      code: "SAVE20",
      isActive: true,
      discountType: "percentage",
      discountValue: 20,
      maxDiscount: 75,
      minOrderAmount: 100,
    });
    const res = await applySingleCoupon({ code: "SAVE20", cartTotal: 1000, customerId: "u1" });
    expect(res.discountAmount).toBe(75);
  });

  test("[sno 63] apply free delivery coupon sets freeDelivery=true", async () => {
    mockCouponFindOne.mockResolvedValue({
      _id: "c3",
      code: "FREEDEL",
      isActive: true,
      discountType: "free_delivery",
      discountValue: 0,
      minOrderAmount: 100,
    });
    const res = await applySingleCoupon({ code: "FREEDEL", cartTotal: 200, customerId: "u1" });
    expect(res.freeDelivery).toBe(true);
    expect(res.discountAmount).toBe(0);
  });

  test("[sno 66] min order value check rejects coupon below threshold", async () => {
    mockCouponFindOne.mockResolvedValue({
      _id: "c4",
      code: "MIN500",
      isActive: true,
      discountType: "fixed",
      discountValue: 50,
      minOrderValue: 500,
    });
    await expect(applySingleCoupon({ code: "MIN500", cartTotal: 250, customerId: "u1" })).rejects.toThrow(/Minimum order value/i);
  });

  test("[sno 60] coupon assigned to another customer is rejected on apply", async () => {
    mockCouponFindOne.mockResolvedValue({
      _id: "c5",
      code: "PRIV100",
      isActive: true,
      discountType: "fixed",
      discountValue: 100,
      metadata: { issuedToCustomerId: "other-user" },
    });
    await expect(applySingleCoupon({ code: "PRIV100", cartTotal: 500, customerId: "u1" })).rejects.toThrow(/not assigned/i);
  });

  test("[sno 565] oversized profile avatar >10MB limit check (default MEDIA_MAX_FILE_SIZE is 25MB)", () => {
    const maxBytes = Number(process.env.MEDIA_MAX_FILE_SIZE || 25 * 1024 * 1024);
    expect(maxBytes).toBeLessThanOrEqual(10 * 1024 * 1024);
  });
});
