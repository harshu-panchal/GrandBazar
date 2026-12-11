import mongoose from "mongoose";

export function labelWithVariant(name, variantName) {
  return variantName ? `${name} (${variantName})` : name;
}

// Order lines store only `variantSlot` (the variant SKU); this adds the label
// customers actually picked ("250g"). A product with at most one option often
// leaves the variant unnamed and keeps the size in `weight`.
export async function attachVariantNames(result) {
  const orders = [].concat(result || []).filter(Boolean);
  const missing = orders
    .flatMap((order) => [
      ...(order.items || []),
      ...(order.returnItems || []),
      ...(order.priceAdjustment?.proposedItems || []),
      ...(order.itemAdditionRequest?.proposedItems || []),
    ])
    .filter((line) => line?.product && !line.variantName);

  if (missing.length) {
    const productId = (line) => String(line.product._id || line.product);
    const products = await mongoose
      .model("Product")
      .find({ _id: { $in: [...new Set(missing.map(productId))] } })
      .select("weight variants.sku variants.name")
      .lean();
    const productsById = new Map(products.map((p) => [String(p._id), p]));

    for (const line of missing) {
      const product = productsById.get(productId(line));
      const variants = product?.variants || [];
      const slot = String(line.variantSlot || "").trim();
      const variant = slot
        ? variants.find((v) => String(v.sku || "").trim() === slot) ||
          variants.find((v) => String(v.name || "").trim() === slot)
        : null;
      const label = variant?.name || (variants.length <= 1 ? product?.weight : "");
      if (label) line.variantName = label;
    }
  }

  // Priced snapshot lines are written in the same order as items.
  for (const order of orders) {
    (order.paymentBreakdown?.lineItems || []).forEach((priced, index) => {
      const item = order.items?.[index];
      if (!priced || !item?.variantName) return;
      if (String(priced.productId) !== String(item.product?._id || item.product)) return;
      priced.variantName = item.variantName;
    });
  }
}
