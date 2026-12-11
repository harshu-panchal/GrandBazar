import LoginActivity from "../models/loginActivity.js";

// Returns the created LoginActivity's id so the caller can embed it in the
// JWT as `sid` — the only way "Force Terminate Session" (which flips this
// row's status) can actually be checked against a specific token later,
// since nothing else ties a JWT to one login session.
export const recordLogin = async (user, userModel, ipAddress, userAgent) => {
  try {
    const userId = user._id || user.id;

    // Admin accounts are used from several devices at once, so a new login must not end the others.
    if (userModel !== "Admin") {
      await LoginActivity.updateMany(
        { userId, status: "active" },
        { $set: { status: "logged_out" } }
      );
    }

    let role = "customer";
    if (userModel === "Seller") {
      role = user.role || "seller";
    } else if (userModel === "Delivery") {
      role = "delivery";
    } else if (userModel === "Admin") {
      role = user.role || "admin";
    }

    const activity = await LoginActivity.create({
      userId,
      userModel,
      name: user.name || "Unknown",
      email: user.email || "",
      phone: user.phone || "",
      role,
      ipAddress,
      userAgent,
      status: "active",
    });
    return activity._id;
  } catch (error) {
    console.error("Error recording login activity:", error);
    return null;
  }
};

// Was firing an unawaited write on literally every authenticated request
// (called from authMiddleware.js's verifyToken, i.e. every request, every
// role, app-wide). "Last active" only needs minute-level freshness, so
// throttle actual DB writes per user — in-memory, per-process, so worst
// case under multiple instances is a slightly-more-frequent write, never a
// correctness issue. Map stays small (userId string -> timestamp number
// per active user), acceptable to leave unpruned for a process's lifetime.
const LAST_ACTIVE_THROTTLE_MS = 3 * 60 * 1000;
const lastActiveWriteCache = new Map();

export const updateLastActive = async (userId) => {
  try {
    const key = String(userId);
    const now = Date.now();
    const lastWrite = lastActiveWriteCache.get(key);
    if (lastWrite && now - lastWrite < LAST_ACTIVE_THROTTLE_MS) {
      return;
    }
    lastActiveWriteCache.set(key, now);

    await LoginActivity.updateOne(
      { userId, status: "active" },
      { $set: { lastActiveAt: new Date() } }
    );
  } catch (error) {
    console.error("Error updating last active time:", error);
  }
};

export const recordLogout = async (userId) => {
  try {
    await LoginActivity.updateMany(
      { userId, status: "active" },
      { $set: { status: "logged_out" } }
    );
  } catch (error) {
    console.error("Error recording logout activity:", error);
  }
};
