import mongoose from "mongoose";
import User from "../../models/customer.js";
import Order from "../../models/order.js";
import { normalizePhoneNumber } from "../../utils/phone.js";

export async function getUsersData({ page, limit, skip }) {
  const pipeline = [
    { $match: { role: "user", isGuest: { $ne: true } } },
    {
      $lookup: {
        from: "orders",
        localField: "_id",
        foreignField: "customer",
        as: "userOrders",
      },
    },
    {
      $project: {
        id: { $toString: "$_id" },
        name: { $ifNull: ["$name", "Unnamed Customer"] },
        email: 1,
        phone: 1,
        joinedDate: "$createdAt",
        status: {
          $cond: [{ $eq: ["$isActive", false] }, "inactive", "active"],
        },
        totalOrders: { $size: "$userOrders" },
        totalSpent: { $sum: "$userOrders.pricing.total" },
        lastOrderDate: { $max: "$userOrders.createdAt" },
        avatar: {
          $concat: [
            "https://api.dicebear.com/7.x/avataaars/svg?seed=",
            { $ifNull: ["$name", "Customer"] },
          ],
        },
      },
    },
    { $sort: { totalOrders: -1 } },
  ];

  const [result] = await User.aggregate([
    ...pipeline,
    {
      $facet: {
        totalCount: [{ $count: "count" }],
        items: [{ $skip: skip }, { $limit: limit }],
      },
    },
  ]);

  const total = result?.totalCount?.[0]?.count ?? 0;
  const items = result?.items ?? [];

  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function getUserByIdData(id) {
  const user = await User.aggregate([
    {
      $match: {
        _id: new mongoose.Types.ObjectId(id),
        role: "user",
      },
    },
    {
      $lookup: {
        from: "orders",
        localField: "_id",
        foreignField: "customer",
        as: "userOrders",
      },
    },
    {
      $project: {
        id: { $toString: "$_id" },
        name: { $ifNull: ["$name", "Unnamed Customer"] },
        email: 1,
        phone: 1,
        joinedDate: "$createdAt",
        status: {
          $cond: [{ $eq: ["$isActive", false] }, "inactive", "active"],
        },
        totalOrders: { $size: "$userOrders" },
        totalSpent: { $sum: "$userOrders.pricing.total" },
        lastOrderDate: { $max: "$userOrders.createdAt" },
        avatar: {
          $concat: [
            "https://api.dicebear.com/7.x/avataaars/svg?seed=",
            { $ifNull: ["$name", "Customer"] },
          ],
        },
        addresses: { $ifNull: ["$addresses", []] },
      },
    },
  ]);

  if (!user || user.length === 0) {
    return null;
  }

  const recentOrders = await Order.find({ customer: id })
    .sort({ createdAt: -1 })
    .limit(10)
    .populate("items.product", "name mainImage");

  const selectedUser = user[0];
  const addresses = Array.isArray(selectedUser.addresses)
    ? selectedUser.addresses
    : [];

  return {
    ...selectedUser,
    addresses,
    recentOrders: recentOrders.map((order) => ({
      id: order.orderId,
      _id: order._id,
      itemsCount: order.items.length,
      amount: order.pricing.total,
      date: order.createdAt,
      status: order.status,
    })),
  };
}

// Exact-match lookup by phone for flows that need an authoritative
// yes/no answer (e.g. admin phone orders) rather than the paginated,
// client-side-filtered list getUsersData returns.
export async function findCustomerByPhone(rawPhone) {
  const phone = normalizePhoneNumber(rawPhone);
  if (!phone) return null;
  return User.findOne({ phone, role: "user" }).lean();
}

export async function updateUserData(id, { name, email, phone }) {
  const update = {};
  if (name !== undefined) update.name = String(name).trim();
  if (email !== undefined) update.email = String(email).trim().toLowerCase();
  if (phone !== undefined) update.phone = String(phone).trim();

  const updated = await User.findByIdAndUpdate(
    id,
    { $set: update },
    { new: true, runValidators: true }
  ).lean();
  return updated;
}

export async function updateUserStatusData(id, { status, isActive }) {
  let activeValue = true;
  if (typeof isActive === "boolean") {
    activeValue = isActive;
  } else if (status) {
    activeValue = status === "active";
  }

  // Track admin blocks explicitly (blockedByAdmin) so the signup/OTP
  // reactivation path in otpAuthService can distinguish an admin block
  // (must NOT be reversible by re-signing-up) from a customer's own
  // soft-deletion (isActive=false via deleteCustomerAccount, which IS
  // reactivatable). Admin re-activation clears the flag.
  const update = { isActive: activeValue };
  if (activeValue === false) {
    update.blockedByAdmin = true;
    update.blockedAt = new Date();
  } else {
    update.blockedByAdmin = false;
    update.blockedAt = null;
  }

  const updated = await User.findByIdAndUpdate(
    id,
    { $set: update },
    { new: true }
  ).lean();
  return updated;
}

export async function sendCustomerNotificationData(id, { title, message }) {
  const user = await User.findById(id).select("_id name").lean();
  if (!user) throw new Error("Customer not found");

  const { default: Notification } = await import("../../modules/notifications/notification.model.js");
  const { deliverNotificationById } = await import("../../modules/notifications/notification.worker.js");
  const { default: logger } = await import("../../services/logger.js");

  const notifDoc = await Notification.create({
    userId: user._id,
    // Legacy compatibility fields are required by the schema (recipient +
    // recipientModel with refPath). Customer role maps to the "User" model
    // (see ROLE_TO_USER_MODEL in notification.constants.js).
    recipient: user._id,
    recipientModel: "User",
    role: "customer",
    // "admin_announcement" is not in the schema's type enum — use "system",
    // which is an explicitly allowed value, and keep the source tag in data.
    type: "system",
    title: title || "Message from Support",
    message: message,
    body: message,
    data: { source: "admin_custom_message" },
    status: "pending",
  });

  try {
    await deliverNotificationById(notifDoc._id.toString());
  } catch (err) {
    logger.warn("Failed immediate push delivery for customer notification", { error: err.message });
  }

  return notifDoc;
}
