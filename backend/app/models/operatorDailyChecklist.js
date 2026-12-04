import mongoose from "mongoose";

// Mock's "Start of day" / "End of day" checklist — per operator, per
// calendar date (operator's own local date string, e.g. "2026-12-04").
// Item labels are fixed in the frontend (not admin-configurable, nobody
// asked for that); this just persists which ones are ticked.
const operatorDailyChecklistSchema = new mongoose.Schema(
  {
    operatorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true,
      index: true,
    },
    date: {
      type: String,
      required: true,
    },
    // Keyed by the item's own label text — simplest stable key since the
    // list is fixed in code, not by a separate id nobody else needs.
    items: {
      type: Map,
      of: Boolean,
      default: {},
    },
  },
  { timestamps: true },
);

operatorDailyChecklistSchema.index({ operatorId: 1, date: 1 }, { unique: true });

export default mongoose.model("OperatorDailyChecklist", operatorDailyChecklistSchema);
