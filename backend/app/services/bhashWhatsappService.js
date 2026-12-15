import axios from "axios";
import { toIndianNumber } from "../utils/smsHelpers.js";
import { useMockOtpEnabled } from "../utils/otp.js";

// BHASHSMS_TPL_* hold the templateCode (e.g. TEMPLATE001) that BhashSMS assigns
// to each approved template (app.bhashsms.com -> Templates, or the List Templates API).
// Template body text + variables are in backend/docs/WHATSAPP_TEMPLATES.md.
const templates = () => ({
  payLink: process.env.BHASHSMS_TPL_PAY_LINK,
  tracking: process.env.BHASHSMS_TPL_TRACKING,
  riderTask: process.env.BHASHSMS_TPL_RIDER_TASK,
  invoice: process.env.BHASHSMS_TPL_INVOICE,
});

// Docs: https://developer.bhashsms.com/ (apiKey -> 10-min accessToken -> Bearer).
const baseUrl = () => process.env.BHASHSMS_API_URL || "https://apiv2.bhashsms.com";
const timeout = () => parseInt(process.env.BHASHSMS_TIMEOUT_MS || "10000", 10);

// shortcut: token cached per process, fine for one backend instance; re-auth is cheap if several run.
let token = { value: "", expiresAt: 0 };
async function getToken(force) {
  if (!force && token.value && Date.now() < token.expiresAt) return token.value;
  const { data } = await axios.post(
    `${baseUrl()}/auth/v1/appAuthenticate`,
    { apiKey: process.env.BHASHSMS_API_KEY },
    { timeout: timeout() },
  );
  const accessToken = data?.content?.accessToken;
  if (!accessToken) throw new Error(data?.message || "BhashSMS auth failed");
  token = { value: accessToken, expiresAt: Date.now() + 9 * 60 * 1000 }; // token lives 10 min
  return accessToken;
}

// Returns the provider's JSON; throws on HTTP errors. Retries once on 401 with a fresh token.
async function postToBhash({ phone, templateCode, params, header }) {
  const body = {
    businessCode: process.env.BHASHSMS_BUSINESS_CODE,
    templateCode,
    mobileNumbers: phone,
    values: params.map((value, i) => ({ variable: String(i + 1), value })),
    ...(header ? { header } : {}), // media templates: { type: "DOCUMENT", value: <public url> }
  };
  const send = async (force) =>
    (await axios.post(`${baseUrl()}/customer/api/v1/campaign/sendMessage`, body, {
      headers: { Authorization: `Bearer ${await getToken(force)}` },
      timeout: timeout(),
    })).data;
  try {
    return await send(false);
  } catch (err) {
    if (err.response?.status !== 401) throw err;
    return send(true);
  }
}

// Turns provider text into something an operator can act on.
export function mapWhatsappFailure(raw) {
  const text = String(raw || "");
  if (/not.{0,20}(whatsapp|registered|reachable)|invalid.{0,15}(number|phone|mobile)|opt.?out/i.test(text)) {
    return "This number doesn't seem to be reachable on WhatsApp. Please check it or try another number.";
  }
  if (/template/i.test(text)) return "The WhatsApp template isn't approved or doesn't match. Contact support.";
  if (/auth|credential|password|api.?key|balance|credit/i.test(text)) {
    return "WhatsApp service configuration/credit issue. Contact support.";
  }
  return `WhatsApp message could not be sent${text ? `: ${text.replace(/\s+/g, " ").trim().slice(0, 120)}` : ""}`;
}

/**
 * Never throws: returns { success, error?, mocked? } so callers can surface
 * the message without breaking order/assignment creation.
 */
export async function sendWhatsappTemplate({ phone, template, params, header }) {
  const to = toIndianNumber(phone);
  if (to.length !== 12) {
    return { success: false, error: "Enter a valid 10-digit mobile number for WhatsApp." };
  }
  const templateCode = templates()[template];
  const safeParams = params.map((p) => String(p ?? ""));

  if (useMockOtpEnabled()) {
    console.log(`[bhashWhatsapp] mock ${templateCode} -> ${to}: ${safeParams.join(" | ")}`);
    return { success: true, mocked: true };
  }
  if (!templateCode || !process.env.BHASHSMS_API_KEY || !process.env.BHASHSMS_BUSINESS_CODE) {
    return { success: false, error: "WhatsApp service is not configured. Contact support." };
  }

  try {
    const res = await postToBhash({ phone: to, templateCode, params: safeParams, header });
    if (res?.success !== true) return { success: false, error: mapWhatsappFailure(res?.message) };
    return { success: true, requestCode: res.content?.requestCode };
  } catch (err) {
    const d = err.response?.data;
    return { success: false, error: mapWhatsappFailure(d?.message || (d && JSON.stringify(d)) || err.message) };
  }
}

// Short ID customers see in the panels (shortOrderId, else last 8 chars of the long ORD- id).
export const displayOrderId = (order) =>
  String(order?.shortOrderId || order?.orderId || "").trim().slice(-8).toUpperCase();

export const sendPayLinkWhatsapp = ({ phone, name, orderId, amount, payLinkUrl }) =>
  sendWhatsappTemplate({ phone, template: "payLink", params: [name || "Customer", orderId, amount ?? "", payLinkUrl] });

export const sendTrackingWhatsapp = ({ phone, name, orderId, trackUrl }) =>
  sendWhatsappTemplate({ phone, template: "tracking", params: [name || "Customer", orderId, trackUrl] });

export const sendRiderTaskWhatsapp = ({ phone, name, taskType, orderId, taskUrl }) =>
  sendWhatsappTemplate({
    phone,
    template: "riderTask",
    params: [name, taskType === "return_pickup" ? "return pickup" : "delivery", orderId, taskUrl],
  });

// Template has a PDF document header; body: name, invoice number, order id, amount. pdfUrl must be publicly fetchable.
export const sendInvoiceWhatsapp = ({ phone, name, invoiceNumber, orderId, amount, pdfUrl }) =>
  sendWhatsappTemplate({
    phone,
    template: "invoice",
    params: [name || "Customer", invoiceNumber, orderId, amount ?? ""],
    header: { type: "DOCUMENT", value: pdfUrl },
  });
