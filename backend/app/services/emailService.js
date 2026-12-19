import nodemailer from "nodemailer";
import Setting from "../models/setting.js";
import { trackExternal } from "./systemTelemetry.js";

let transporter = null;

// Cache the configured platform name briefly so every email send doesn't hit
// the DB, while still staying in sync with admin-configured branding
// (Settings > General > App Name) instead of a hardcoded string.
let cachedAppName = null;
let cachedAppNameAt = 0;
const APP_NAME_CACHE_MS = 5 * 60 * 1000;

async function getAppName() {
  const now = Date.now();
  if (cachedAppName && now - cachedAppNameAt < APP_NAME_CACHE_MS) {
    return cachedAppName;
  }
  const fallback = String(process.env.APP_NAME || "Zinto").trim() || "Zinto";
  try {
    // Mongoose buffers queries indefinitely while disconnected rather than
    // rejecting, so a slow/absent DB connection must not be allowed to stall
    // every email send — race against a short timeout and fall back.
    const setting = await Promise.race([
      Setting.findOne({
        $or: [{ tenantId: null }, { tenantId: { $exists: false } }],
      })
        .select("appName")
        .lean(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("getAppName timed out")), 2000)),
    ]);
    cachedAppName = String(setting?.appName || fallback).trim() || fallback;
  } catch {
    cachedAppName = fallback;
  }
  cachedAppNameAt = now;
  return cachedAppName;
}

function getTransporter() {
  if (!transporter) {
    const host = process.env.SMTP_HOST || "smtp.gmail.com";
    const port = parseInt(process.env.SMTP_PORT || "587", 10);
    const user = process.env.SMTP_USER || process.env.EMAIL_FROM || process.env.MAIL_FROM || "";
    const pass = process.env.SMTP_PASS || process.env.EMAIL_PASSWORD || process.env.MAIL_PASSWORD || "";
    const secure = process.env.SMTP_SECURE === "true" || port === 465;

    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user && pass ? { user, pass } : undefined,
      tls: {
        rejectUnauthorized: false,
      },
    });
    const sendMail = transporter.sendMail.bind(transporter);
    transporter.sendMail = (options) => trackExternal("email", () => sendMail(options));
  }
  return transporter;
}

/**
 * Sends welcome email with credentials and portal link to a newly created/approved seller.
 * @param {Object} params
 * @param {String} params.email - Seller email
 * @param {String} params.name - Seller name
 * @param {String} [params.password] - Generated/set password (if newly created)
 * @param {String} [params.storeName] - Shop name
 * @returns {Promise<Object>}
 */
