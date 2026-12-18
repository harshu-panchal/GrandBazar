// One-off: move inline base64 store logo/banners to local storage. Dry run by default; pass --apply to write.
// Pass --store=<id> to limit to one store.
// Originals are saved to scripts/store-images-backup-<timestamp>.json before any store is changed.
import "dotenv/config";
import fs from "fs";
import mongoose from "mongoose";
import Store from "../app/models/store.js";
import { hostImageIfDataUrl } from "../app/services/storeService.js";

const apply = process.argv.includes("--apply");
const onlyStore = process.argv.find((a) => a.startsWith("--store="))?.slice(8);
const isInline = (v) => typeof v === "string" && v.startsWith("data:image/");
await mongoose.connect(process.env.MONGO_URI);
const stores = await Store.find({ ...(onlyStore ? { _id: onlyStore } : {}), $or: [{ logoUrl: /^data:image\// }, { banners: /^data:image\// }] }).select("shopName logoUrl banners").lean();
console.log(`${stores.length} store(s) with inline images`);
for (const s of stores) {
  const n = (isInline(s.logoUrl) ? 1 : 0) + (s.banners || []).filter(isInline).length;
  console.log(`- ${s.shopName} (${s._id}): ${n} inline image(s), ~${Math.round((JSON.stringify(s.logoUrl || "").length + JSON.stringify(s.banners || []).length) / 1024)} KB`);
}
if (apply && stores.length) {
  const file = new URL(`./store-images-backup-${Date.now()}.json`, import.meta.url);
  fs.writeFileSync(file, JSON.stringify(stores));
  for (const s of stores) {
    const logoUrl = await hostImageIfDataUrl(s.logoUrl, "store-logos");
    const banners = await Promise.all((s.banners || []).map((b) => hostImageIfDataUrl(b, "store-banners")));
    await Store.updateOne({ _id: s._id }, { $set: { logoUrl, banners } });
    console.log(`updated ${s._id}: logo ${isInline(logoUrl) ? "STILL INLINE" : "hosted"}, banners left inline: ${banners.filter(isInline).length}`);
  }
}
await mongoose.disconnect();
