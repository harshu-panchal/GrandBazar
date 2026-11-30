import handleResponse from "../../utils/helper.js";
import { getOperatorDailyScorecard } from "../../services/operatorAnalyticsService.js";

export const getOperatorScorecard = async (req, res) => {
  try {
    const { fromDate, toDate } = req.query;
    const rows = await getOperatorDailyScorecard({ fromDate, toDate });
    return handleResponse(res, 200, "Operator scorecard fetched successfully", rows);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
