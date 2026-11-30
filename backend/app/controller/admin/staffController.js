import Admin from "../../models/admin.js";
import AdminRole from "../../models/adminRole.js";
import LoginActivity from "../../models/loginActivity.js";
import handleResponse from "../../utils/helper.js";
import { sendStaffWelcomeEmail } from "../../services/emailService.js";
import { recordAuditLog } from "../../services/auditTrailService.js";
import { createOperatorAuditLog } from "../../services/operatorAuditLogService.js";

// Per-operator fields a caller may set directly on a staff member, beyond
// the role/allowedPermissions resolved by resolveRoleAssignment. All five
// are optional overrides — leaving one out keeps its current value (or the
// role-level default it already falls back to; see admin.js's field
// comments), so existing create/update calls that never send these keeps
// behaving exactly as before.
const OVERRIDE_FIELDS = [
  "requestOnlyPermissions",
  "moneyLimitPerOrder",
  "moneyLimitPerDay",
  "accessExpiresAt",
  "cityScope",
  "revealWindowSeconds",
];

function applyOverrideFields(target, body) {
  for (const key of OVERRIDE_FIELDS) {
    if (body[key] === undefined) continue;
    if (key === "accessExpiresAt") {
      target[key] = body[key] ? new Date(body[key]) : null;
    } else if (key === "requestOnlyPermissions" || key === "cityScope") {
      target[key] = Array.isArray(body[key]) ? body[key] : [];
    } else {
      target[key] = body[key] === null ? null : Number(body[key]);
    }
  }
}

const RESERVED_ROLE_NAMES = new Set(["admin", "superadmin"]);

// Resolve the (roleName, allowedPermissions) tuple to persist on an Admin
// doc from the request payload. If a customRoleId is supplied, inherit the
// role name and (unless the caller explicitly overrides) its permissions.
async function resolveRoleAssignment({ customRoleId, role, allowedPermissions }) {
  if (customRoleId) {
    const roleDoc = await AdminRole.findById(customRoleId);
    if (!roleDoc) {
      const err = new Error("Selected role no longer exists");
      err.statusCode = 404;
      throw err;
    }
    return {
      role: roleDoc.name,
      customRoleId: roleDoc._id,
      allowedPermissions: Array.isArray(allowedPermissions)
        ? allowedPermissions
        : roleDoc.permissions,
    };
  }

  // Legacy / bootstrap path: a role name provided directly, no linked
  // AdminRole document. Keep this working so existing clients and the
  // original hard-coded "accountant"/"assistant" roles still function.
  if (role && !RESERVED_ROLE_NAMES.has(String(role).toLowerCase())) {
    return {
      role: String(role).toLowerCase(),
      customRoleId: null,
      allowedPermissions: Array.isArray(allowedPermissions) ? allowedPermissions : [],
    };
  }

  const err = new Error("A valid role is required");
  err.statusCode = 400;
  throw err;
}

