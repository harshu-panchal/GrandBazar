import handleResponse from "../../utils/helper.js";
import OperatorDailyChecklist from "../../models/operatorDailyChecklist.js";

export const getChecklist = async (req, res) => {
  try {
    const date = String(req.query.date || "").trim();
    if (!date) return handleResponse(res, 400, "date is required");
    const doc = await OperatorDailyChecklist.findOne({ operatorId: req.user.id, date }).lean();
    // .lean() returns the Map field as a plain object, but fall back to
    // Map handling too in case that ever changes with a mongoose upgrade.
    const items = doc?.items instanceof Map ? Object.fromEntries(doc.items) : (doc?.items || {});
    return handleResponse(res, 200, "Checklist fetched", { items });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

export const toggleChecklistItem = async (req, res) => {
  try {
    const { date, item, checked } = req.body || {};
    if (!date || !item) return handleResponse(res, 400, "date and item are required");
    await OperatorDailyChecklist.updateOne(
      { operatorId: req.user.id, date },
      { $set: { [`items.${item}`]: Boolean(checked) } },
      { upsert: true },
    );
    return handleResponse(res, 200, "Checklist updated");
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};
