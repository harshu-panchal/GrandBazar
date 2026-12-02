import mongoose from "mongoose";
import ApprovalRequest from "../../models/approvalRequest.js";
import AdminRole from "../../models/adminRole.js";
import Order from "../../models/order.js";
import LedgerEntry from "../../models/ledgerEntry.js";
import { creditWallet } from "./walletService.js";
import { createLedgerEntry } from "./ledgerService.js";
import { createOperatorAuditLog } from "../operatorAuditLogService.js";
import { OWNER_TYPE, LEDGER_DIRECTION, LEDGER_TRANSACTION_TYPE } from "../../constants/finance.js";
import { roundCurrency } from "../../utils/money.js";
import { orderMatchQueryFromRouteParam } from "../../utils/orderLookup.js";

// Operators type the order ID shown everywhere else in the admin UI (the
// human-readable "ORD-..." code), not the internal Mongo _id — but
// ApprovalRequest.orderId and OperatorAuditLog.orderId are both ObjectId-typed
// refs. Resolve flexibly (accepts either form) once, and use the resolved
// document's real _id for every downstream write.
async function resolveOrderOrThrow(orderIdOrCode) {
  const match = orderMatchQueryFromRouteParam(orderIdOrCode);
  const order = match ? await Order.findOne(match).select("customer shortOrderId").lean() : null;
  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }
  return order;
}

// Root admin/superadmin bypass the limit entirely (matches checkAdminPermission's
// existing root-bypass convention). A per-operator override (admin.js's
// moneyLimitPerOrder, signed onto the JWT the same way allowedPermissions
// is) always wins over the role's limit when set. Below that, a role with
// no AdminRole doc now fails CLOSED (0, not Infinity) — the confirmed "new
// operator starts at 0/Off" rule; every real operations.* caller holds a
// customRoleId (the operator_l1..l4 roles or a custom one), so this only
// tightens an edge case, not a path any legitimate operator takes.
async function resolveMoneyLimit(actor) {
  if (actor.role === "admin" || actor.role === "superadmin") return Infinity;
  if (actor.moneyLimitPerOrder !== undefined && actor.moneyLimitPerOrder !== null) {
    return Number(actor.moneyLimitPerOrder);
  }
  if (!actor.customRoleId) return 0;
  const role = await AdminRole.findById(actor.customRoleId).lean();
  if (!role || role.moneyLimit === null || role.moneyLimit === undefined) return 0;
  return Number(role.moneyLimit);
}

