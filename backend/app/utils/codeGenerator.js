import Counter from "../models/counter.js";

export const ENTITY_CODE_CONFIG = {
  store: { key: "store", prefix: "SH", pad: 4 },
  product: { key: "product", prefix: "P", pad: 5 },
  catalogProduct: { key: "catalogProduct", prefix: "CT", pad: 5 },
  catalogBundle: { key: "catalogBundle", prefix: "CB", pad: 4 },
};

function formatEntityCode(prefix, pad, seq) {
  return `${prefix}${String(seq).padStart(pad, "0")}`;
}

export async function nextEntityCode(entityKey) {
  const cfg = ENTITY_CODE_CONFIG[entityKey];
  if (!cfg) throw new Error(`Unknown entity code key: ${entityKey}`);
  const doc = await Counter.findOneAndUpdate(
    { _id: cfg.key },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  );
  return formatEntityCode(cfg.prefix, cfg.pad, doc.seq);
}

export async function nextEntityCodes(entityKey, count) {
  const n = Math.max(0, Number(count) || 0);
  if (n === 0) return [];
  const cfg = ENTITY_CODE_CONFIG[entityKey];
  if (!cfg) throw new Error(`Unknown entity code key: ${entityKey}`);
  const doc = await Counter.findOneAndUpdate(
    { _id: cfg.key },
    { $inc: { seq: n } },
    { upsert: true, new: true },
  );
  const start = doc.seq - n + 1;
  return Array.from({ length: n }, (_, i) =>
    formatEntityCode(cfg.prefix, cfg.pad, start + i),
  );
}

export async function syncCounterFloor(entityKey, minSeq) {
  const cfg = ENTITY_CODE_CONFIG[entityKey];
  if (!cfg) return;
  const floor = Math.max(0, Number(minSeq) || 0);
  await Counter.findOneAndUpdate(
    { _id: cfg.key },
    { $max: { seq: floor } },
    { upsert: true, new: true },
  );
}
