// "250g × 1" for a variant line, otherwise the plain quantity with `prefix`.
export const qtyLabel = (item, prefix = "") =>
  item?.variantName
    ? `${item.variantName} × ${item.quantity || 1}`
    : `${prefix}${item?.quantity || 1}`;

export const nameWithVariant = (item, name = item?.name) =>
  item?.variantName ? `${name} (${item.variantName})` : name;
