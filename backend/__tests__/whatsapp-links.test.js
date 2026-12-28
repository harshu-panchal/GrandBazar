import { jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import { sendWhatsappTemplate, mapWhatsappFailure, displayOrderId, sendInvoiceWhatsapp } from "../app/services/bhashWhatsappService.js";
import { getPublicTracking, getPublicTrackingRoute, signOrderTrackingToken } from "../app/services/orderTrackingLinkService.js";
import { signPhoneOrderPayLinkToken, verifyPhoneOrderPayLinkToken } from "../app/services/paymentService.js";
import { verifyShort } from "../app/utils/shortToken.js";

describe("bhashWhatsappService", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret";
    process.env.USE_MOCK_OTP = "true";
  });

  test("rejects an invalid number with an actionable message", async () => {
    const res = await sendWhatsappTemplate({ phone: "123", template: "tracking", params: ["a"] });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/valid 10-digit/);
  });

  test("mock mode succeeds without calling the provider", async () => {
    const res = await sendWhatsappTemplate({ phone: "9876543210", template: "tracking", params: ["a", "b", "c"] });
    expect(res).toEqual({ success: true, mocked: true });
  });

  test("maps provider failures to operator messages", () => {
    expect(mapWhatsappFailure("Number not registered on whatsapp")).toMatch(/try another number/);
    expect(mapWhatsappFailure("template not found")).toMatch(/template/);
  });

  test("displayOrderId uses the short id shown in the panels, else the last 8 chars", () => {
    expect(displayOrderId({ shortOrderId: "w9g40thp", orderId: "ORD-01M9MKAMJERT325R9KY9RFR84R" })).toBe("W9G40THP");
    expect(displayOrderId({ orderId: "ORD-01M9MKAMJERT325R9KY9RFR84R" })).toBe("Y9RFR84R");
    expect(displayOrderId(null)).toBe("");
  });

  test("invoice message sends name, invoice no, short order id and amount in order", async () => {
    process.env.BHASHSMS_TPL_INVOICE = "TEMPLATE999";
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const res = await sendInvoiceWhatsapp({ phone: "9876543210", name: "Asha", invoiceNumber: "INV-2026-27-000001", orderId: "W9G40THP", amount: 149.6, pdfUrl: "https://x/y.pdf" });
    expect(res).toEqual({ success: true, mocked: true });
    expect(log.mock.calls[0][0]).toContain("TEMPLATE999 -> 919876543210: Asha | INV-2026-27-000001 | W9G40THP | 149.6");
    log.mockRestore();
  });

  test("tracking endpoint rejects tokens with another purpose", async () => {
    const payToken = jwt.sign({ orderId: "X", purpose: "phone_order_pay_link" }, "test-secret");
    await expect(getPublicTracking(payToken)).rejects.toMatchObject({ statusCode: 400 });
    await expect(getPublicTracking("garbage")).rejects.toMatchObject({ statusCode: 400 });
    await expect(getPublicTrackingRoute("garbage", { originLat: 26.9, originLng: 75.8 })).rejects.toMatchObject({ statusCode: 400 });
    expect(verifyShort("order_track", signOrderTrackingToken("ORD1")).toString()).toBe("ORD1");
  });
});

describe("compact link tokens", () => {
  const customerId = "69b1c3f005dee67375879af1";
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret";
  });

  test("pay link round-trips and is much shorter than a JWT", () => {
    const token = signPhoneOrderPayLinkToken({ orderRef: "ORD-01M9MM86YP3ZPTBHQ9THXDVEG8", customerId });
    expect(verifyPhoneOrderPayLinkToken(token)).toEqual({ orderRef: "ORD-01M9MM86YP3ZPTBHQ9THXDVEG8", customerId });
    expect(token.length).toBeLessThan(90);
  });

  test("pay link rejects tampering, other purposes and expiry", () => {
    const token = signPhoneOrderPayLinkToken({ orderRef: "ORD1", customerId });
    const flipped = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
    expect(() => verifyPhoneOrderPayLinkToken(flipped)).toThrow(/invalid/);
    expect(() => verifyPhoneOrderPayLinkToken(signOrderTrackingToken("ORD1"))).toThrow(/invalid/);
    jest.useFakeTimers().setSystemTime(Date.now() + 31 * 60 * 1000);
    expect(() => verifyPhoneOrderPayLinkToken(token)).toThrow(/expired/);
    jest.useRealTimers();
  });

  test("links sent before the compact format (JWTs) still verify", () => {
    const legacy = jwt.sign({ orderRef: "ORD1", customerId, purpose: "phone_order_pay_link" }, "test-secret", { expiresIn: "30m" });
    expect(verifyPhoneOrderPayLinkToken(legacy)).toEqual({ orderRef: "ORD1", customerId });
  });
});
