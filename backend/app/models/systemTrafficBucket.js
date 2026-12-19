import mongoose from "mongoose";

// Hourly rollup of request/outbound-call counters, written by systemTelemetry's
// 60s flush. One doc per (hour, kind, key); kind is total|route|app|status|ua|ip|outbound.
const systemTrafficBucketSchema = new mongoose.Schema(
  {
    hour: { type: Date, required: true },
    kind: { type: String, required: true },
    key: { type: String, required: true },
    count: { type: Number, default: 0 },
    err4: { type: Number, default: 0 },
    err5: { type: Number, default: 0 },
    totalMs: { type: Number, default: 0 },
    maxMs: { type: Number, default: 0 },
    expireAt: { type: Date },
  },
  { versionKey: false },
);

systemTrafficBucketSchema.index({ hour: 1, kind: 1, key: 1 }, { unique: true });
systemTrafficBucketSchema.index({ kind: 1, hour: 1 });
systemTrafficBucketSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("SystemTrafficBucket", systemTrafficBucketSchema);
