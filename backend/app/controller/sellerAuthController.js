import Seller from "../models/seller.js";
import Store from "../models/store.js";
import Admin from "../models/admin.js";
import handleResponse from "../utils/helper.js";
import { emitNotificationEvent } from "../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";
import {
    issueSellerVerificationOtp,
    verifySellerOtpCode,
    verifySellerVerificationToken,
    describeSellerConflict,
} from "../services/sellerVerificationService.js";
import {
    sendPasswordResetOtp,
    verifyPasswordResetOtp,
    resetPasswordWithToken,
} from "../services/passwordResetService.js";
import { recordLogin } from "../services/loginActivityService.js";
import {
    generateSellerToken,
    isStoreApproved,
    loadOwnerStores,
    pickDefaultActiveStoreId,
} from "../services/storeService.js";
import {
    getOwnerAccountApplicationStatus,
    isOwnerAccountApproved,
} from "../services/sellerAccountService.js";
import { formatBusinessModelPayload } from "../services/sellerBusinessModelService.js";
import {
    validateSellerInviteToken,
    markSellerInviteUsed,
} from "../services/admin/sellerApplicationService.js";

async function getAdminIds() {
    const admins = await Admin.find().select("_id").lean();
    return (admins || []).map((a) => a?._id).filter(Boolean);
}

