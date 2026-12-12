import crypto from "crypto";

// Compact signed tokens for links sent over WhatsApp/SMS: base64url(body + 12-byte HMAC).
// ~1/4 the length of a JWT; the purpose is mixed into the MAC so tokens aren't interchangeable.
const MAC_BYTES = 12;
const mac = (purpose, body) =>
  crypto.createHmac("sha256", process.env.JWT_SECRET).update(purpose).update("\0").update(body).digest().subarray(0, MAC_BYTES);

export const signShort = (purpose, body) => Buffer.concat([body, mac(purpose, body)]).toString("base64url");

/** Returns the signed body Buffer, or null if the token isn't a valid compact token for this purpose. */
export function verifyShort(purpose, token) {
  const raw = Buffer.from(String(token || ""), "base64url");
  if (raw.length <= MAC_BYTES) return null;
  const body = raw.subarray(0, raw.length - MAC_BYTES);
  return crypto.timingSafeEqual(raw.subarray(body.length), mac(purpose, body)) ? body : null;
}
