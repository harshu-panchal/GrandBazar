import mongoose from "mongoose";
import OperatorAuditLog from "../models/operatorAuditLog.js";
import ExceptionQueue from "../models/exceptionQueue.js";
import LoginActivity from "../models/loginActivity.js";
import Admin from "../models/admin.js";

// BRD OPR-52: "Admin can see per operator and per day: orders handled,
// missed confirmation calls, average time to confirm, average pickup-to-
// delivery time, completion calls done." Rebuilt against what the real,
// automation-first system actually tracks (Phases 3/6/7 redefined most of
// those fields away — there's no manual call/completion-call concept to
// report on): actions logged, exceptions claimed/resolved + the Phase 3
// KRA (resolution time), and login/attendance from the existing
// SessionMonitor data. One row per (operator, calendar day in the range).
export async function getOperatorDailyScorecard({ fromDate, toDate } = {}) {
  const from = fromDate ? new Date(fromDate) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const to = toDate ? new Date(toDate) : new Date();
  // Inclusive end-of-day, matching how the date-range filters elsewhere in
  // this codebase (e.g. finance reporting) treat a "toDate".
  to.setUTCHours(23, 59, 59, 999);

  const dayKey = { $dateToString: { format: "%Y-%m-%d", date: "$__at", timezone: "UTC" } };

  const [actionRows, resolvedRows, acknowledgedRows, loginRows] = await Promise.all([
    OperatorAuditLog.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      { $addFields: { __at: "$createdAt" } },
      { $group: { _id: { operatorId: "$actorId", day: dayKey }, actionsCount: { $sum: 1 } } },
    ]),
    ExceptionQueue.aggregate([
      { $match: { resolvedAt: { $gte: from, $lte: to }, resolvedBy: { $ne: null } } },
      { $addFields: { __at: "$resolvedAt", resolutionSeconds: { $divide: [{ $subtract: ["$resolvedAt", "$enteredExceptionAt"] }, 1000] } } },
      {
        $group: {
          _id: { operatorId: "$resolvedBy", day: dayKey },
          exceptionsResolved: { $sum: 1 },
          avgResolutionSeconds: { $avg: "$resolutionSeconds" },
        },
      },
    ]),
    ExceptionQueue.aggregate([
      { $match: { acknowledgedAt: { $gte: from, $lte: to } } },
      { $addFields: { __at: "$acknowledgedAt" } },
      { $group: { _id: { operatorId: "$acknowledgedBy", day: dayKey }, exceptionsAcknowledged: { $sum: 1 } } },
    ]),
    LoginActivity.aggregate([
      { $match: { userModel: "Admin", loginAt: { $gte: from, $lte: to } } },
      { $addFields: { __at: "$loginAt" } },
      {
        $group: {
          _id: { operatorId: "$userId", day: dayKey },
          sessionCount: { $sum: 1 },
          firstLoginAt: { $min: "$loginAt" },
          lastActiveAt: { $max: "$lastActiveAt" },
        },
      },
    ]),
  ]);

  // Merge the four independently-grouped result sets into one row per
  // (operatorId, day) — most days/operators will be missing from one or
  // more of them (no exceptions that day is the common case), so this
  // defaults every metric to 0/null rather than requiring all four to agree.
  const merged = new Map();
  const keyOf = (operatorId, day) => `${operatorId}::${day}`;
  const touch = (operatorId, day) => {
    const key = keyOf(operatorId, day);
    if (!merged.has(key)) {
      merged.set(key, {
        operatorId,
        day,
        actionsCount: 0,
        exceptionsResolved: 0,
        avgResolutionSeconds: null,
        exceptionsAcknowledged: 0,
        sessionCount: 0,
        firstLoginAt: null,
        lastActiveAt: null,
      });
    }
    return merged.get(key);
  };

  for (const row of actionRows) {
    if (!row._id.operatorId) continue;
    touch(String(row._id.operatorId), row._id.day).actionsCount = row.actionsCount;
  }
  for (const row of resolvedRows) {
    const entry = touch(String(row._id.operatorId), row._id.day);
    entry.exceptionsResolved = row.exceptionsResolved;
    entry.avgResolutionSeconds = Math.round(row.avgResolutionSeconds || 0);
  }
  for (const row of acknowledgedRows) {
    touch(String(row._id.operatorId), row._id.day).exceptionsAcknowledged = row.exceptionsAcknowledged;
  }
  for (const row of loginRows) {
    const entry = touch(String(row._id.operatorId), row._id.day);
    entry.sessionCount = row.sessionCount;
    entry.firstLoginAt = row.firstLoginAt;
    entry.lastActiveAt = row.lastActiveAt;
  }

  const rows = [...merged.values()].sort((a, b) => (a.day === b.day ? 0 : a.day < b.day ? 1 : -1));

  const operatorIds = [...new Set(rows.map((r) => r.operatorId))].filter((id) =>
    mongoose.Types.ObjectId.isValid(id),
  );
  const operators = await Admin.find({ _id: { $in: operatorIds } }).select("name email role").lean();
  const operatorById = new Map(operators.map((o) => [String(o._id), o]));

  return rows.map((row) => ({
    ...row,
    operatorName: operatorById.get(row.operatorId)?.name || "Unknown",
    operatorRole: operatorById.get(row.operatorId)?.role || "",
  }));
}
