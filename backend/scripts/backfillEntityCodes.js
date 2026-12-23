import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import Store from "../app/models/store.js";
import Product from "../app/models/product.js";
import CatalogProduct from "../app/models/catalogProduct.js";
import CatalogBundle from "../app/models/catalogBundle.js";
import { nextEntityCodes, syncCounterFloor } from "../app/utils/codeGenerator.js";

async function backfillModel(Model, key) {
  const withCode = await Model.find({ code: { $exists: true, $ne: "" } })
    .select("code")
    .lean();

  let maxSeq = 0;
  for (const doc of withCode) {
    const match = String(doc.code || "").match(/(\d+)$/);
    if (match) maxSeq = Math.max(maxSeq, Number(match[1]));
  }
  await syncCounterFloor(key, maxSeq);

  const missing = await Model.find({
    $or: [{ code: { $exists: false } }, { code: null }, { code: "" }],
  })
    .sort({ createdAt: 1, _id: 1 })
    .select("_id")
    .lean();

  if (!missing.length) {
    return { key, updated: 0, existing: withCode.length };
  }

  const codes = await nextEntityCodes(key, missing.length);
  await Model.bulkWrite(
    missing.map((doc, idx) => ({
      updateOne: {
        filter: { _id: doc._id },
        update: { $set: { code: codes[idx] } },
      },
    })),
  );

  return {
    key,
    updated: missing.length,
    firstCode: codes[0],
    lastCode: codes[codes.length - 1],
  };
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
  const results = [
    await backfillModel(Store, "store"),
    await backfillModel(Product, "product"),
    await backfillModel(CatalogProduct, "catalogProduct"),
    await backfillModel(CatalogBundle, "catalogBundle"),
  ];
  console.log(JSON.stringify(results, null, 2));
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
