const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** Rows as they should be saved: booked counts come from the database, never from the client. */
export function keepBookedQuantities(existingRows, nextRows) {
  const booked = new Map((existingRows || []).map((r) => [String(r.product), Number(r.allocatedQty || 0)]));
  const nextIds = new Set(nextRows.map((r) => String(r.product)));
  if (nextIds.size !== nextRows.length) throw fail("Each product can be added only once");
  for (const [productId, qty] of booked) {
    if (qty > 0 && !nextIds.has(productId)) {
      throw fail("A product that already has bookings cannot be removed from the campaign", 409);
    }
  }
  return nextRows.map((r) => ({ ...r, allocatedQty: booked.get(String(r.product)) || 0 }));
}

/** Makes an update miss if a booking lands between reading the campaign and saving it. */
export function unchangedBookingsFilter(existingRows) {
  const checks = (existingRows || []).map((r) => ({
    products: { $elemMatch: { product: r.product, allocatedQty: Number(r.allocatedQty || 0) } },
  }));
  return checks.length ? { $and: checks } : {};
}

/**
 * `ownProducts` are the requested products that belong to the campaign's store.
 * Already-listed products stay editable even if pre-order was unticked since.
 */
export function assertSellerCanList(rows, ownProducts, existingRows = []) {
  const own = new Map(ownProducts.map((p) => [String(p._id), p]));
  const listed = new Set(existingRows.map((r) => String(r.product)));
  for (const row of rows) {
    const product = own.get(String(row.product));
    if (!product) throw fail("You can only add products from your own store", 403);
    if (!product.isPreorderEligible && !listed.has(String(row.product))) {
      throw fail("Only products marked for pre-order can be added");
    }
  }
}

/** Drops campaigns with nothing to show, so customers never get an empty card. */
export function campaignsWithProducts(campaigns, visibleProducts) {
  const visible = new Set(visibleProducts.map((p) => String(p._id)));
  return campaigns.filter((c) => (c.products || []).some((r) => visible.has(String(r.product))));
}
