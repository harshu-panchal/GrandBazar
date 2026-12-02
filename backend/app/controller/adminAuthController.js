import Admin from "../models/admin.js";
import jwt from "jsonwebtoken";
import handleResponse from "../utils/helper.js";
import {
  bootstrapAdminSchema,
  loginAdminSchema,
  forgotPasswordSendOtpSchema,
  forgotPasswordVerifyOtpSchema,
  forgotPasswordResetSchema,
  validateSchema,
} from "../validation/adminAuthValidation.js";
import { recordLogin } from "../services/loginActivityService.js";
import {
  sendPasswordResetOtp,
  verifyPasswordResetOtp,
  resetPasswordWithToken,
} from "../services/passwordResetService.js";
import {
  adminRequiresTwoFactor,
  sendLoginOtp,
  verifyLoginOtp,
} from "../services/adminLoginTwoFactorService.js";

const PUBLIC_ADMIN_SIGNUP_ENABLED = () =>
  process.env.ENABLE_PUBLIC_ADMIN_SIGNUP === "true";

function sanitizeAdmin(adminDoc) {
  const admin = adminDoc?.toObject ? adminDoc.toObject() : { ...(adminDoc || {}) };
  delete admin.password;
  delete admin.__v;
  return admin;
}

const generateToken = (admin, sessionId) =>
  jwt.sign(
    // `scope: "admin"` identifies this JWT as issued by the admin portal
    // regardless of the (now dynamic) role name. Middleware uses it to grant
    // admin-area access to any custom role we haven't seen before.
    // `allowedPermissions`/`customRoleId` must travel in the token itself —
    // verifyToken never re-fetches the Admin doc, so checkAdminPermission()
    // can only see what was signed in here.
    // `sid` ties this token to its LoginActivity row so "Force Terminate
    // Session" in Active Sessions can actually invalidate it (verifyToken
    // checks the row's status) instead of just relabeling a log entry.
    {
      id: admin._id,
      role: admin.role || "admin",
      scope: "admin",
      allowedPermissions: admin.allowedPermissions || [],
      requestOnlyPermissions: admin.requestOnlyPermissions || [],
      customRoleId: admin.customRoleId || null,
      moneyLimitPerOrder: admin.moneyLimitPerOrder ?? null,
      moneyLimitPerDay: admin.moneyLimitPerDay ?? null,
      cityScope: admin.cityScope || [],
      sid: sessionId || null,
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" },
  );

function readBootstrapSecret(req) {
  return String(
    req.headers["x-admin-bootstrap-secret"] ||
      req.body?.adminSecret ||
      "",
  ).trim();
}

export const bootstrapAdmin = async (req, res) => {
  try {
    const configuredSecret = String(process.env.ADMIN_BOOTSTRAP_SECRET || "").trim();
    if (!configuredSecret) {
      return handleResponse(res, 503, "Admin bootstrap is not configured");
    }

    const suppliedSecret = readBootstrapSecret(req);
    if (!suppliedSecret || suppliedSecret !== configuredSecret) {
      return handleResponse(res, 403, "Invalid admin bootstrap secret");
    }

    const existingCount = await Admin.countDocuments({});
    if (existingCount > 0) {
      return handleResponse(res, 409, "Admin bootstrap is disabled after initial setup");
    }

    const payload = validateSchema(bootstrapAdminSchema, req.body || {});
    const duplicate = await Admin.findOne({ email: payload.email }).lean();
    if (duplicate) {
      return handleResponse(res, 409, "Admin already exists");
    }

    const admin = await Admin.create({
      name: payload.name,
      email: payload.email,
      password: payload.password,
      role: "admin",
      isVerified: true,
    });

    // Record active login session
    const sessionId = await recordLogin(admin, "Admin", req.ip, req.headers["user-agent"]);
    const token = generateToken(admin, sessionId);

    return handleResponse(res, 201, "Admin bootstrapped successfully", {
      token,
      admin: sanitizeAdmin(admin),
    });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const signupAdmin = async (req, res) => {
  try {
    if (!PUBLIC_ADMIN_SIGNUP_ENABLED()) {
      return handleResponse(
        res,
        403,
        "Public admin signup is disabled. Use secure bootstrap flow.",
      );
    }

    const existingCount = await Admin.countDocuments({});
    if (existingCount > 0) {
      return handleResponse(res, 403, "Public admin signup is disabled after bootstrap");
    }

    const payload = validateSchema(bootstrapAdminSchema, req.body || {});
    const admin = await Admin.create({
      name: payload.name,
      email: payload.email,
      password: payload.password,
      role: "admin",
      isVerified: true,
    });

    // Record active login session
    const sessionId = await recordLogin(admin, "Admin", req.ip, req.headers["user-agent"]);
    const token = generateToken(admin, sessionId);

    return handleResponse(res, 201, "Admin registered successfully", {
      token,
      admin: sanitizeAdmin(admin),
    });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const loginAdmin = async (req, res) => {
  try {
    const payload = validateSchema(loginAdminSchema, req.body || {});

    const admin = await Admin.findOne({ email: payload.email }).select("+password");
    if (!admin) {
      return handleResponse(res, 401, "Invalid credentials");
    }

    const isMatch = await admin.comparePassword(payload.password);
    if (!isMatch) {
      return handleResponse(res, 401, "Invalid credentials");
    }

    if (await adminRequiresTwoFactor(admin)) {
      const { pendingToken, expiresInSeconds } = await sendLoginOtp(admin);
      return handleResponse(res, 200, "Verification code sent to your email", {
        twoFactorRequired: true,
        pendingToken,
        expiresInSeconds,
      });
    }

    admin.lastLogin = new Date();
    await admin.save();

    // Record active login session
    const sessionId = await recordLogin(admin, "Admin", req.ip, req.headers["user-agent"]);

    const token = generateToken(admin, sessionId);
    return handleResponse(res, 200, "Login successful", {
      token,
      admin: sanitizeAdmin(admin),
    });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const verifyAdminLoginOtp = async (req, res) => {
  try {
    const { pendingToken, otp } = req.body || {};
    const admin = await verifyLoginOtp(pendingToken, otp);

    admin.lastLogin = new Date();
    await admin.save();

    const sessionId = await recordLogin(admin, "Admin", req.ip, req.headers["user-agent"]);

    const token = generateToken(admin, sessionId);
    return handleResponse(res, 200, "Login successful", {
      token,
      admin: sanitizeAdmin(admin),
    });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const sendAdminForgotPasswordOtp = async (req, res) => {
  try {
    const payload = validateSchema(forgotPasswordSendOtpSchema, req.body || {});
    const result = await sendPasswordResetOtp({
      role: "admin",
      email: payload.email,
      ipAddress: req.ip,
    });
    return handleResponse(
      res,
      200,
      "If an account exists for this email, a reset code has been sent.",
      result,
    );
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const verifyAdminForgotPasswordOtp = async (req, res) => {
  try {
    const payload = validateSchema(forgotPasswordVerifyOtpSchema, req.body || {});
    const result = await verifyPasswordResetOtp({
      role: "admin",
      email: payload.email,
      otp: payload.otp,
      ipAddress: req.ip,
    });
    return handleResponse(res, 200, "OTP verified successfully", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const resetAdminPassword = async (req, res) => {
  try {
    const payload = validateSchema(forgotPasswordResetSchema, req.body || {});
    const result = await resetPasswordWithToken({
      role: "admin",
      resetToken: payload.resetToken,
      newPassword: payload.newPassword,
    });
    return handleResponse(res, 200, "Password reset successfully", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};
