import Customer from "../models/customer.js";
import Seller from "../models/seller.js";
import Transaction from "../models/transaction.js";
import jwt from "jsonwebtoken";
import handleResponse from "../utils/helper.js";
import {
    issueCustomerOtp,
    sanitizeCustomer,
    verifyCustomerOtpCode,
} from "../services/otpAuthService.js";
import {
    sendCustomerLoginOtp,
    verifyCustomerLoginOtp,
} from "../services/customerEmailOtpService.js";
import {
    sendLoginOtpEmailSchema,
    sendLoginOtpSchema,
    sendSignupOtpSchema,
    validateSchema,
    verifyLoginOtpEmailSchema,
    verifyOtpSchema,
} from "../validation/customerAuthValidation.js";
import { sendBecomeSellerLinksEmail } from "../services/emailService.js";
import { recordLogin } from "../services/loginActivityService.js";

const generateToken = (customer, sid = null) =>
    jwt.sign(
        { id: customer._id, role: "customer", sid },
        process.env.JWT_SECRET,
        { expiresIn: "7d" }
    );

/* ===============================
   SIGNUP – Send OTP
================================ */
export const signupCustomer = async (req, res) => {
    try {
        const payload = validateSchema(sendSignupOtpSchema, req.body || {});

        await issueCustomerOtp({
            name: payload.name,
            rawPhone: payload.phone,
            email: payload.email,
            password: payload.password,
            flow: "signup",
            ipAddress: req.ip,
            agreedToTerms: Boolean(payload.agreedToTerms),
        });

        return handleResponse(res, 200, "If the number is eligible, OTP has been sent");
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   LOGIN – Send OTP
================================ */
export const loginCustomer = async (req, res) => {
    try {
        const payload = validateSchema(sendLoginOtpSchema, req.body || {});

        await issueCustomerOtp({
            rawPhone: payload.phone,
            flow: "login",
            ipAddress: req.ip,
        });

        return handleResponse(res, 200, "If the number is eligible, OTP has been sent");
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   LOGIN WITH EMAIL – Send OTP
================================ */
export const sendCustomerLoginOtpEmail = async (req, res) => {
    try {
        const payload = validateSchema(sendLoginOtpEmailSchema, req.body || {});
        const result = await sendCustomerLoginOtp({
            email: payload.email,
            ipAddress: req.ip,
        });
        return handleResponse(res, 200, "If the email is registered, OTP has been sent", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   LOGIN WITH EMAIL – Verify OTP
================================ */
export const verifyCustomerLoginOtpEmail = async (req, res) => {
    try {
        const payload = validateSchema(verifyLoginOtpEmailSchema, req.body || {});
        const customer = await verifyCustomerLoginOtp({
            email: payload.email,
            otp: payload.otp,
            ipAddress: req.ip,
        });

        if (customer.isActive === false) {
            return handleResponse(res, 403, "This account has been deleted. Please contact support.");
        }

        const sid = await recordLogin(customer, "Customer", req.ip, req.headers["user-agent"]).catch(() => null);
        const token = generateToken(customer, sid);

        return handleResponse(res, 200, "Login successful", {
            token,
            customer: sanitizeCustomer(customer),
        });
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   VERIFY OTP – Login / Signup
Back to standard logic
================================ */
export const verifyCustomerOTP = async (req, res) => {
    try {
        const payload = validateSchema(verifyOtpSchema, req.body || {});
        const customer = await verifyCustomerOtpCode({
            rawPhone: payload.phone,
            otp: payload.otp,
            ipAddress: req.ip,
        });

        if (customer.isActive === false) {
            return handleResponse(res, 403, "This account has been deleted. Please contact support.");
        }

        if (payload.referralCode) {
            const { attachReferralOnSignup } = await import("../modules/rewards/services/referralService.js");
            await attachReferralOnSignup({
                refereeId: customer._id,
                referralCode: payload.referralCode,
            }).catch(() => {});
        }

        const { ensureCustomerReferralCode } = await import("../modules/rewards/services/referralService.js");
        await ensureCustomerReferralCode(customer._id).catch(() => {});

        // Record active login session
        const sid = await recordLogin(customer, "Customer", req.ip, req.headers["user-agent"]);
        const token = generateToken(customer, sid);

        return handleResponse(
            res,
            200,
            "Login successful",
            {
                token,
                customer: sanitizeCustomer(customer),
            }
        );
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   GET PROFILE
================================ */
export const getCustomerProfile = async (req, res) => {
    try {
        const customer = await Customer.findById(req.user.id).lean();
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }
        return handleResponse(res, 200, "Profile fetched successfully", sanitizeCustomer(customer));
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   UPDATE PROFILE
================================ */
export const updateCustomerProfile = async (req, res) => {
    try {
        const { name, email, addresses, dateOfBirth, notificationsEnabled, profileImage } = req.body;

        const customer = await Customer.findById(req.user.id);
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }

        if (name) customer.name = name;
        if (email) {
            const normalizedEmail = String(email).trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
                return handleResponse(res, 400, "Please enter a valid email address");
            }
            if (normalizedEmail !== (customer.email || "").toLowerCase()) {
                const existing = await Customer.findOne({
                    email: normalizedEmail,
                    _id: { $ne: customer._id },
                });
                if (existing) {
                    return handleResponse(res, 409, "This email is already registered to another account.");
                }
            }
            customer.email = normalizedEmail;
        }
        if (addresses) customer.addresses = addresses;
        if (profileImage !== undefined) customer.profileImage = profileImage || null;
        if (notificationsEnabled !== undefined) {
            customer.notificationsEnabled = Boolean(notificationsEnabled);
        }
        if (dateOfBirth !== undefined) {
            if (dateOfBirth === null || dateOfBirth === "") {
                customer.dateOfBirth = null;
            } else {
                const parsed = new Date(dateOfBirth);
                if (Number.isNaN(parsed.getTime())) {
                    return handleResponse(res, 400, "Invalid date of birth");
                }
                if (parsed > new Date()) {
                    return handleResponse(res, 400, "Date of birth cannot be in the future");
                }
                customer.dateOfBirth = parsed;
            }
        }

        try {
            await customer.save();
        } catch (saveError) {
            if (saveError?.code === 11000 && saveError?.keyPattern?.email) {
                return handleResponse(res, 409, "This email is already registered to another account.");
            }
            throw saveError;
        }

        return handleResponse(res, 200, "Profile updated successfully", sanitizeCustomer(customer));
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   DELETE ACCOUNT (soft delete)
================================ */
export const deleteCustomerAccount = async (req, res) => {
    try {
        const customer = await Customer.findById(req.user.id);
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }

        // Soft delete: keep the document (orders/transactions still reference it)
        // but mark inactive so the account can no longer authenticate, mirroring
        // the isActive convention used for store deactivation elsewhere.
        customer.isActive = false;
        // Clear OTP throttling/lockout state so a later signup on this same
        // phone number (which reactivates this same document, see
        // otpAuthService.issueCustomerOtp) isn't blocked by a lock or
        // cooldown left over from before the account was deleted.
        customer.otpHash = undefined;
        customer.otpExpiresAt = undefined;
        customer.otpFailedAttempts = 0;
        customer.otpLockedUntil = null;
        customer.otpLastSentAt = null;
        customer.otpSessionVersion = (customer.otpSessionVersion || 0) + 1;
        await customer.save();

        return handleResponse(res, 200, "Account deleted successfully");
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   GET WALLET TRANSACTIONS
================================ */
export const getCustomerTransactions = async (req, res) => {
    try {
        const customerId = req.user.id;
        const { page = 1, limit = 50 } = req.query;
        const perPage = Math.min(100, Math.max(1, parseInt(limit, 10)));
        const skip = (Math.max(1, parseInt(page, 10)) - 1) * perPage;

        const query = {
            user: customerId,
            $or: [{ userModel: "User" }, { userModel: { $exists: false } }],
        };

        const [transactions, total] = await Promise.all([
            Transaction.find(query)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(perPage)
                .populate("order", "orderId")
                .lean(),
            Transaction.countDocuments(query),
        ]);

        const items = transactions.map((t) => {
            const isCredit =
                t.type === "Refund" ||
                t.type === "Incentive" ||
                t.type === "Bonus" ||
                Number(t.amount) > 0;

            let orderId = t.order?.orderId;
            if (!orderId && t.meta?.orderId) {
                orderId = typeof t.meta.orderId === "object" ? String(t.meta.orderId) : t.meta.orderId;
            }
            if (!orderId && typeof t.reference === "string") {
                if (t.reference.startsWith("REF-WALLET-")) {
                    orderId = t.reference.replace("REF-WALLET-", "");
                } else if (t.reference.startsWith("ADDITEMS-")) {
                    orderId = t.reference.replace("ADDITEMS-", "").split("-")[0];
                } else if (t.reference.startsWith("WLT-CHOUT-")) {
                    orderId = t.reference.replace("WLT-CHOUT-", "");
                }
            }

            let title = t.type;
            if (t.type === "Refund") {
                title = t.meta?.type === "return_wallet"
                    ? "Return Refund"
                    : t.meta?.disputeId
                        ? "Dispute Refund"
                        : "Refund";
            } else if (t.type === "Order Payment") {
                title = "Order Payment";
            }

            return {
                _id: t._id,
                rawType: t.type,
                type: isCredit ? "credit" : "debit",
                title,
                amount: Math.abs(t.amount),
                date: t.createdAt || t.date,
                reference: t.reference,
                orderId: orderId || null,
            };
        });

        return handleResponse(res, 200, "Transactions fetched", {
            items,
            total,
            page: parseInt(page, 10),
            totalPages: Math.ceil(total / perPage) || 1,
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   BECOME SELLER LEAD
================================ */
export const requestBecomeSeller = async (req, res) => {
    try {
        const { name, email, phone, category } = req.body || {};
        if (!email) {
            return handleResponse(res, 400, "Email is required");
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const normalizedPhone = String(phone || "").trim();
        // Same check/message convention as the real signup flow
        // (sellerAuthController.js's signupSeller) — this is just a friendlier,
        // earlier catch for someone re-submitting the lead form with an
        // email/phone that's already a registered seller account.
        const existingAccount = await Seller.findOne({
            $or: [
                { email: normalizedEmail },
                ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
            ],
        });
        if (existingAccount) {
            const matchedField =
                existingAccount.email === normalizedEmail ? "email" : "phone";
            return handleResponse(
                res,
                400,
                `A seller account already exists with this ${matchedField}. Please register with a new email or phone number.`,
            );
        }

        const result = await sendBecomeSellerLinksEmail({ email: String(email).trim(), name });
        if (!result.success && !result.mocked) {
             return handleResponse(res, 500, "Failed to send email");
        }

        return handleResponse(res, 200, "App links and registration details have been sent to your email!");
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};