export async function sendVendorWelcomeEmail({ email, name, password, storeName }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  const appLink = process.env.SELLER_PORTAL_URL || process.env.FRONTEND_URL || "https://zinto.in/seller";

  const passwordBlock = password
    ? `<p><strong>Temporary Password:</strong> <code>${password}</code></p>
       <p><em>Please change your password after logging in for security.</em></p>`
    : `<p>Use your registered password to log in.</p>`;

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">Welcome to ${appName} Seller Network!</h2>
      <p>Hello <strong>${name}</strong>,</p>
      <p>Your seller account ${storeName ? `for <strong>${storeName}</strong>` : ''} has been created and approved on ${appName}.</p>
      <div style="background-color: #f8fafc; padding: 15px; border-radius: 6px; margin: 20px 0; border-left: 4px solid #2563eb;">
        <p style="margin: 0 0 8px 0;"><strong>Portal Login Email:</strong> ${email}</p>
        ${passwordBlock}
      </div>
      <p style="margin-top: 25px;">
        <a href="${appLink}" style="background-color: #2563eb; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
          Access Seller Dashboard
        </a>
      </p>
      <p style="color: #64748b; font-size: 12px; margin-top: 30px;">
        Or copy and paste this link into your browser: <br/>
        <a href="${appLink}" style="color: #2563eb;">${appLink}</a>
      </p>
    </div>
  `;

  try {
    const mailOptions = {
      from: `${appName} Platform <${fromEmail}>`,
      to: email,
      subject: `Welcome to ${appName} — Your Seller Credentials & Access Link`,
      html: htmlContent,
    };

    if (!process.env.SMTP_USER && !process.env.EMAIL_FROM) {
      console.log("[emailService] Mocking Vendor Email Dispatch (No SMTP Configured):", {
        to: email,
        subject: mailOptions.subject,
        password: password || "(already set)",
        portalLink: appLink,
      });
      return { success: true, mocked: true };
    }

    const info = await getTransporter().sendMail(mailOptions);
    console.log("[emailService] Vendor onboarding email sent:", info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send vendor onboarding email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Checks if real SMTP should be used for OTP dispatch.
 */
export function useRealEmailOTP() {
  return (
    String(process.env.USE_REAL_EMAIL_OTP || "false").toLowerCase() === "true" ||
    Boolean(process.env.SMTP_USER || process.env.EMAIL_FROM)
  );
}

function escapeEmailHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** Send an account-free, order-scoped delivery link to a temporary courier. */
export async function sendGuestCourierAssignmentEmail({
  email,
  name,
  orderId,
  taskType,
  accessToken,
}) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  const baseUrl = String(process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");
  // A fragment keeps the bearer token out of HTTP access logs and referrer headers.
  const taskUrl = `${baseUrl}/delivery/guest#token=${encodeURIComponent(accessToken)}`;
  const isReturn = taskType === "return_pickup";
  const subject = `${appName}: ${isReturn ? "return pickup" : "delivery"} task ${orderId}`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
      <h2 style="margin-top:0;color:#0f172a">${isReturn ? "Return pickup assigned" : "Delivery assigned"}</h2>
      <p>Hello <strong>${escapeEmailHtml(name)}</strong>,</p>
      <p>You have been assigned ${isReturn ? "a return pickup" : "an order delivery"} for <strong>${escapeEmailHtml(orderId)}</strong>.</p>
      <p><a href="${taskUrl}" style="display:inline-block;background:#ea580c;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700">Open delivery task</a></p>
      <p style="font-size:13px;color:#64748b">This private link remains valid while the task is active. It is revoked when the task is completed, cancelled, replaced, or when an administrator sends a replacement link. Do not forward it.</p>
    </div>`;

  if (!useRealEmailOTP()) {
    console.log(`[emailService] Mocking guest courier assignment email for ${email}: ${taskUrl}`);
    return { success: true, mocked: true };
  }

  try {
    const info = await getTransporter().sendMail({
      from: `${process.env.MAIL_FROM_NAME || appName} <${fromEmail}>`,
      to: email,
      subject,
      html,
      // Spam filters penalise HTML-only mail; a plain-text twin is standard for transactional mail.
      text: `Hello ${name},\n\nYou have been assigned ${isReturn ? "a return pickup" : "an order delivery"} for ${orderId}.\n\nOpen your delivery task: ${taskUrl}\n\nThis private link is valid while the task is active. Do not forward it.\n\n${appName}`,
      ...(process.env.SUPPORT_EMAIL ? { replyTo: process.env.SUPPORT_EMAIL } : {}),
    });
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send guest courier assignment email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Sends OTP email for password reset.
 */
export async function sendPasswordResetOtpEmail({ email, otp, name, role = "user" }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">Password Reset Verification Code</h2>
      <p>Hello ${name ? `<strong>${name}</strong>` : 'there'},</p>
      <p>You requested to reset your password on ${appName}. Use the following OTP code to complete your password reset:</p>
      <div style="background-color: #f1f5f9; padding: 15px; border-radius: 8px; font-size: 24px; font-weight: bold; letter-spacing: 4px; text-align: center; color: #1e293b; margin: 20px 0;">
        ${otp}
      </div>
      <p style="color: #64748b; font-size: 13px;">This code will expire in 5 minutes. If you did not request a password reset, please ignore this email.</p>
    </div>
  `;

  if (!useRealEmailOTP()) {
    console.log(`[emailService] Mocking Password Reset OTP for ${email}: ${otp}`);
    return { success: true, mocked: true };
  }

  try {
    const mailOptions = {
      from: `${appName} Platform <${fromEmail}>`,
      to: email,
      subject: `Your ${appName} Password Reset OTP: ${otp}`,
      html: htmlContent,
    };
    const info = await getTransporter().sendMail(mailOptions);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send OTP email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Sends the 2FA OTP required at login for Admin accounts whose role (or
 * the root superadmin) is flagged `requiresTwoFactor` — see
 * adminLoginTwoFactorService.js.
 */
export async function sendAdminLoginOtpEmail({ email, otp, name }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">Admin Login Verification Code</h2>
      <p>Hello ${name ? `<strong>${name}</strong>` : 'there'},</p>
      <p>Use the following code to finish signing in to ${appName}'s admin panel:</p>
      <div style="background-color: #f1f5f9; padding: 15px; border-radius: 8px; font-size: 24px; font-weight: bold; letter-spacing: 4px; text-align: center; color: #1e293b; margin: 20px 0;">
        ${otp}
      </div>
      <p style="color: #64748b; font-size: 13px;">This code will expire in 5 minutes. If you did not attempt to log in, please ignore this email.</p>
    </div>
  `;

  if (!useRealEmailOTP()) {
    console.log(`[emailService] Mocking Admin Login OTP for ${email}: ${otp}`);
    return { success: true, mocked: true };
  }

  try {
    const mailOptions = {
      from: `${appName} Platform <${fromEmail}>`,
      to: email,
      subject: `Your ${appName} admin login code: ${otp}`,
      html: htmlContent,
    };
    const info = await getTransporter().sendMail(mailOptions);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send admin login OTP email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Sends customer login OTP email (email-OTP login, replaces password login).
 */
export async function sendCustomerLoginOtpEmail({ email, otp, name, expiresInMinutes = 5 }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">Your Login Verification Code</h2>
      <p>Hello ${name ? `<strong>${name}</strong>` : 'there'},</p>
      <p>Use the following OTP code to log in to your ${appName} account:</p>
      <div style="background-color: #f1f5f9; padding: 15px; border-radius: 8px; font-size: 24px; font-weight: bold; letter-spacing: 4px; text-align: center; color: #1e293b; margin: 20px 0;">
        ${otp}
      </div>
      <p style="color: #64748b; font-size: 13px;">This code will expire in ${expiresInMinutes} minutes. If you did not request this code, please ignore this email.</p>
    </div>
  `;

  if (!useRealEmailOTP()) {
    console.log(`[emailService] Mocking Customer Login OTP for ${email}: ${otp}`);
    return { success: true, mocked: true };
  }

  try {
    const mailOptions = {
      from: `${appName} Platform <${fromEmail}>`,
      to: email,
      subject: `Your ${appName} Login OTP: ${otp}`,
      html: htmlContent,
    };
    const info = await getTransporter().sendMail(mailOptions);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send customer login OTP email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Sends a pay-by-link email for an admin-placed phone order.
 */
export async function sendOrderPaymentLinkEmail({ email, name, orderId, amount, payLinkUrl, expiresAt }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  const expiresText = expiresAt
    ? new Date(expiresAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : null;

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">Complete Your Order Payment</h2>
      <p>Hello ${name ? `<strong>${name}</strong>` : 'there'},</p>
      <p>Your order${orderId ? ` <strong>${orderId}</strong>` : ''} placed with ${appName} is ready for payment${amount != null ? ` of <strong>Rs.${amount}</strong>` : ''}.</p>
      <p style="margin-top: 25px;">
        <a href="${payLinkUrl}" style="background-color: #2563eb; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
          Pay Now
        </a>
      </p>
      ${expiresText ? `<p style="color: #64748b; font-size: 13px;">This link expires on ${expiresText}.</p>` : ''}
    </div>
  `;

  if (!useRealEmailOTP()) {
    console.log(`[emailService] Mocking order payment link email for ${email}: ${payLinkUrl}`);
    return { success: true, mocked: true };
  }

  try {
    const mailOptions = {
      from: `${appName} Platform <${fromEmail}>`,
      to: email,
      subject: `Complete your ${appName} order payment`,
      html: htmlContent,
    };
    const info = await getTransporter().sendMail(mailOptions);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send order payment link email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Sends welcome email to newly created admin staff member (accountant/assistant).
 */
export async function sendStaffWelcomeEmail({ email, name, password, role }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  const appLink = process.env.ADMIN_PORTAL_URL || process.env.FRONTEND_URL || "https://zinto.in/admin";

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">Welcome to ${appName} Admin Team!</h2>
      <p>Hello <strong>${name}</strong>,</p>
      <p>Your administrative staff account (${role}) has been created on ${appName}.</p>
      <div style="background-color: #f8fafc; padding: 15px; border-radius: 6px; margin: 20px 0; border-left: 4px solid #2563eb;">
        <p style="margin: 0 0 8px 0;"><strong>Admin Login Email:</strong> ${email}</p>
        <p style="margin: 0 0 8px 0;"><strong>Role:</strong> ${role}</p>
        <p style="margin: 0;"><strong>Temporary Password:</strong> <code>${password}</code></p>
      </div>
      <p style="margin-top: 25px;">
        <a href="${appLink}" style="background-color: #2563eb; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
          Access Admin Dashboard
        </a>
      </p>
    </div>
  `;

  if (!useRealEmailOTP()) {
    console.log(`[emailService] Mocking Staff Email Dispatch for ${email}`);
    return { success: true, mocked: true };
  }

  try {
    const mailOptions = {
      from: `${appName} Admin Platform <${fromEmail}>`,
      to: email,
      subject: `Welcome to ${appName} Admin Team — Credentials & Access`,
      html: htmlContent,
    };
    const info = await getTransporter().sendMail(mailOptions);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send staff welcome email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Sends seller signup / verification OTP email.
 */
export async function sendSellerVerificationOtpEmail({ email, otp, name }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">Seller Verification OTP</h2>
      <p>Hello ${name ? `<strong>${name}</strong>` : 'there'},</p>
      <p>Thank you for registering on ${appName} Seller Portal. Your verification OTP code is:</p>
      <div style="background-color: #f1f5f9; padding: 15px; border-radius: 8px; font-size: 24px; font-weight: bold; letter-spacing: 4px; text-align: center; color: #1e293b; margin: 20px 0;">
        ${otp}
      </div>
      <p style="color: #64748b; font-size: 13px;">This code will expire in 5 minutes.</p>
    </div>
  `;

  if (!useRealEmailOTP()) {
    console.log(`[emailService] Mocking Seller Verification OTP for ${email}: ${otp}`);
    return { success: true, mocked: true };
  }

  try {
    const mailOptions = {
      from: `${appName} Seller Network <${fromEmail}>`,
      to: email,
      subject: `${appName} Seller Verification OTP: ${otp}`,
      html: htmlContent,
    };
    const info = await getTransporter().sendMail(mailOptions);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send seller verification OTP email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Sends a pre-application invite to a prospective seller — before any
 * Seller account exists. Distinct from sendVendorWelcomeEmail, which is the
 * post-approval credentials email.
 */
export async function sendSellerInviteEmail({ email, inviteLink }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">You're invited to sell on ${appName}</h2>
      <p>Hello,</p>
      <p>The ${appName} team would like to invite you to become a seller on our platform. Click below to start your application — it only takes a few minutes.</p>
      <p style="margin-top: 25px;">
        <a href="${inviteLink}" style="background-color: #2563eb; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
          Start Your Application
        </a>
      </p>
      <p style="color: #64748b; font-size: 12px; margin-top: 30px;">
        Or copy and paste this link into your browser: <br/>
        <a href="${inviteLink}" style="color: #2563eb;">${inviteLink}</a>
      </p>
      <p style="color: #94a3b8; font-size: 11px; margin-top: 20px;">This invite link expires in 14 days.</p>
    </div>
  `;

  try {
    const mailOptions = {
      from: `${appName} Platform <${fromEmail}>`,
      to: email,
      subject: `You're invited to sell on ${appName}`,
      html: htmlContent,
    };

    if (!process.env.SMTP_USER && !process.env.EMAIL_FROM && !process.env.MAIL_FROM) {
      console.log("[emailService] Mocking Seller Invite Email Dispatch (No SMTP Configured):", {
        to: email,
        inviteLink,
      });
      return { success: true, mocked: true };
    }

    const info = await getTransporter().sendMail(mailOptions);
    console.log("[emailService] Seller invite email sent:", info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send seller invite email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Sends welcome email to sub-seller staff / assistant member.
 */
export async function sendSellerStaffWelcomeEmail({ email, name, password, storeName, roleTitle }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  const appLink = process.env.SELLER_PORTAL_URL || process.env.FRONTEND_URL || "https://zinto.in/seller";

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">Welcome to ${storeName || `${appName} Seller`} Team!</h2>
      <p>Hello <strong>${name}</strong>,</p>
      <p>You have been added as a team member (${roleTitle || 'Assistant'}) for <strong>${storeName || 'Store'}</strong>.</p>
      <div style="background-color: #f8fafc; padding: 15px; border-radius: 6px; margin: 20px 0; border-left: 4px solid #2563eb;">
        <p style="margin: 0 0 8px 0;"><strong>Login Email:</strong> ${email}</p>
        <p style="margin: 0;"><strong>Temporary Password:</strong> <code>${password}</code></p>
      </div>
      <p style="margin-top: 25px;">
        <a href="${appLink}" style="background-color: #2563eb; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
          Access Seller Dashboard
        </a>
      </p>
    </div>
  `;

  if (!useRealEmailOTP()) {
    console.log(`[emailService] Mocking Seller Staff Welcome Email for ${email}`);
    return { success: true, mocked: true };
  }

  try {
    const mailOptions = {
      from: `${appName} Seller Platform <${fromEmail}>`,
      to: email,
      subject: `Welcome to ${storeName || 'Store'} on ${appName} — Your Login Credentials`,
      html: htmlContent,
    };
    const info = await getTransporter().sendMail(mailOptions);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send seller staff welcome email:", error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Sends an email with apps links and seller registration form.
 */
export async function sendBecomeSellerLinksEmail({ email, name }) {
  const appName = await getAppName();
  const fromEmail = process.env.EMAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || "noreply@zinto.in";
  
  const playstoreLink = process.env.PLAYSTORE_LINK || "https://play.google.com/store/apps";
  const appstoreLink = process.env.APPSTORE_LINK || "https://apps.apple.com/";
  const sellerAuthUrl = process.env.SELLER_PORTAL_URL || process.env.FRONTEND_URL || "https://zinto.in/seller/auth";

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
      <h2 style="color: #2563eb; margin-top: 0;">Welcome to ${appName}! Ready to become a seller?</h2>
      <p>Hello ${name ? `<strong>${name}</strong>` : 'there'},</p>
      <p>Thank you for your interest in becoming a seller on ${appName}. Here are the links to get started:</p>
      
      <div style="background-color: #f8fafc; padding: 15px; border-radius: 6px; margin: 20px 0; border-left: 4px solid #2563eb;">
        <p style="margin: 0 0 12px 0;"><strong>1. Register on the Seller Portal:</strong></p>
        <a href="${sellerAuthUrl}" style="background-color: #2563eb; color: #ffffff; padding: 10px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
          Seller Registration Form
        </a>
      </div>

      <div style="background-color: #f8fafc; padding: 15px; border-radius: 6px; margin: 20px 0; border-left: 4px solid #10b981;">
        <p style="margin: 0 0 12px 0;"><strong>2. Download our Seller Apps:</strong></p>
        <p style="margin: 0 0 8px 0;"><a href="${playstoreLink}" style="color: #10b981; font-weight: bold; text-decoration: none;">Android (Google Play Store)</a></p>
        <p style="margin: 0;"><a href="${appstoreLink}" style="color: #10b981; font-weight: bold; text-decoration: none;">iOS (Apple App Store)</a></p>
      </div>

      <p style="color: #64748b; font-size: 13px;">If you have any questions, feel free to contact our support team.</p>
    </div>
  `;

  try {
    const mailOptions = {
      from: `${appName} Seller Network <${fromEmail}>`,
      to: email,
      subject: `Get Started as a Seller on ${appName}`,
      html: htmlContent,
    };
    
    if (!process.env.SMTP_USER && !process.env.EMAIL_FROM) {
      console.log("[emailService] Mocking Become Seller Email (No SMTP Configured) to:", email);
      return { success: true, mocked: true };
    }

    const info = await getTransporter().sendMail(mailOptions);
    console.log("[emailService] Become Seller email sent:", info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error("[emailService] Failed to send become seller email:", error.message);
    return { success: false, error: error.message };
  }
}
