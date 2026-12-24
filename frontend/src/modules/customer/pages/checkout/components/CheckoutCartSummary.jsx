import React from "react";
import { Plus, Minus } from "lucide-react";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";
import { isProductNonRefundable } from "../../../utils/productInfo";
import { fmt } from "./CheckoutPricingBreakdown";

/**
 * CheckoutCartSummary
 *
 * Props:
 *   cart              – array of cart items
 *   onUpdateQuantity  – (id, delta, variantSku) => void
 *   onRemoveFromCart  – (id, variantSku) => void
 *   onMoveToWishlist  – (item) => void
 *   showAll           – boolean (currently unused — all items shown)
 *   onToggleShowAll   – () => void
 */
const CheckoutCartSummary = React.memo(function CheckoutCartSummary({
  cart,
  onUpdateQuantity,
  onRemoveFromCart,
  onMoveToWishlist,
}) {
  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 space-y-4">
      {cart.map((item) => (
        <div
          key={`${item.id}::${String(item.variantSku || "").trim()}`}
          className="flex items-start gap-3 pb-4 border-b border-slate-100 last:border-0 last:pb-0">
          <div className="h-20 w-20 rounded-xl overflow-hidden bg-slate-50 flex-shrink-0">
            <img
              src={applyCloudinaryTransform(item.image)}
              alt={item.name}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className={`font-bold mb-1 ${item.isUnavailable ? "text-slate-400 line-through" : "text-slate-800"}`}>
              {item.name}
            </h4>
            {item.isUnavailable && (
              <div className="mb-1.5 flex items-center gap-2 flex-wrap">
                <span className="inline-block px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-black uppercase tracking-wider">
                  {item.unavailableReason || "Product unavailable"}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveFromCart(item.id, item.variantSku)}
                  className="text-[11px] font-bold text-rose-600 underline hover:text-rose-700"
                >
                  Remove
                </button>
              </div>
            )}
            {isProductNonRefundable(item) && (
              <span className="inline-block mb-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-black uppercase tracking-wider">
                Non-Refundable
              </span>
            )}
            {(item.variantName || item.variantSku) && (
              <p className="text-xs text-slate-500 mb-1">
                Variant: {item.variantName || item.variantSku}
              </p>
            )}
            {item.weight && (
              <p className="text-xs text-slate-500 mb-1">
                Weight: {item.weight}
              </p>
            )}
            <button
              onClick={() => onMoveToWishlist(item)}
              className="text-xs text-slate-500 underline hover:text-primary transition-colors">
              Move to wishlist
            </button>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex items-center gap-2 bg-primary rounded-lg px-2 py-1">
              <button
                onClick={() =>
                  item.quantity > 1
                    ? onUpdateQuantity(item.id, -1, item.variantSku)
                    : onRemoveFromCart(item.id, item.variantSku)
                }
                className="text-white p-1 hover:bg-white/20 rounded transition-colors">
                <Minus size={14} strokeWidth={3} />
              </button>
              <span className="text-white font-bold min-w-[20px] text-center">
                {item.quantity}
              </span>
              <button
                onClick={() => onUpdateQuantity(item.id, 1, item.variantSku)}
                className="text-white p-1 hover:bg-white/20 rounded transition-colors">
                <Plus size={14} strokeWidth={3} />
              </button>
            </div>
            {(() => {
              const mrp = Number(item.price || 0);
              const sale = Number(item.salePrice || 0);
              const qty = Math.max(0, Number(item.quantity || 0));
              const hasDiscount =
                Number.isFinite(mrp) &&
                Number.isFinite(sale) &&
                sale > 0 &&
                sale < mrp;
              const unit = hasDiscount ? sale : mrp;
              // Formatted the same way as the order summary below. Rounding to
              // a whole rupee here made the line read 173 against an item total
              // of 172.50 for the very same item.
              const total = fmt(unit * qty);
              const totalMrp = fmt(mrp * qty);
              return (
                <div className="text-right leading-tight">
                  <p className="text-base font-black text-slate-800">₹{total}</p>
                  {hasDiscount && (
                    <p className="text-[11px] font-bold text-slate-400 line-through">
                      ₹{totalMrp}
                    </p>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      ))}
    </div>
  );
});

export default CheckoutCartSummary;
