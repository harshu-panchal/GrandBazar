import React, { createContext, useContext, useState, useEffect, useMemo, useRef } from "react";
import { customerApi } from "../services/customerApi";
import { useAuth, registerCustomerLogoutHook } from "../../../core/context/AuthContext";
import {
  resolveCartItemSellerId,
  getCartSellerIds,
} from "../../../shared/utils/couponEligibility";
import { toast } from "sonner";

// Survive Vite HMR: re-evaluating this module must not create a new context
// identity, or consumers throw "Cannot destructure ... as it is undefined"
// against the still-mounted CartProvider's old context object.
const CartContext =
  globalThis.__zintoCartContext ??
  (globalThis.__zintoCartContext = createContext());

export const useCart = () => useContext(CartContext);

function resolveIncomingSellerId(product) {
  return resolveCartItemSellerId(product);
}

export const CartProvider = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [cart, setCart] = useState(() => {
    try {
      const savedCart = localStorage.getItem("cart");
      return savedCart ? JSON.parse(savedCart) : [];
    } catch (error) {
      console.error("Failed to load cart from localStorage", error);
      return [];
    }
  });

  const [loading, setLoading] = useState(false);
  const pendingRequestsRef = React.useRef(0);
  const lsDebounceRef = useRef(null);
  const latestCartRef = useRef(cart);
  const hasModifiedCartRef = useRef(false);
  const isLoggingOutRef = useRef(false);

  useEffect(() => {
    latestCartRef.current = cart;
  }, [cart]);

  const [fulfillmentType, setFulfillmentType] = useState("instant");
  const [selectedTimeSlot, setSelectedTimeSlot] = useState("now");
  const [schedulePayload, setSchedulePayload] = useState(null);

  const primarySellerId = useMemo(() => {
    const item = cart[0];
    return item?.sellerId?._id || item?.sellerId || item?.storeId || null;
  }, [cart]);

  const setSchedule = (payload) => {
    setSchedulePayload(payload);
    setFulfillmentType(payload?.fulfillmentType || "instant");
    setSelectedTimeSlot(payload?.timeSlot || "now");
  };

  // The chosen slot is scoped to whichever store's cart it was picked for —
  // switching to a different store's items invalidates it rather than
  // silently carrying a stale window/date into the new checkout.
  const prevSellerIdRef = useRef(primarySellerId);
  useEffect(() => {
    if (prevSellerIdRef.current !== primarySellerId) {
      prevSellerIdRef.current = primarySellerId;
      setFulfillmentType("instant");
      setSelectedTimeSlot("now");
      setSchedulePayload(null);
    }
  }, [primarySellerId]);

  // Clear cart locally when user logs out is handled by the useEffect dependency on isAuthenticated
  const normalizeBackendCart = (items) => {
    if (!items) return [];
    return items.map((item) => {
      const product = item.productId;
      const variantKey = String(item.variantSku || "").trim();
      const { price, salePrice, variantName } = resolveVariantPricing(product, variantKey);
      const sellerId =
        product?.sellerId?._id || product?.sellerId || product?.branch?._id || product?.branch || null;
      return {
        ...product,
        id: product?._id, // Normalize ID
        sellerId: sellerId ? String(sellerId) : product?.sellerId,
        quantity: item.quantity,
        variantSku: variantKey,
        variantName,
        price,
        salePrice,
        image: product?.mainImage, // Handle mapping for frontend
        isUnavailable: Boolean(item.isUnavailable) || product?.isCurrentlyAvailable === false || product?.status === "inactive" || Boolean(product?.isHidden),
        unavailableReason: item.unavailableReason || (product?.isCurrentlyAvailable === false ? "Currently unavailable from store" : (product?.status === "inactive" || product?.isHidden ? "This item is no longer available" : "")),
        // Pre-order campaign association — resolved and persisted server-side
        // (backend/app/controller/cartController.js). Drives Cart/Checkout's
        // Scheduling Page mode; see CheckoutPage.jsx.
        campaignId: item.campaignId || null,
        advanceBooking: item.advanceBooking || null,
      };
    });
  };

  // Cart items store the customer-facing, commission-inclusive price (what
  // the customer actually pays), not the seller's raw entered price — falls
  // back to raw price/salePrice only when customerPrice hasn't been
  // computed yet (e.g. a product created before the backfill ran).
  // A single unnamed option keeps its size in `weight`, as on the order screens.
  const sizeWithoutName = (product) =>
    (product?.variants?.length || 0) <= 1 ? String(product?.weight || "").trim() : "";

  const resolveVariantPricing = (product, variantSku = "") => {
    const normalizedKey = String(variantSku || "").trim();
    if (!normalizedKey) {
      return {
        price: Number(product?.customerPrice ?? product?.price ?? 0),
        salePrice: Number(product?.customerSalePrice ?? product?.salePrice ?? 0),
        variantName: sizeWithoutName(product),
      };
    }

    const variants = Array.isArray(product?.variants) ? product.variants : [];
    const hit = variants.find((v) => {
      const sku = String(v?.sku || "").trim();
      const name = String(v?.name || "").trim();
      return (sku && sku === normalizedKey) || (!sku && name === normalizedKey) || name === normalizedKey;
    });
    return {
      price: Number(hit?.customerPrice ?? hit?.price ?? product?.customerPrice ?? product?.price ?? 0),
      salePrice: Number(hit?.customerSalePrice ?? hit?.salePrice ?? 0),
      variantName: String(hit?.name || "").trim() || sizeWithoutName(product),
    };
  };

  const syncCart = (backendItems) => {
    // Only update state from backend if no more pending optimistic updates
    if (pendingRequestsRef.current === 0) {
      setCart(normalizeBackendCart(backendItems));
    }
  };

  const fetchCart = async () => {
    if (isAuthenticated) {
      setLoading(true);
      try {
        const response = await customerApi.getCart();
        setCart(normalizeBackendCart(response.data.result.items));
      } catch (error) {
        console.error("Failed to fetch cart from backend", error);
      } finally {
        setLoading(false);
      }
    }
  };

  // Fetch cart from backend on mount or authentication change (merging any guest items)
  useEffect(() => {
    if (isAuthenticated) {
      isLoggingOutRef.current = false;
      const syncGuestThenFetch = async () => {
        try {
          const raw = localStorage.getItem("cart");
          localStorage.removeItem("cart");
          const guestItems = raw ? JSON.parse(raw) : [];
          if (Array.isArray(guestItems) && guestItems.length > 0) {
            for (const item of guestItems) {
              const productId = item?.id || item?._id || item?.productId;
              if (!productId) continue;
              await customerApi.addToCart({
                productId,
                variantSku: String(item.variantSku || "").trim(),
                quantity: Math.max(1, Number(item.quantity) || 1),
              }).catch(() => {});
            }
          }
        } catch {
          // Ignore malformed guest cart in localStorage
        }
        await fetchCart();
      };
      syncGuestThenFetch();
    } else {
      if (isLoggingOutRef.current) {
        localStorage.removeItem("cart");
        setCart([]);
        return;
      }
      // Clear cart state and load from local storage for guests
      try {
        const savedCart = localStorage.getItem("cart");
        setCart(savedCart ? JSON.parse(savedCart) : []);
      } catch (error) {
        setCart([]);
      }
    }
  }, [isAuthenticated]);

  // Persist cart to DB and remove from browser localStorage before logout clears the auth token
  useEffect(() => {
    if (!isAuthenticated) return undefined;

    return registerCustomerLogoutHook(async ({ skipDbSync = false } = {}) => {
      isLoggingOutRef.current = true;
      clearTimeout(lsDebounceRef.current);

      const currentCart = Array.isArray(latestCartRef.current)
        ? latestCartRef.current
        : [];
      if (!skipDbSync && (currentCart.length > 0 || hasModifiedCartRef.current)) {
        const items = currentCart
          .map((item) => ({
            productId: item?.id || item?._id || item?.productId,
            variantSku: String(item?.variantSku || "").trim(),
            quantity: Math.max(1, Number(item?.quantity) || 1),
          }))
          .filter((item) => Boolean(item.productId));

        await customerApi.syncCart(items);
        hasModifiedCartRef.current = false;
      }

      localStorage.removeItem("cart");
      setCart([]);
      setFulfillmentType("instant");
      setSelectedTimeSlot("now");
      setSchedulePayload(null);
    });
  }, [isAuthenticated]);

  // Save local cart to localStorage (fallback/guest mode) — debounced to 300 ms
  useEffect(() => {
    if (isAuthenticated || isLoggingOutRef.current) return; // backend is source of truth

    clearTimeout(lsDebounceRef.current);
    lsDebounceRef.current = setTimeout(() => {
      if (!isLoggingOutRef.current) {
        localStorage.setItem("cart", JSON.stringify(cart));
      }
    }, 300);

    return () => {
      if (isAuthenticated || isLoggingOutRef.current) return;
      // Flush on unmount — no data loss
      clearTimeout(lsDebounceRef.current);
      localStorage.setItem("cart", JSON.stringify(cart));
    };
  }, [cart, isAuthenticated]);

  const addToCart = async (product) => {
    const booking = product?.advanceBooking;
    if (booking && booking.bookingOpen === false) {
      const opensAt = booking.bookingStartAt
        ? new Date(booking.bookingStartAt).toLocaleString("en-IN")
        : null;
      toast.error(
        opensAt
          ? `Advance booking opens on ${opensAt}. Cannot add to cart yet.`
          : "Advance booking has not started for this product yet.",
      );
      return;
    }

    if (
      product?.isCurrentlyAvailable === false ||
      product?.status === "inactive" ||
      Boolean(product?.isHidden)
    ) {
      toast.error("This product is currently unavailable");
      return { ok: false };
    }

    const variantSku = String(product?.variantSku || product?.variantName || "").trim();
    const id = product.id || product._id;
    const key = `${id}::${variantSku || ""}`;
    const { price, salePrice, variantName } = resolveVariantPricing(product, variantSku);
    const incomingSellerId = resolveIncomingSellerId(product);
    const existingSellerIds = getCartSellerIds(cart);
    const hasOtherStoreItems =
      Boolean(incomingSellerId) &&
      existingSellerIds.some((sellerId) => sellerId && sellerId !== incomingSellerId);

    if (hasOtherStoreItems) {
      let confirmed = false;
      try {
        confirmed = window.confirm(
          "Your cart has items from another store. Clear those items and add this product?",
        );
      } catch {
        // Some WebView shells throw/suppress window.confirm entirely — treat
        // that the same as a decline rather than silently proceeding.
        confirmed = false;
      }
      if (!confirmed) {
        toast.error("Item not added — your cart still has items from another store.");
        return { ok: false };
      }
    }

    if (!isAuthenticated) {
      isLoggingOutRef.current = false;
    } else {
      hasModifiedCartRef.current = true;
    }
    // Optimistic UI update for instant feedback (single-store cart only)
    setCart((prev) => {
      const sameStorePrev = incomingSellerId
        ? prev.filter((item) => {
            const itemSellerId = resolveCartItemSellerId(item);
            // Keep lines without seller id only if we couldn't resolve incoming either
            if (!itemSellerId) return !incomingSellerId;
            return itemSellerId === incomingSellerId;
          })
        : prev;

      const qty = Math.max(1, Number(product?.quantity) || 1);
      const existingItem = sameStorePrev.find(
        (item) => `${item.id || item._id}::${String(item.variantSku || "").trim()}` === key,
      );
      if (existingItem) {
        return sameStorePrev.map((item) =>
          `${item.id || item._id}::${String(item.variantSku || "").trim()}` === key
            ? { ...item, quantity: item.quantity + qty }
            : item,
        );
      }

      return [
        ...sameStorePrev,
        {
          ...product,
          id,
          sellerId: incomingSellerId || product.sellerId,
          variantSku,
          variantName,
          price,
          salePrice,
          quantity: qty,
          image: product.image || product.mainImage,
        },
      ];
    });

    // Skip store-replace toast when caller (e.g. advance booking page) shows its own success toast.
    const skipStoreReplaceToast = Boolean(product?.advanceBooking);
    if (hasOtherStoreItems && !skipStoreReplaceToast) {
      toast.message("Cart updated for one store", {
        description: "Items from the previous store were removed.",
      });
    }

    let replacedOtherSellerItems = hasOtherStoreItems;
    if (isAuthenticated) {
      const qty = Math.max(1, Number(product?.quantity) || 1);
      pendingRequestsRef.current += 1;
      try {
        const response = await customerApi.addToCart({
          productId: id,
          variantSku,
          quantity: qty,
        });
        pendingRequestsRef.current -= 1;
        const result = response.data.result || {};
        if (result.replacedOtherSellerItems) {
          replacedOtherSellerItems = true;
        }
        if (result.replacedOtherSellerItems && !hasOtherStoreItems && !skipStoreReplaceToast) {
          toast.message("Cart updated for one store", {
            description: "Items from the previous store were removed.",
          });
        }
        await syncCart(result.items);
      } catch (error) {
        pendingRequestsRef.current -= 1;
        console.error("Error adding to cart on backend", error);
        toast.error(error?.response?.data?.message || "Failed to add item to cart");
        // Re-fetch entire cart to ensure consistency on error
        if (pendingRequestsRef.current === 0) {
          await fetchCart();
        }
        throw error;
      }
    }

    return { ok: true, replacedOtherSellerItems };
  };

  const removeFromCart = async (productId, variantSku = "") => {
    const normalizedVariantSku = String(variantSku || "").trim();
    const key = `${productId}::${normalizedVariantSku || ""}`;

    // Optimistic update (remove only the matching line when variantSku is provided).
    setCart((prev) =>
      prev.filter(
        (item) =>
          `${item.id || item._id}::${String(item.variantSku || "").trim()}` !==
          key,
      ),
    );

    if (isAuthenticated) {
      hasModifiedCartRef.current = true;
      pendingRequestsRef.current += 1;
      try {
        const response = await customerApi.removeFromCart(
          productId,
          normalizedVariantSku,
        );
        pendingRequestsRef.current -= 1;
        await syncCart(response.data.result.items);
      } catch (error) {
        pendingRequestsRef.current -= 1;
        console.error("Error removing from cart on backend", error);
        if (pendingRequestsRef.current === 0) {
          await fetchCart();
        }
      }
    }
  };

  const updateQuantity = async (productId, delta, variantSku = "") => {
    const normalizedVariantSku = String(variantSku || "").trim();
    const key = `${productId}::${normalizedVariantSku || ""}`;
    const currentItem = cart.find(
      (item) =>
        `${item.id || item._id}::${String(item.variantSku || "").trim()}` === key,
    );
    if (!currentItem) return;

    const newQty = Math.max(0, currentItem.quantity + delta);

    if (newQty === 0) {
      removeFromCart(productId, normalizedVariantSku);
      return;
    }

    // Optimistic update
    setCart((prev) =>
      prev.map((item) => {
        if (
          `${item.id || item._id}::${String(item.variantSku || "").trim()}` ===
          key
        ) {
          return { ...item, quantity: newQty };
        }
        return item;
      }),
    );

    if (isAuthenticated) {
      hasModifiedCartRef.current = true;
      pendingRequestsRef.current += 1;
      try {
        const response = await customerApi.updateCartQuantity({
          productId,
          quantity: newQty,
          variantSku: normalizedVariantSku,
        });
        pendingRequestsRef.current -= 1;
        await syncCart(response.data.result.items);
      } catch (error) {
        pendingRequestsRef.current -= 1;
        console.error("Error updating quantity on backend", error);
        toast.error(error?.response?.data?.message || "Could not update quantity");
        if (pendingRequestsRef.current === 0) {
          await fetchCart();
        }
      }
    }
  };

  const clearCart = async () => {
    if (isAuthenticated) {
      hasModifiedCartRef.current = true;
      try {
        await customerApi.clearCart();
        setCart([]);
      } catch (error) {
        console.error("Error clearing cart on backend", error);
      }
    } else {
      setCart([]);
    }
    setFulfillmentType("instant");
    setSelectedTimeSlot("now");
    setSchedulePayload(null);
  };

  const cartTotal = Math.round((cart.reduce((total, item) => {
    const unit =
      Number(item.salePrice || 0) > 0 && Number(item.salePrice) < Number(item.price || 0)
        ? Number(item.salePrice)
        : Number(item.price || 0);
    return total + unit * Number(item.quantity || 0);
  }, 0)) * 100) / 100;
  const cartCount = cart.reduce((total, item) => total + item.quantity, 0);

  const cartValue = useMemo(() => ({
    cart,
    addToCart,
    removeFromCart,
    updateQuantity,
    clearCart,
    cartTotal,
    cartCount,
    loading,
    primarySellerId,
    fulfillmentType,
    selectedTimeSlot,
    schedulePayload,
    setSchedule,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [cart, cartTotal, cartCount, loading, primarySellerId, fulfillmentType, selectedTimeSlot, schedulePayload]);

  return (
    <CartContext.Provider value={cartValue}>
      {children}
    </CartContext.Provider>
  );
};
