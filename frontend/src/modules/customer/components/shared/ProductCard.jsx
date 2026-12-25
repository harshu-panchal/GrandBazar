import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { buildProductPath } from "@core/seo/url";
import { Heart, Plus, Minus, Star, Clock, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useWishlist } from "../../context/WishlistContext";
import { useCart } from "../../context/CartContext";
import { useToast } from "@shared/components/ui/Toast";
import { useCartAnimation } from "../../context/CartAnimationContext";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";
import { motion, AnimatePresence } from "framer-motion";

const ProductCard = React.memo(
  ({ product, badge, className, compact = true, neutralBg = true, isSignature = false, horizontal = false }) => {
    const { toggleWishlist: toggleWishlistGlobal, isInWishlist } =
      useWishlist();
    const { cart, addToCart, updateQuantity, removeFromCart } = useCart();
    const { showToast } = useToast();
    const { animateAddToCart, animateRemoveFromCart } = useCartAnimation();

    const navigate = useNavigate();
    const [showHeartPopup, setShowHeartPopup] = React.useState(false);

    const imageRef = React.useRef(null);

    const displayOriginalPrice =
      product?.customerPrice ??
      product?.originalPrice ??
      product?.price ??
      0;
    // Only show the sale price when it is an actual discount. Taking it
    // unconditionally meant a product whose sale price was mis-entered ABOVE
    // its base price advertised the higher figure here while the cart and the
    // order total used the lower one.
    const displayPrice = React.useMemo(() => {
      const sale = Number(
        product?.customerSalePrice ?? product?.salePrice ?? 0,
      );
      const base = Number(
        product?.customerPrice ?? product?.price ?? displayOriginalPrice ?? 0,
      );
      if (sale > 0 && (base <= 0 || sale < base)) return sale;
      return base || 0;
    }, [product, displayOriginalPrice]);

    const defaultVariant = React.useMemo(() => {
      const variants = Array.isArray(product?.variants) ? product.variants : [];
      if (variants.length === 0) return null;

      const displayed = Number(displayPrice);
      const displayedOriginal = Number(displayOriginalPrice);

      const matchesDisplayedPrice = (variant) => {
        const mrp = Number(variant?.customerPrice ?? variant?.price ?? 0);
        const sale = Number(variant?.customerSalePrice ?? variant?.salePrice ?? 0);
        const effective = sale > 0 && sale < mrp ? sale : mrp;

        if (Number.isFinite(displayedOriginal) && displayedOriginal > displayed) {
          // Try to match both (sale + original) when card shows a discount.
          if (effective === displayed && (mrp === displayedOriginal || displayedOriginal === 0)) {
            return true;
          }
        }

        return effective === displayed || mrp === displayed;
      };

      const picked = variants.find(matchesDisplayedPrice) || variants[0];
      const key = String(picked?.sku || picked?.name || "").trim();
      return {
        key,
        name: String(picked?.name || "").trim(),
      };
    }, [product, displayPrice, displayOriginalPrice]);

    const productId = product.id || product._id;
    const variantKey = String(defaultVariant?.key || "").trim();
    const cartKey = `${productId}::${variantKey || ""}`;

    const cartItem = React.useMemo(
      () =>
        cart.find(
          (item) =>
            `${item.id || item._id}::${String(item.variantSku || "").trim()}` ===
            cartKey,
        ),
      [cart, cartKey],
    );
    const quantity = cartItem ? cartItem.quantity : 0;
    const isWishlisted = isInWishlist(product.id || product._id);

    const handleProductClick = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation(); // the ADD button sits inside the clickable card
        navigate(buildProductPath(product));
      },
      [navigate, product],
    );

    const toggleWishlist = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (!isWishlisted) {
          setShowHeartPopup(true);
          setTimeout(() => setShowHeartPopup(false), 1000);
        }

        toggleWishlistGlobal(product);
        showToast(
          isWishlisted
            ? `${product.name} removed from wishlist`
            : `${product.name} added to wishlist`,
          isWishlisted ? "info" : "success",
        );
      },
      [isWishlisted, toggleWishlistGlobal, product, showToast],
    );

    const advanceBooking = product?.advanceBooking || null;
    const bookingLocked = Boolean(advanceBooking && advanceBooking.bookingOpen === false);

    const variantStock = defaultVariant
      ? Number(
          (Array.isArray(product?.variants) ? product.variants : []).find(
            (v) => String(v?.sku || v?.name || "").trim() === variantKey,
          )?.stock ?? 0,
        )
      : null;
    const hasVariants = Array.isArray(product?.variants) && product.variants.length > 0;
    // Check across ALL variants, not just the one auto-picked as "default" —
    // a product shouldn't show as fully out of stock when only the displayed
    // variant happens to be at 0 while others still have stock.
    const isUnavailable =
      product?.isCurrentlyAvailable === false ||
      product?.status === "inactive" ||
      Boolean(product?.isHidden);

    const isOutOfStock = hasVariants
      ? !product.variants.some((v) => Number(v?.stock || 0) > 0)
      : !(Number(product?.stock) > 0);

    const handleAddToCart = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isUnavailable) {
          showToast("This product is currently unavailable", "error");
          return;
        }
        if (isOutOfStock) {
          showToast("This product is out of stock", "error");
          return;
        }
        if (bookingLocked) {
          const opensAt = advanceBooking?.bookingStartAt
            ? new Date(advanceBooking.bookingStartAt).toLocaleString("en-IN")
            : null;
          showToast(
            opensAt
              ? `Booking opens on ${opensAt}`
              : "Advance booking has not started yet",
            "error",
          );
          return;
        }
        if (imageRef.current) {
          animateAddToCart(
            imageRef.current.getBoundingClientRect(),
            product.image,
          );
        }
        addToCart({
          ...product,
          variantSku: variantKey,
          variantName: defaultVariant?.name || "",
          campaignId: advanceBooking?.campaignId || product.campaignId,
          preOrderCampaignId: advanceBooking?.campaignId || product.preOrderCampaignId,
        });
      },
      [
        animateAddToCart,
        product,
        addToCart,
        variantKey,
        defaultVariant?.name,
        bookingLocked,
        advanceBooking,
        showToast,
        isOutOfStock,
        isUnavailable,
      ],
    );

    const handleIncrement = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        updateQuantity(productId, 1, variantKey);
      },
      [updateQuantity, productId, variantKey],
    );

    const handleDecrement = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (quantity === 1) {
          animateRemoveFromCart(product.image);
          removeFromCart(productId, variantKey);
        } else {
          updateQuantity(productId, -1, variantKey);
        }
      },
      [
        quantity,
        animateRemoveFromCart,
        product.image,
        removeFromCart,
        productId,
        updateQuantity,
        variantKey,
      ],
    );

    return (
      <div
        className={cn(
          "flex-shrink-0 w-full rounded-xl sm:rounded-2xl overflow-hidden flex h-full shadow-sm cursor-pointer transition-all duration-300 hover:scale-[1.02]",
          horizontal ? "flex-row" : "flex-col",
          compact
            ? cn("bg-white border-[1.5px] border-brand-50 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.08)]", horizontal ? "max-w-none" : "max-w-[160px] sm:max-w-[190px] md:max-w-[210px] lg:max-w-[220px]")
            : neutralBg
              ? "bg-white border border-slate-100 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.08)]"
              : "bg-primary/10 border border-primary/20",
          className,
        )}
        onClick={handleProductClick}>
        {/* Top Image Section */}
        <div className={cn("relative", horizontal && "w-28 sm:w-32 shrink-0")}>
          {/* Badge (Custom or Discount) */}
          {(badge ||
            product.discount ||
            product.originalPrice > product.price) && (
              <div
                className={cn(
                  "absolute z-10 bg-primary text-primary-foreground font-[900] rounded-md shadow-sm uppercase tracking-wider flex items-center justify-center",
                  compact
                    ? "top-2 left-2 px-1.5 py-0.5 text-[7px]"
                    : "top-2 left-2 px-1 py-0.5 text-[7px] sm:top-3 sm:left-3 sm:px-2 sm:py-1 sm:text-[9px]",
                )}>
                {badge ||
                  product.discount ||
                  `${Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)}% OFF`}
              </div>
            )}
            


          <button
            onClick={toggleWishlist}
            className={cn(
              "absolute z-10 bg-white/90 backdrop-blur-sm rounded-full shadow-lg flex items-center justify-center cursor-pointer hover:bg-white transition-all active:scale-90",
              compact
                ? "top-2 right-2 h-7 w-7"
                : "top-2 right-2 h-6.5 w-6.5 sm:top-3 sm:right-3 sm:h-8 sm:w-8",
            )}>
            <motion.div
              whileTap={{ scale: 0.8 }}
              animate={isWishlisted ? { scale: [1, 1.2, 1] } : {}}>
              <Heart
                size={compact ? 12 : 14}
                className={cn(
                  isWishlisted
                    ? "text-red-500 fill-current"
                    : "text-neutral-400",
                )}
              />
            </motion.div>
          </button>

          <AnimatePresence>
            {showHeartPopup && (
              <motion.div
                initial={{ scale: 0.5, opacity: 1, y: 0 }}
                animate={{ scale: 2, opacity: 0, y: -40 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.8, ease: "easeOut" }}
                className="absolute top-3 right-3 z-50 pointer-events-none text-red-500">
                <Heart size={24} fill="currentColor" />
              </motion.div>
            )}
          </AnimatePresence>

          <div
            className={cn(
              "block w-full overflow-hidden flex items-center justify-center transition-transform duration-500 group-hover:scale-105",
              horizontal ? "h-full min-h-28" : compact ? "aspect-[4/3]" : "aspect-square",
              compact || neutralBg ? "bg-white" : "bg-primary/5"
            )}>
            <img
              ref={imageRef}
              src={applyCloudinaryTransform(product.image)}
              alt={product.name}
              loading="lazy"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {/* Info Section */}
        <div
          className={cn(
            "flex flex-col flex-1",
            compact
              ? cn("p-2 pt-1 gap-0.5", horizontal && "p-3")
              : "bg-white/40 p-1.5 pt-2 sm:p-3 sm:pt-4 gap-0.5",
          )}>
          <div className="flex items-center gap-1 mb-0.5 sm:gap-1.5">
            <div
              className={cn(
                "border-2 border-primary rounded-full flex items-center justify-center",
                compact ? "h-2 w-2" : "h-2.5 w-2.5 sm:h-3.5 sm:w-3.5",
              )}>
              <div
                className={cn(
                  "bg-primary rounded-full",
                  compact ? "h-0.5 w-0.5" : "h-1 w-1",
                )}
              />
            </div>
            <div
              className={cn(
                "bg-brand-50 text-brand-600 font-bold rounded px-1.5 py-0 tracking-wide",
                compact ? "text-[8px]" : "text-[8px] sm:text-[9px]",
              )}>
              {product.weight || "1 unit"}
            </div>
            {Number(product.avgRating ?? product.rating) > 0 && (
              <div
                className={cn(
                  "flex items-center gap-0.5 bg-amber-50 text-amber-700 font-bold rounded px-1 py-0",
                  compact ? "text-[8px]" : "text-[8px] sm:text-[9px]",
                )}>
                <Star size={compact ? 7 : 8} className="fill-amber-400 text-amber-400" />
                <span>{Number(product.avgRating ?? product.rating).toFixed(1)}</span>
              </div>
            )}
            {isSignature && (
              <div className="bg-gradient-to-r from-amber-400 to-orange-500 text-white font-black rounded-sm flex items-center gap-0.5 px-1 py-[1px] sm:px-1.5 sm:py-[2px] ml-auto text-[7px] sm:text-[8px] uppercase tracking-wider shadow-sm">
                <Star size={8} className="fill-white" />
                SIGNATURE
              </div>
            )}
          </div>

          <div className={cn(compact ? "mb-0.5" : "mb-1 sm:mb-2")}>
            <h4
              className={cn(
                "font-[600] text-[#1A1A1A] leading-tight truncate",
                compact ? "text-[10.5px]" : "text-[12px] sm:text-[13px]",
              )}>
              {product.name}
            </h4>
            {(product.sellerId?.shopName || product.sellerId?.name || product.shopName) && (
              <p className={cn(
                  "text-slate-500 font-medium truncate mt-0.5",
                  compact ? "text-[9px]" : "text-[10px] sm:text-[11px]"
              )}>
                By <span className="text-primary font-semibold">{product.sellerId?.shopName || product.sellerId?.name || product.shopName}</span>
              </p>
            )}
          </div>

          {/* Delivery Time / Distance from seller */}
          <div className={cn("flex items-center gap-1 text-gray-500", compact ? "mt-0 mb-1" : "mt-0.5 mb-1 sm:gap-1.5 sm:mt-1 sm:mb-2")}>
            {advanceBooking ? (
              <>
                <Clock size={compact ? 8 : 10} className="text-violet-500 shrink-0" />
                <span
                  className={cn(
                    "font-semibold text-violet-700",
                    compact ? "text-[8px]" : "text-[9px] sm:text-[10px]",
                  )}>
                  {bookingLocked
                    ? `Opens ${advanceBooking.bookingStartAt ? new Date(advanceBooking.bookingStartAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "soon"}`
                    : `Deliver ${advanceBooking.deliveryStartDate ? new Date(advanceBooking.deliveryStartDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "later"}`}
                </span>
              </>
            ) : (() => {
              const rawDistance = product.distance ?? product.distanceKm;
              const distanceKm = Number(rawDistance);
              const hasDistance =
                rawDistance !== null &&
                rawDistance !== undefined &&
                rawDistance !== "" &&
                Number.isFinite(distanceKm);

              if (hasDistance) {
                return (
                  <>
                    <MapPin size={compact ? 8 : 10} className="text-primary/80 shrink-0" />
                    <span
                      className={cn(
                        "font-semibold",
                        compact ? "text-[8px]" : "text-[9px] sm:text-[10px]",
                      )}>
                      {distanceKm < 0.1
                        ? "Very close"
                        : `${distanceKm.toFixed(1)} km away`}
                    </span>
                  </>
                );
              }

              return (
                <>
                  <Clock size={compact ? 8 : 10} className="text-primary/80" />
                  <span
                    className={cn(
                      "font-semibold",
                      compact ? "text-[8px]" : "text-[9px] sm:text-[10px]",
                    )}>
                    {product.deliveryTime || "8-12 mins"}
                  </span>
                </>
              );
            })()}
          </div>

          {/* Price Row / ADD Button Combination for compact */}
          <div className="mt-auto flex items-center justify-between gap-1">
            <div className="flex flex-col">
              <span
                className={cn(
                  "font-[1000] text-[#1A1A1A]",
                  compact ? "text-[11px]" : "text-[13px] sm:text-sm",
                )}>
                ₹{displayPrice}
              </span>
              {Number(displayOriginalPrice) > Number(displayPrice) && (
                <span
                  className={cn(
                    "font-medium text-gray-400 line-through leading-none",
                    compact ? "text-[8px]" : "text-[9px] sm:text-[10px]",
                  )}>
                  ₹{displayOriginalPrice}
                </span>
              )}
            </div>

            {/* ADD Button / Quantity Selector (Always in price row) */}
            <div className="flex">
              {quantity > 0 ? (
                <div
                  className={cn(
                    "flex items-center bg-white border-[1.5px] border-primary rounded-lg p-0.5 justify-between",
                    compact ? "min-w-[60px]" : "min-w-[68px] sm:min-w-[90px] md:min-w-[100px]",
                  )}>
                  <button
                    onClick={handleDecrement}
                    className="p-0.5 px-0.5 text-primary active:scale-90 transition-transform sm:p-1 sm:px-1">
                    <Minus size={compact ? 10 : 12} strokeWidth={3.5} />
                  </button>
                  <span
                    className={cn(
                      "font-black text-primary",
                      compact ? "text-[10px]" : "text-[11px] sm:text-[13px] md:text-sm",
                    )}>
                    {quantity}
                  </span>
                  <button
                    onClick={handleIncrement}
                    className="p-0.5 px-0.5 text-primary active:scale-90 transition-transform sm:p-1 sm:px-1">
                    <Plus size={compact ? 10 : 12} strokeWidth={3.5} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={
                    hasVariants && product.variants.length > 1
                      ? handleProductClick
                      : handleAddToCart
                  }
                  disabled={bookingLocked || isOutOfStock || isUnavailable}
                  className={cn(
                    "bg-white border-[1.5px] border-primary text-primary rounded-lg font-black shadow-sm hover:bg-primary/5 mb-0 transition-all uppercase tracking-wide leading-none active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:border-slate-300 disabled:text-slate-400",
                    compact
                      ? "px-2.5 py-1 text-[10px]"
                      : "px-3.5 py-1.5 text-[11px] sm:px-7 sm:py-2 sm:text-[13px] md:text-sm md:px-8 md:py-2.5",
                  )}>
                  {isUnavailable ? "UNAVAILABLE" : isOutOfStock ? "OUT OF STOCK" : bookingLocked ? "SOON" : "ADD"}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  },
);

export default ProductCard;