/* ===============================
   SELLER ADMIN SIGNUP (account only — shops added later)
================================ */
/** Public - lets the signup page pre-fill/lock the email for a valid invite. */
export const validateSellerInvite = async (req, res) => {
    try {
        const result = await validateSellerInviteToken(req.params.token);
        return handleResponse(res, 200, "Invite checked", result);
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

export const signupSeller = async (req, res) => {
    try {
        const {
            name,
            email,
            phone,
            password,
            emailVerificationToken,
            phoneVerificationToken,
            invite,
        } = req.body || {};

        if (!name || !email || !phone || !password) {
            return handleResponse(res, 400, "Name, email, phone, and password are required");
        }

        verifySellerVerificationToken({
            channel: "email",
            rawValue: email,
            token: emailVerificationToken,
        });
        verifySellerVerificationToken({
            channel: "phone",
            rawValue: phone,
            token: phoneVerificationToken,
        });

        const normalizedEmail = String(email).trim().toLowerCase();
        const normalizedPhone = String(phone).trim();
        const existingAccount = await Seller.findOne({
            $or: [{ email: normalizedEmail }, { phone: normalizedPhone }],
        });

        const canReapplyRejected =
            existingAccount &&
            existingAccount.applicationStatus === "rejected" &&
            existingAccount.accountType !== "staff" &&
            existingAccount.email === normalizedEmail &&
            existingAccount.phone === normalizedPhone;

        if (existingAccount && !canReapplyRejected) {
            return handleResponse(
                res,
                400,
                describeSellerConflict(existingAccount, normalizedEmail, normalizedPhone),
            );
        }

        let account;
        if (canReapplyRejected) {
            existingAccount.name = name;
            existingAccount.password = password;
            existingAccount.accountType = "owner";
            existingAccount.role = "seller";
            existingAccount.emailVerified = true;
            existingAccount.phoneVerified = true;
            existingAccount.isVerified = false;
            existingAccount.applicationStatus = "pending";
            existingAccount.isActive = true;
            existingAccount.rejectionReason = undefined;
            account = await existingAccount.save();
        } else {
            account = await Seller.create({
                name,
                email: normalizedEmail,
                phone: normalizedPhone,
                password,
                accountType: "owner",
                role: "seller",
                emailVerified: true,
                phoneVerified: true,
                isVerified: false,
                applicationStatus: "pending",
                isActive: true,
            });
        }

        // Best-effort — an invalid/expired/already-used invite token should
        // never block signup itself, it just loses the traceability link.
        if (invite) {
            try {
                await markSellerInviteUsed(invite, account._id);
            } catch {
                /* non-fatal */
            }
        }

        // Notify admins so a new seller application waiting for review isn't missed.
        getAdminIds()
            .then((adminIds) =>
                emitNotificationEvent(NOTIFICATION_EVENTS.NEW_SELLER_APPLICATION, {
                    sellerId: account._id,
                    sellerName: account.name,
                    adminIds,
                }),
            )
            .catch(() => {});

        const token = generateSellerToken({
            accountId: account._id,
            activeStoreId: null,
        });

        return handleResponse(res, 201, "Seller admin registration submitted for admin approval.", {
            token,
            seller: account,
            account,
            stores: [],
            activeStoreId: null,
            hasApprovedStore: false,
            isAccountApproved: false,
            accountApplicationStatus: "pending",
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

export const sendSellerSignupOtp = async (req, res) => {
    try {
        const { channel, email, phone, value } = req.body || {};
        const targetValue =
            channel === "email"
                ? email || value
                : channel === "phone"
                    ? phone || value
                    : value;

        const result = await issueSellerVerificationOtp({
            channel,
            rawValue: targetValue,
            ipAddress: req.ip,
        });

        return handleResponse(res, 200, "OTP sent successfully", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

export const verifySellerSignupOtp = async (req, res) => {
    try {
        const { channel, email, phone, value, otp } = req.body || {};
        const targetValue =
            channel === "email"
                ? email || value
                : channel === "phone"
                    ? phone || value
                    : value;

        const result = await verifySellerOtpCode({
            channel,
            rawValue: targetValue,
            otp,
            ipAddress: req.ip,
        });

        return handleResponse(res, 200, "OTP verified successfully", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   SELLER LOGIN
================================ */
export const loginSeller = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return handleResponse(res, 400, "Email and password are required");
        }

        const seller = await Seller.findOne({ email: String(email).trim().toLowerCase() }).select("+password");

        if (!seller) {
            return handleResponse(res, 404, "Seller not found");
        }

        const isMatch = await seller.comparePassword(password);
        if (!isMatch) {
            return handleResponse(res, 401, "Invalid credentials");
        }

        if (seller.accountType === "staff" || seller.parentId) {
            const store = await Store.findById(seller.parentId).select("-logoUrl -banners");
            if (!store) {
                return handleResponse(res, 404, "Parent store not found");
            }

            if (!isStoreApproved(store)) {
                const storeStatus = store.applicationStatus || (store.isVerified ? "approved" : "pending");
                const approvalMessage = storeStatus === "rejected"
                    ? "The store's application was rejected. Please contact support."
                    : "The store account is pending admin approval.";
                return handleResponse(res, 403, approvalMessage);
            }

            seller.lastLogin = new Date();
            await seller.save();
            const sid = await recordLogin(seller, "Seller", req.ip, req.headers["user-agent"]);

            const token = generateSellerToken({
                activeStoreId: store._id,
                staffRecord: seller,
                sid,
            });

            return handleResponse(res, 200, "Login successful", {
                token,
                seller,
                account: null,
                stores: [store],
                activeStoreId: String(store._id),
                activeStore: store,
            });
        }

        // Owner account login
        const stores = await loadOwnerStores(seller._id, { light: true });
        const activeStoreId = await pickDefaultActiveStoreId(seller, stores);
        const activeStore = stores.find((s) => String(s._id) === String(activeStoreId)) || null;
        const isAccountApproved = isOwnerAccountApproved(seller);
        const accountApplicationStatus = getOwnerAccountApplicationStatus(seller);

        seller.lastLogin = new Date();
        if (activeStoreId) {
            seller.lastActiveStoreId = activeStoreId;
        }
        await seller.save();
        const sid = await recordLogin(seller, "Seller", req.ip, req.headers["user-agent"]);

        const token = generateSellerToken({
            activeStoreId,
            accountId: seller._id,
            sid,
        });

        // Never send the password hash (selected above for comparePassword).
        const sellerOut = seller.toObject();
        delete sellerOut.password;

        return handleResponse(res, 200, "Login successful", {
            token,
            seller: sellerOut,
            account: sellerOut,
            stores,
            activeStoreId: activeStoreId ? String(activeStoreId) : null,
            activeStore,
            hasApprovedStore: stores.some((s) => isStoreApproved(s)),
            isAccountApproved,
            accountApplicationStatus,
            rejectionReason: seller.rejectionReason || "",
            ...formatBusinessModelPayload(seller),
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   FORGOT PASSWORD (email OTP)
================================ */
export const sendSellerForgotPasswordOtp = async (req, res) => {
    try {
        const { email } = req.body || {};
        const result = await sendPasswordResetOtp({
            role: "seller",
            email,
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

export const verifySellerForgotPasswordOtp = async (req, res) => {
    try {
        const { email, otp } = req.body || {};
        const result = await verifyPasswordResetOtp({
            role: "seller",
            email,
            otp,
            ipAddress: req.ip,
        });
        return handleResponse(res, 200, "OTP verified successfully", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

export const resetSellerPassword = async (req, res) => {
    try {
        const { resetToken, newPassword } = req.body || {};
        const result = await resetPasswordWithToken({
            role: "seller",
            resetToken,
            newPassword,
        });
        return handleResponse(res, 200, "Password reset successfully", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};