export const getStaff = async (_req, res) => {
  try {
    // Everyone in the Admin collection whose role is NOT one of the two
    // reserved root roles is treated as a staff member. This keeps the list
    // honest when new custom roles are added at runtime.
    const staffList = await Admin.find({
      role: { $nin: Array.from(RESERVED_ROLE_NAMES) },
    })
      .populate("customRoleId", "name label description permissions")
      .sort({ createdAt: -1 });
    return handleResponse(res, 200, "Staff members fetched successfully", staffList);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const createStaff = async (req, res) => {
  try {
    const { name, email, password, role, customRoleId, allowedPermissions } = req.body;

    if (!name || !email || !password) {
      return handleResponse(res, 400, "Name, email, and password are required");
    }
    if (password.length < 6) {
      return handleResponse(res, 400, "Password must be at least 6 characters long");
    }

    const duplicate = await Admin.findOne({ email: email.toLowerCase() });
    if (duplicate) {
      return handleResponse(res, 409, "Email is already in use by another admin/staff");
    }

    const resolved = await resolveRoleAssignment({ customRoleId, role, allowedPermissions });

    const staff = new Admin({
      name,
      email,
      password,
      ...resolved,
      isVerified: true,
    });
    applyOverrideFields(staff, req.body);
    await staff.save();

    const result = staff.toObject();
    delete result.password;

    recordAuditLog({
      actorId: req.user?.id,
      actorRole: req.user?.role,
      action: "staff.created",
      targetType: "Admin",
      targetId: staff._id,
      before: null,
      after: {
        name: staff.name,
        email: staff.email,
        role: staff.role,
        customRoleId: staff.customRoleId,
        allowedPermissions: staff.allowedPermissions,
      },
    });

    try {
      await sendStaffWelcomeEmail({
        email: staff.email,
        name: staff.name,
        password,
        role: staff.role,
      });
    } catch (emailErr) {
      console.error("Failed to send welcome email to sub-admin:", emailErr);
    }

    return handleResponse(res, 201, "Staff member created successfully", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const updateStaff = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, password, role, customRoleId, allowedPermissions } = req.body;

    const staff = await Admin.findById(id);
    if (!staff) return handleResponse(res, 404, "Staff member not found");

    if (RESERVED_ROLE_NAMES.has(staff.role)) {
      return handleResponse(res, 400, "Root admin accounts cannot be edited here");
    }

    const before = {
      name: staff.name,
      email: staff.email,
      role: staff.role,
      customRoleId: staff.customRoleId,
      allowedPermissions: [...(staff.allowedPermissions || [])],
    };

    if (email && email.toLowerCase() !== staff.email.toLowerCase()) {
      const duplicate = await Admin.findOne({ email: email.toLowerCase() });
      if (duplicate) return handleResponse(res, 409, "Email is already in use");
      staff.email = email;
    }

    if (name) staff.name = name;

    if (customRoleId || role) {
      const resolved = await resolveRoleAssignment({ customRoleId, role, allowedPermissions });
      staff.role = resolved.role;
      staff.customRoleId = resolved.customRoleId;
      staff.allowedPermissions = resolved.allowedPermissions;
    } else if (Array.isArray(allowedPermissions)) {
      staff.allowedPermissions = allowedPermissions;
    }

    if (password && password.trim() !== "") {
      if (password.length < 6) {
        return handleResponse(res, 400, "Password must be at least 6 characters long");
      }
      staff.password = password;
    }

    applyOverrideFields(staff, req.body);

    await staff.save();

    const after = {
      name: staff.name,
      email: staff.email,
      role: staff.role,
      customRoleId: staff.customRoleId,
      allowedPermissions: staff.allowedPermissions,
    };
    const roleOrPermissionsChanged =
      before.role !== after.role ||
      String(before.customRoleId || "") !== String(after.customRoleId || "") ||
      JSON.stringify([...before.allowedPermissions].sort()) !== JSON.stringify([...after.allowedPermissions].sort());

    recordAuditLog({
      actorId: req.user?.id,
      actorRole: req.user?.role,
      action: roleOrPermissionsChanged ? "staff.access_changed" : "staff.updated",
      targetType: "Admin",
      targetId: staff._id,
      before,
      after,
    });

    const result = staff.toObject();
    delete result.password;
    return handleResponse(res, 200, "Staff member updated successfully", result);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

// Instant disable: sets accessExpiresAt to now (checked live on every
// request by authMiddleware.verifyToken, so it takes effect immediately
// rather than waiting for the staff member's existing 7-day token to
// expire), and marks every one of their recorded login sessions logged_out
// so SessionMonitor reflects the disable right away too.
export const disableStaff = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason = "" } = req.body || {};

    if (req.user.id === id) {
      return handleResponse(res, 400, "You cannot disable your own admin account");
    }

    const staff = await Admin.findById(id);
    if (!staff) return handleResponse(res, 404, "Staff member not found");
    if (RESERVED_ROLE_NAMES.has(staff.role)) {
      return handleResponse(res, 400, "Root admin accounts cannot be disabled here");
    }

    staff.accessExpiresAt = new Date();
    await staff.save();

    await LoginActivity.updateMany(
      { userModel: "Admin", userId: staff._id, status: { $ne: "logged_out" } },
      { $set: { status: "logged_out" } },
    );

    await createOperatorAuditLog({
      action: "staff.disabled",
      actorId: req.user.id,
      actorRole: req.user.role,
      oldValue: null,
      newValue: { staffId: staff._id, accessExpiresAt: staff.accessExpiresAt },
      reason,
    });

    recordAuditLog({
      actorId: req.user?.id,
      actorRole: req.user?.role,
      action: "staff.disabled",
      targetType: "Admin",
      targetId: staff._id,
      before: { accessExpiresAt: null },
      after: { accessExpiresAt: staff.accessExpiresAt },
    });

    return handleResponse(res, 200, "Staff member disabled successfully");
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const deleteStaff = async (req, res) => {
  try {
    const { id } = req.params;

    if (req.user.id === id) {
      return handleResponse(res, 400, "You cannot delete your own admin account");
    }

    const target = await Admin.findById(id);
    if (!target) return handleResponse(res, 404, "Staff member not found");
    if (RESERVED_ROLE_NAMES.has(target.role)) {
      return handleResponse(res, 400, "Root admin accounts cannot be deleted here");
    }

    const before = {
      name: target.name,
      email: target.email,
      role: target.role,
      customRoleId: target.customRoleId,
      allowedPermissions: target.allowedPermissions,
    };
    await target.deleteOne();

    recordAuditLog({
      actorId: req.user?.id,
      actorRole: req.user?.role,
      action: "staff.deleted",
      targetType: "Admin",
      targetId: target._id,
      before,
      after: null,
    });

    return handleResponse(res, 200, "Staff member deleted successfully");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
