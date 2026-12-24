function currency(value) {
  return Number(Number(value || 0).toFixed(2));
}

/** Merchandise-only refundable base (commission-inclusive when lineItems snapshot exists). */
export function calculateReturnedProductAmount(returnItems = [], lineItems = []) {
  if (!Array.isArray(returnItems)) return 0;
  const lineByProductId = new Map(
    (Array.isArray(lineItems) ? lineItems : [])
      .filter((li) => li?.productId && Number(li?.quantity) > 0)
      .map((li) => [String(li.productId), li]),
  );

  return currency(returnItems.reduce((total, item) => {
    const quantity = Math.max(0, Number(item?.quantity || 0));
    const pid = String(item?.product || item?.productId || "");
    const li = pid ? lineByProductId.get(pid) : null;
    if (li && Number(li.itemSubtotal) > 0) {
      return total + (Number(li.itemSubtotal) / Number(li.quantity)) * quantity;
    }
    const price = Math.max(0, Number(item?.price || 0));
    return total + price * quantity;
  }, 0));
}

export default { calculateReturnedProductAmount };