// Per-operator daily cap (admin.js's moneyLimitPerDay) — unset = no daily
// cap, only the per-order limit applies. Summed from LedgerEntry rather
// than a separate counter: every executed credit/refund already writes one
// (executeCredit below), so this stays correct even across restarts/retries
// with no new collection to keep in sync.
async function resolveDailySpend(actorId) {
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const [result] = await LedgerEntry.aggregate([
    {
      $match: {
        actorType: OWNER_TYPE.ADMIN,
        actorId: new mongoose.Types.ObjectId(String(actorId)),
        type: { $in: [LEDGER_TRANSACTION_TYPE.REFUND, LEDGER_TRANSACTION_TYPE.ADJUSTMENT] },
        direction: LEDGER_DIRECTION.CREDIT,
        createdAt: { $gte: startOfDay },
      },
    },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  return Number(result?.total || 0);
}

async function executeCredit({ orderId, amount, type, reason, actor, approvalRequestId = null }) {
  const order = await resolveOrderOrThrow(orderId);

  const normalizedAmount = roundCurrency(amount);
  const { wallet } = await creditWallet({
    ownerType: OWNER_TYPE.CUSTOMER,
    ownerId: order.customer,
    amount: normalizedAmount,
  });

  await createLedgerEntry({
    orderId: order._id,
    walletId: wallet._id,
    actorType: "ADMIN",
    actorId: actor.id,
    type: type === "refund" ? LEDGER_TRANSACTION_TYPE.REFUND : LEDGER_TRANSACTION_TYPE.ADJUSTMENT,
    direction: LEDGER_DIRECTION.CREDIT,
    amount: normalizedAmount,
    description: reason,
    reference: approvalRequestId ? `approval:${approvalRequestId}` : "",
  });

  await createOperatorAuditLog({
    action: approvalRequestId ? "credit_approved_and_issued" : "credit_issued",
    actorId: actor.id,
    actorRole: actor.role,
    orderId: order._id,
    oldValue: null,
    newValue: { amount: normalizedAmount, type },
    reason,
  });

  return { executed: true, amount: normalizedAmount, walletBalance: wallet.availableBalance };
}

// The core "Maker-Checker" decision: within the actor's role moneyLimit, the
// credit/refund happens immediately; above it, it's parked as a pending
// ApprovalRequest instead of executing, for a higher tier to approve.
export async function requestCreditOrEscalate({ orderId, amount, reason, type = "credit", actor }) {
  if (!orderId) {
    const err = new Error("orderId is required");
    err.statusCode = 400;
    throw err;
  }
  const normalizedAmount = roundCurrency(amount);
  if (!(normalizedAmount > 0)) {
    const err = new Error("Amount must be greater than 0");
    err.statusCode = 400;
    throw err;
  }
  if (!reason || !reason.trim()) {
    const err = new Error("A reason is required");
    err.statusCode = 400;
    throw err;
  }

  const moneyLimit = await resolveMoneyLimit(actor);
  const withinPerOrderLimit = normalizedAmount <= moneyLimit;

  // Daily cap is separate from and in addition to the per-order limit —
  // either one being exceeded escalates. Root admin/superadmin have no
  // daily cap (moneyLimit is already Infinity for them, so this never
  // matters), and an operator with no moneyLimitPerDay set has no cap
  // either (BRD sample ₹5,000/day was never confirmed as a real number —
  // this only applies once an Admin actually sets one per operator).
  const dailyLimit =
    actor.moneyLimitPerDay !== undefined && actor.moneyLimitPerDay !== null
      ? Number(actor.moneyLimitPerDay)
      : null;
  const withinDailyLimit =
    dailyLimit === null || (await resolveDailySpend(actor.id)) + normalizedAmount <= dailyLimit;

  if (withinPerOrderLimit && withinDailyLimit) {
    return executeCredit({ orderId, amount: normalizedAmount, type, reason, actor });
  }

  // Above the actor's limit: still resolve+validate the order up front (the
  // execute-now path above does this inside executeCredit) so an escalated
  // request can't be created against a typo'd/nonexistent order id, and so
  // the ObjectId-typed refs below get the real _id rather than the
  // human-readable "ORD-..." code the operator typed.
  const order = await resolveOrderOrThrow(orderId);

  const request = await ApprovalRequest.create({
    type,
    orderId: order._id,
    amount: normalizedAmount,
    reason,
    requestedBy: actor.id,
    requestedRole: actor.role,
    status: "pending",
  });

  await createOperatorAuditLog({
    action: "credit_escalated",
    actorId: actor.id,
    actorRole: actor.role,
    orderId: order._id,
    oldValue: null,
    newValue: { amount: normalizedAmount, type, approvalRequestId: request._id },
    reason,
  });

  return { executed: false, approvalRequest: request };
}

// BRD OPR-26: L3/L4 only approve up to their own limit (and never their own
// request) — Admin/superadmin see and can act on everything, unbounded.
async function scopeMatchToApprover(match, actor) {
  if (!actor || actor.role === "admin" || actor.role === "superadmin") return;
  const moneyLimit = await resolveMoneyLimit(actor);
  match.amount = { $lte: moneyLimit };
  match.requestedBy = { $ne: new mongoose.Types.ObjectId(String(actor.id)) };
}

export async function listApprovalRequests({ status = "pending", page = 1, limit = 25, actor } = {}) {
  const match = {};
  if (status && status !== "all") match.status = status;
  await scopeMatchToApprover(match, actor);

  const pageSize = Math.max(Number(limit) || 25, 1);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * pageSize;

  const [items, total] = await Promise.all([
    ApprovalRequest.find(match)
      .populate("requestedBy", "name email")
      .populate("orderId", "shortOrderId")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    ApprovalRequest.countDocuments(match),
  ]);

  return { items, total, page: Math.max(Number(page) || 1, 1), totalPages: Math.max(Math.ceil(total / pageSize), 1) };
}

async function loadPendingRequest(id) {
  const request = await ApprovalRequest.findById(id);
  if (!request) {
    const err = new Error("Approval request not found");
    err.statusCode = 404;
    throw err;
  }
  if (request.status !== "pending") {
    const err = new Error("This request has already been reviewed");
    err.statusCode = 400;
    throw err;
  }
  return request;
}

export async function approveApprovalRequest(id, reviewer, note = "") {
  const request = await loadPendingRequest(id);

  if (reviewer.role !== "admin" && reviewer.role !== "superadmin") {
    if (String(request.requestedBy) === String(reviewer.id)) {
      const err = new Error("You cannot approve your own request");
      err.statusCode = 403;
      throw err;
    }
    const reviewerLimit = await resolveMoneyLimit(reviewer);
    if (request.amount > reviewerLimit) {
      const err = new Error("This request exceeds your approval limit — escalate to Admin");
      err.statusCode = 403;
      throw err;
    }
  }

  const result = await executeCredit({
    orderId: request.orderId,
    amount: request.amount,
    type: request.type,
    reason: request.reason,
    actor: reviewer,
    approvalRequestId: request._id,
  });

  request.status = "approved";
  request.reviewedBy = reviewer.id;
  request.reviewedAt = new Date();
  request.reviewNote = note;
  await request.save();

  return { request, ...result };
}

export async function rejectApprovalRequest(id, reviewer, note = "") {
  const request = await loadPendingRequest(id);

  request.status = "rejected";
  request.reviewedBy = reviewer.id;
  request.reviewedAt = new Date();
  request.reviewNote = note;
  await request.save();

  await createOperatorAuditLog({
    action: "credit_rejected",
    actorId: reviewer.id,
    actorRole: reviewer.role,
    orderId: request.orderId,
    oldValue: { status: "pending" },
    newValue: { status: "rejected" },
    reason: note || request.reason,
  });

  return request;
}
