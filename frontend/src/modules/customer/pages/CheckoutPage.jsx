import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import Lottie from "lottie-react";
import { useInViewAnimation } from "@/core/hooks/useInViewAnimation";
import { useCart } from "../context/CartContext";
import { useAuth } from "../../../core/context/AuthContext";
import { useWishlist } from "../context/WishlistContext";
import { customerApi } from "../services/customerApi";
import { useLocation as useAppLocation } from "../context/LocationContext";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";
import { cn } from "@/lib/utils";
import {
  MapPin,
  Clock,
  CreditCard,
  Banknote,
  ChevronRight,
  ChevronLeft,
  Gift,
  ShoppingBag,
  ChevronDown,
  ChevronUp,
  Heart,
  Truck,
  Tag,
  Sparkles,
  Plus,
  Minus,
  Search,
  X,
  Clipboard,
  Check,
  Contact2,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@shared/components/ui/Toast";
import { openRazorpayCheckout } from "@shared/hooks/useRazorpayCheckout";
import { useSettings } from "@core/context/SettingsContext";
import SlideToPay from "../components/shared/SlideToPay";
import { getCachedGeocode, setCachedGeocode } from "@/core/utils/geocodeCache";
import {
  getOrderSocket,
  joinOrderRoom,
  leaveOrderRoom,
  onOrderStatusUpdate,
} from "@/core/services/orderSocket";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";


// Sub-components
import CheckoutAddressSection from "./checkout/components/CheckoutAddressSection";

import CheckoutCartSummary from "./checkout/components/CheckoutCartSummary";
import CheckoutProductDisclaimers from "./checkout/components/CheckoutProductDisclaimers";
import { isProductNonRefundable } from "../utils/productInfo";
import CheckoutPricingBreakdown from "./checkout/components/CheckoutPricingBreakdown";
import CheckoutPaymentSelector from "./checkout/components/CheckoutPaymentSelector";
import CheckoutCouponSection from "./checkout/components/CheckoutCouponSection";
import {
  filterCouponsForCart,
  getCartSellerIds,
  isSellerCoupon,
  isSellerCouponEligibleForCart,
  resolveCartItemSellerId,
} from "@shared/utils/couponEligibility";
import CheckoutRecommendedProducts from "./checkout/components/CheckoutRecommendedProducts";
import CheckoutWishlistSection from "./checkout/components/CheckoutWishlistSection";
import CheckoutOrderSuccess from "./checkout/components/CheckoutOrderSuccess";
import FulfillmentMethodPicker from "../components/checkout/FulfillmentMethodPicker";
import MapPicker from "@shared/components/MapPicker";
import DeliverySlotPicker from "../components/checkout/DeliverySlotPicker";
import {
  formatIndiaPhoneForDisplay,
  getCustomerDisplayName,
  getCustomerPhoneForDisplay,
} from "@/shared/utils/customerProfile";
import { formatOrderId } from "@/shared/utils/orderId";

const EMPTY_CHECKOUT_ADDRESS = {
  type: "Home",
  name: "",
  address: "",
  landmark: "",
  city: "",
  phone: "",
};

function buildCheckoutAddressFromSources({
  user,
  savedAddresses = [],
  currentLocation,
  // Whether currentLocation actually holds a resolved device/GPS fix.
  // currentLocation starts as UNSET_LOCATION ({ name: "Select your
  // location", latitude: null, longitude: null }) before hydration/GPS
  // resolves, and `.name` is truthy even for that placeholder string — so
  // this must gate the fallback below, not a plain `currentLocation?.name`
  // check, or checkout can show "Select your location" as the address.
  hasValidLocation = false,
  previous,
}) {
  const primarySaved = Array.isArray(savedAddresses)
    ? savedAddresses.find((a) => a.isCurrent) || savedAddresses[0]
    : null;

  const displayName = getCustomerDisplayName(user);
  const displayPhone = getCustomerPhoneForDisplay(user);

  if (hasValidLocation && currentLocation?.name) {
    return {
      type: previous?.type || "Home",
      name: displayName || previous?.name || "",
      address: currentLocation.name,
      landmark: "",
      city: [currentLocation.city, currentLocation.state, currentLocation.pincode]
        .filter(Boolean)
        .join(", "),
      phone: displayPhone || previous?.phone || "",
      ...(typeof currentLocation.latitude === "number" &&
      typeof currentLocation.longitude === "number"
        ? {
            location: {
              lat: currentLocation.latitude,
              lng: currentLocation.longitude,
            },
          }
        : {}),
    };
  }

  if (primarySaved?.address) {
    return {
      type: primarySaved.label || "Home",
      name: displayName || primarySaved.name || previous?.name || "",
      address: primarySaved.address || "",
      landmark: primarySaved.landmark || "",
      city:
        [primarySaved.city, primarySaved.pincode].filter(Boolean).join(" - ") ||
        [currentLocation?.city, currentLocation?.pincode].filter(Boolean).join(" - ") ||
        "",
      phone: formatIndiaPhoneForDisplay(primarySaved.phone || displayPhone) || previous?.phone || "",
      ...(primarySaved.id ? { id: primarySaved.id } : {}),
      ...(primarySaved.placeId ? { placeId: primarySaved.placeId } : {}),
      ...(primarySaved.location ? { location: primarySaved.location } : {}),
    };
  }

  return {
    ...EMPTY_CHECKOUT_ADDRESS,
    ...(previous || {}),
    name: displayName || previous?.name || "",
    phone: displayPhone || previous?.phone || "",
  };
}

// Must match the server's /^[a-zA-Z0-9-]{32,64}$/ idempotency-key format.
const generateCheckoutIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const rand = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");
  return `${Date.now().toString(36)}-${rand()}-${rand()}-${rand()}-${rand()}`;
};

const CheckoutPage = () => {
  const {
    cart,
    addToCart,
    cartTotal,
    cartCount,
    updateQuantity,
    removeFromCart,
    clearCart,
    primarySellerId,
    fulfillmentType,
    selectedTimeSlot,
    schedulePayload,
    setSchedule,
  } = useCart();
  // Pre-order lines carry a campaignId (set by the server); a cart never mixes campaigns; regular items from the same store may ride along in the pre-order window.
  const preorderItem = cart.find((item) => item.campaignId);
  const preorderSlotReady =
    !preorderItem ||
    (schedulePayload?.campaignId === preorderItem.campaignId && Boolean(schedulePayload?.windowLabel));
  useEffect(() => {
    if (!preorderItem && fulfillmentType === "preorder") setSchedule(null);
  }, [preorderItem, fulfillmentType]); // eslint-disable-line react-hooks/exhaustive-deps
  const { wishlist, addToWishlist, fetchFullWishlist, isFullDataFetched } =
    useWishlist();
  const { showToast } = useToast();
  const { user, isAuthenticated } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();

  const wishlistSectionRef = useRef(null);
  const wishlistFetchedRef = useRef(false);

  // useInViewAnimation for floating/particle animation containers
  const { ref: emptyCartAnimRef, isVisible: emptyCartVisible } = useInViewAnimation();

  // Lazy-load wishlist via IntersectionObserver
  useEffect(() => {
    if (!isAuthenticated) return;
    if (!("IntersectionObserver" in window)) {
      if (!wishlistFetchedRef.current) {
        wishlistFetchedRef.current = true;
        fetchFullWishlist();
      }
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !wishlistFetchedRef.current) {
          wishlistFetchedRef.current = true;
          fetchFullWishlist();
          observer.disconnect();
        }
      },
      { rootMargin: "200px" }
    );

    if (wishlistSectionRef.current) observer.observe(wishlistSectionRef.current);
    return () => observer.disconnect();
  }, [isAuthenticated]);

  const {
    savedAddresses: locationSavedAddresses,
    currentLocation,
    refreshLocation,
    isFetchingLocation,
    updateLocation,
    hasValidLocation,
  } = useAppLocation();
  const [fulfillmentMethod, setFulfillmentMethod] = useState("platform_logistics");
  const [isScheduleSheetOpen, setIsScheduleSheetOpen] = useState(false);

  useEffect(() => {
    if (isScheduleSheetOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isScheduleSheetOpen]);
  const [selectedPayment, setSelectedPayment] = useState("cash");
  const [selectedTip, setSelectedTip] = useState(0);
  const [showAllCartItems, setShowAllCartItems] = useState(false);
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  // Populated by the pre-flight stock check; renders as a persistent
  // banner above the slider so the customer knows exactly which items
  // to remove instead of relying on the toast.
  const [unavailableItems, setUnavailableItems] = useState([]);
  // Clear the banner as soon as the customer edits the cart — a new
  // slide attempt will re-run the pre-check anyway, and stale warnings
  // for items they've already removed would be misleading.
  const cartSignature = cart
    .map((c) => `${c.id || c._id}:${c.variantSku || ""}:${c.quantity}`)
    .join("|");
  useEffect(() => {
    setUnavailableItems([]);
  }, [cartSignature]);
  const [selectedCoupon, setSelectedCoupon] = useState(null);
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [isResolvingAddressCoords, setIsResolvingAddressCoords] = useState(false);
  const [isCouponModalOpen, setIsCouponModalOpen] = useState(false);
  const [useWallet, setUseWallet] = useState(false);
  const [walletAmountToUse, setWalletAmountToUse] = useState(0);
  const [isAddonRecommendation, setIsAddonRecommendation] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [orderId, setOrderId] = useState(null);
  const [pricingPreview, setPricingPreview] = useState(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  // Set when checkoutPreview fails — most commonly the seller is outside the
  // customer's delivery address (serviceRadius check in checkoutPricingService).
  // Blocks slide-to-pay with the server's own message instead of leaving the
  // button silently stuck in a loading state.
  const [previewError, setPreviewError] = useState(null);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const postOrderNavigateRef = useRef(null);
  const previewDebounceRef = useRef(null);
  // One Idempotency-Key per distinct checkout payload. It is kept across a
  // timeout/network drop (no server answer) so a retry resolves to the order
  // that may already have been created instead of placing a second one.
  const checkoutAttemptRef = useRef({ key: null, signature: null });
  const [currentAddress, setCurrentAddress] = useState(EMPTY_CHECKOUT_ADDRESS);
  const [isEditAddressOpen, setIsEditAddressOpen] = useState(false);
  const [editAddressForm, setEditAddressForm] = useState(EMPTY_CHECKOUT_ADDRESS);
  const [showRecipientForm, setShowRecipientForm] = useState(false);
  const [recipientData, setRecipientData] = useState({
    completeAddress: "",
    landmark: "",
    pincode: "",
    name: "",
    phone: "",
  });
  const [savedRecipient, setSavedRecipient] = useState(null);
  const [mapPinTarget, setMapPinTarget] = useState(null); // "address" | "recipient"
  const [recommendedProducts, setRecommendedProducts] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const availableCoupons = useMemo(
    () => filterCouponsForCart(coupons, cart),
    [coupons, cart],
  );
  const [manualCode, setManualCode] = useState("");
  const [emptyBoxData, setEmptyBoxData] = useState(null);

  // Dynamically load empty-box Lottie only when cart is empty
  useEffect(() => {
    if (cart.length === 0) {
      import("../../../assets/lottie/Empty box.json")
        .then((m) => setEmptyBoxData(m.default))
        .catch(() => {});
    }
  }, [cart.length === 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const paymentMethods = [
    ...(settings?.onlineEnabled === false
      ? []
      : [
          {
            id: "online",
            label: "Pay Online",
            icon: CreditCard,
            sublabel: "UPI / Cards / NetBanking",
          },
        ]),
    ...(settings?.codEnabled === false
      ? []
      : [
          {
            id: "cash",
            label: "Cash on Delivery",
            icon: Banknote,
            sublabel: "Pay after delivery",
          },
        ]),
  ];

  const tipAmounts = [
    { value: 0, label: "No Tip" },
    { value: 10, label: "Rs.10" },
    { value: 20, label: "Rs.20" },
    { value: 30, label: "Rs.30" },
  ];

  const discountAmount = selectedCoupon
    ? selectedCoupon.discountAmount || selectedCoupon.discount || 0
    : 0;

  const RECIPIENT_STORAGE_KEY = "appzeto_checkout_recipient_v1";

  // Derived display values for primary delivery card
  const displayName = savedRecipient?.name || currentAddress.name || getCustomerDisplayName(user) || "Add name";
  const displayPhone =
    savedRecipient?.phone ||
    formatIndiaPhoneForDisplay(currentAddress.phone) ||
    getCustomerPhoneForDisplay(user) ||
    "Add phone";
  const displayAddress = savedRecipient
    ? `${savedRecipient.completeAddress}${savedRecipient.landmark ? `, ${savedRecipient.landmark}` : ""}${savedRecipient.pincode ? ` - ${savedRecipient.pincode}` : ""}`
    : [currentAddress.address, currentAddress.landmark, currentAddress.city]
        .filter(Boolean)
        .join(", ") || "Add delivery address";

  useEffect(() => {
    const next = buildCheckoutAddressFromSources({
      user,
      savedAddresses: locationSavedAddresses,
      currentLocation,
      hasValidLocation,
      previous: null,
    });

    setCurrentAddress((prev) => {
      const hasSavedAddress = Array.isArray(locationSavedAddresses) && locationSavedAddresses.length > 0;
      const shouldAdoptSaved = hasSavedAddress && !prev.id && next.address;
      const shouldInitialFill = !prev.address && (next.address || next.name || next.phone);

      if (shouldAdoptSaved || shouldInitialFill) {
        setEditAddressForm(next);
        return next;
      }

      return {
        ...prev,
        name: prev.name || next.name || getCustomerDisplayName(user) || "",
        phone:
          prev.phone ||
          next.phone ||
          getCustomerPhoneForDisplay(user) ||
          "",
      };
    });
    // hasValidLocation flips from false->true once GPS/reverse-geocoding
    // resolves — re-run so the "no saved address" fallback can pick up the
    // real current location instead of staying on the empty state forever.
  }, [user, locationSavedAddresses, currentLocation, hasValidLocation]);

  useEffect(() => {
    if (!paymentMethods.length) return;
    const exists = paymentMethods.some((method) => method.id === selectedPayment);
    if (!exists) {
      setSelectedPayment(paymentMethods[0].id);
    }
  }, [paymentMethods, selectedPayment]);

  useEffect(() => {
    // Matches the server: at least ₹1 stays payable.
    if (useWallet && user?.walletBalance && pricingPreview?.grandTotal) {
      const maxAvailable = Number(user.walletBalance || 0);
      const totalToPay = Math.max(0, Number(pricingPreview.grandTotal || 0) - 1);
      setWalletAmountToUse(Math.min(maxAvailable, totalToPay));
    } else {
      setWalletAmountToUse(0);
    }
  }, [useWallet, user?.walletBalance, pricingPreview?.grandTotal]);

  const finalAmountToPay = Math.max(0, (pricingPreview?.grandTotal || 0) - walletAmountToUse);
  const isCodPayment = selectedPayment === "cash";
  const slideCtaText = finalAmountToPay === 0
    ? "Place Free Order"
    : isCodPayment
      ? "Slide to Place Order"
      : "Slide to Pay";

  const buildAddressForOrder = () => {
    if (savedRecipient) {
      return {
        type: "Other",
        name: savedRecipient.name,
        address: savedRecipient.completeAddress,
        landmark: savedRecipient.landmark || "",
        city: savedRecipient.pincode ? `${savedRecipient.pincode}` : "",
        phone: savedRecipient.phone,
        // The receiver's own pin, never the orderer's GPS.
        location: savedRecipient.location,
      };
    }

    const addrLoc = currentAddress?.location;
    const hasAddrLoc =
      addrLoc &&
      typeof addrLoc.lat === "number" &&
      typeof addrLoc.lng === "number" &&
      Number.isFinite(addrLoc.lat) &&
      Number.isFinite(addrLoc.lng);

    return {
      ...currentAddress,
      location: hasAddrLoc ? { lat: addrLoc.lat, lng: addrLoc.lng } : undefined,
    };
  };

  const handleSaveRecipient = () => {
    if (
      !recipientData.completeAddress ||
      !recipientData.name ||
      recipientData.phone.length !== 10
    ) {
      showToast("Please fill all required fields", "error");
      return;
    }
    if (!recipientData.location) {
      showToast("Please pin the receiver's location on the map", "error");
      return;
    }
    setSavedRecipient(recipientData);
    setShowRecipientForm(false);
    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(
          RECIPIENT_STORAGE_KEY,
          JSON.stringify(recipientData),
        );
      }
    } catch {
      // ignore storage errors
    }
    showToast("Recipient details saved!", "success");
  };

  const handleMoveToWishlist = (item) => {
    addToWishlist(item);
    removeFromCart(item.id, item.variantSku);
    showToast(`${item.name} moved to wishlist`, "success");
  };

  const handleMapPinConfirm = ({ lat, lng, address, city, state, pincode }) => {
    const location = { lat, lng };
    if (mapPinTarget === "recipient") {
      setRecipientData((prev) => ({
        ...prev,
        location,
        completeAddress: prev.completeAddress || address,
      }));
      return;
    }
    // MapPicker sends no city when reverse geocoding fails; keep the old text then.
    const pinnedText =
      city === undefined
        ? {}
        : { address, city, state, pincode, landmark: "", placeId: undefined, formattedAddress: undefined };
    setCurrentAddress((prev) => ({ ...prev, ...pinnedText, location }));
  };

  const handleOpenEditAddress = () => {
    setEditAddressForm(currentAddress);
    setIsEditAddressOpen(true);
  };

  const isValidLatLng = (loc) =>
    loc &&
    typeof loc.lat === "number" &&
    typeof loc.lng === "number" &&
    Number.isFinite(loc.lat) &&
    Number.isFinite(loc.lng);

  const resolveAddressCoords = async (addressText) => {
    const q = String(addressText || "").trim();
    if (!q) return null;

    const cacheKey = `addr:${q}`;
    const cached = getCachedGeocode(cacheKey);
    if (cached?.location?.lat && cached?.location?.lng) {
      return cached.location;
    }

    try {
      const resp = await customerApi.geocodeAddress(q);
      const loc = resp.data?.result?.location;
      if (isValidLatLng(loc)) {
        setCachedGeocode(cacheKey, { location: { lat: loc.lat, lng: loc.lng } });
        return { lat: loc.lat, lng: loc.lng };
      }
    } catch (e) {
      const serverMsg =
        e?.response?.data?.message ||
        e?.response?.data?.error?.message ||
        e?.message ||
        null;
      const err = new Error(serverMsg || "Could not geocode address");
      err.__serverMsg = serverMsg;
      throw err;
    }

    return null;
  };

  const handleSelectSavedAddress = async (addr) => {
    const rawText = addr?.address || "";
    const addrLoc = addr?.location;
    const hasLoc = isValidLatLng(addrLoc);
    const pid = typeof addr?.placeId === "string" ? addr.placeId.trim() : "";

    setIsResolvingAddressCoords(true);
    try {
      let resolvedLoc = null;
      try {
        if (hasLoc) {
          resolvedLoc = addrLoc;
        } else if (pid) {
          const cacheKey = `pid:${pid}`;
          const cached = getCachedGeocode(cacheKey);
          if (cached?.location?.lat && cached?.location?.lng) {
            resolvedLoc = cached.location;
          } else {
            const resp = await customerApi.geocodePlaceId(pid);
            const loc = resp.data?.result?.location;
            if (isValidLatLng(loc)) {
              resolvedLoc = { lat: loc.lat, lng: loc.lng };
              setCachedGeocode(cacheKey, { location: resolvedLoc });
            }
          }
        } else {
          resolvedLoc = await resolveAddressCoords(rawText);
        }
      } catch (e) {
        showToast(
          e?.__serverMsg ||
            e?.message ||
            "Could not fetch coordinates for this address. Delivery charges may not update.",
          "error",
        );
      }

      if (!resolvedLoc) {
        showToast(
          "Could not fetch coordinates for this address. Please edit the address or choose a different one.",
          "error",
        );
        return;
      }

      setCurrentAddress({
        // Carry the saved address's id through — the init effect uses
        // `!prev.id` to decide whether to overwrite currentAddress with
        // the default saved address, so dropping the id here caused the
        // selection to snap back on the next currentLocation update.
        id: addr.id,
        type: addr.label,
        name: user?.name || currentAddress.name,
        address: rawText,
        // Preserve city/state/pincode/landmark from the saved address so
        // the city-billing resolver and address display don't lose them.
        city: addr.city || "",
        state: addr.state || "",
        pincode: addr.pincode || "",
        phone: addr.phone || currentAddress.phone,
        landmark: addr.landmark || "",
        ...(pid ? { placeId: pid } : {}),
        ...(resolvedLoc ? { location: resolvedLoc } : {}),
      });

      if (resolvedLoc) {
        updateLocation(
          {
            name: rawText,
            time: currentLocation?.time || "12-15 mins",
            city: currentLocation?.city,
            state: currentLocation?.state,
            pincode: currentLocation?.pincode,
            latitude: resolvedLoc.lat,
            longitude: resolvedLoc.lng,
          },
          { persist: true, updateSavedHome: false },
        );
      }

      setIsAddressModalOpen(false);
    } finally {
      setIsResolvingAddressCoords(false);
    }
  };

  const handleSaveEditedAddress = async () => {
    if (
      !editAddressForm.name.trim() ||
      !editAddressForm.address.trim() ||
      !editAddressForm.city.trim()
    ) {
      showToast("Please fill name, address and city", "error");
      return;
    }

    let location = null;
    let placeId = null;
    let formattedAddress = null;
    try {
      const query = [
        editAddressForm.address,
        editAddressForm.landmark,
        editAddressForm.city,
      ]
        .filter(Boolean)
        .join(", ");
      const resp = await customerApi.geocodeAddress(query);
      const loc = resp.data?.result?.location;
      if (
        loc &&
        typeof loc.lat === "number" &&
        typeof loc.lng === "number" &&
        Number.isFinite(loc.lat) &&
        Number.isFinite(loc.lng)
      ) {
        location = { lat: loc.lat, lng: loc.lng };
        placeId = resp.data?.result?.placeId || null;
        formattedAddress = resp.data?.result?.formattedAddress || null;
        updateLocation(
          {
            name: resp.data?.result?.formattedAddress || query,
            time: currentLocation?.time || "12-15 mins",
            city: currentLocation?.city,
            state: currentLocation?.state,
            pincode: currentLocation?.pincode,
            latitude: loc.lat,
            longitude: loc.lng,
          },
          { persist: true, updateSavedHome: false },
        );
      }
    } catch (e) {
      showToast(
        e.response?.data?.message ||
          "Could not fetch coordinates for this address. Delivery charges may be inaccurate.",
        "error",
      );
    }

    setCurrentAddress({
      ...editAddressForm,
      ...(location ? { location } : {}),
      ...(placeId ? { placeId } : {}),
      ...(formattedAddress ? { formattedAddress } : {}),
    });
    setIsEditAddressOpen(false);
    showToast("Delivery address updated", "success");
  };

  const handleUseCurrentLiveLocation = async () => {
    const result = await refreshLocation();

    if (result?.ok && result.location) {
      const liveLocation = result.location;
      setCurrentAddress((prev) => ({
        ...prev,
        address: liveLocation.name,
        landmark: "",
        city: [liveLocation.city, liveLocation.state, liveLocation.pincode]
          .filter(Boolean)
          .join(", "),
        ...(typeof liveLocation.latitude === "number" &&
        typeof liveLocation.longitude === "number"
          ? { location: { lat: liveLocation.latitude, lng: liveLocation.longitude } }
          : {}),
      }));
      showToast("Using your current live location", "success");
      return;
    }

    if (hasValidLocation && currentLocation?.name) {
      setCurrentAddress((prev) => ({
        ...prev,
        address: currentLocation.name,
        landmark: "",
        city: [currentLocation.city, currentLocation.state, currentLocation.pincode]
          .filter(Boolean)
          .join(", "),
        ...(typeof currentLocation.latitude === "number" &&
        typeof currentLocation.longitude === "number"
          ? { location: { lat: currentLocation.latitude, lng: currentLocation.longitude } }
          : {}),
      }));
      showToast("Using your last detected location", "success");
      return;
    }

    showToast(result?.error || "Unable to detect current location", "error");
  };

  const handleApplyCoupon = async (coupon) => {
    // Only one coupon can be active at a time — applying replaces the previous one
    if (selectedCoupon && selectedCoupon.code === coupon.code) {
      return;
    }
    try {
      const payload = {
        code: coupon.code,
        cartTotal,
        items: cart,
        customerId: user?._id,
      };
      const res = await customerApi.validateCoupon(payload);
      if (res.data.success) {
        const data = res.data.result;
        const replaced = Boolean(selectedCoupon && selectedCoupon.code !== coupon.code);
        setSelectedCoupon({
          ...coupon,
          ...data,
        });
        setIsCouponModalOpen(false);
        if (replaced) {
          showToast(
            `Only one coupon can be applied. ${coupon.code} replaced ${selectedCoupon.code}`,
            "success",
          );
        } else {
          showToast(`Coupon ${coupon.code} applied!`, "success");
        }
      } else {
        showToast(res.data.message || "Unable to apply coupon", "error");
      }
    } catch (error) {
      showToast(
        error.response?.data?.message || "Unable to apply coupon",
        "error",
      );
    }
  };

  const handleApplyManualCode = async () => {
    if (!manualCode.trim()) {
      showToast("Please enter a coupon code", "error");
      return;
    }
    const code = manualCode.trim().toUpperCase();
    if (selectedCoupon?.code === code) {
      showToast("This coupon is already applied", "info");
      return;
    }
    try {
      const res = await customerApi.validateCoupon({
        code,
        cartTotal,
        items: cart,
        customerId: user?._id,
      });
      if (res.data.success) {
        const data = res.data.result;
        const replaced = Boolean(selectedCoupon && selectedCoupon.code !== code);
        setSelectedCoupon({
          code,
          description: "Applied manually",
          ...data,
        });
        setManualCode("");
        setIsCouponModalOpen(false);
        if (replaced) {
          showToast(
            `Only one coupon can be applied. ${code} replaced ${selectedCoupon.code}`,
            "success",
          );
        } else {
          showToast(`Coupon ${code} applied!`, "success");
        }
      } else {
        showToast(res.data.message || "Invalid coupon", "error");
      }
    } catch (error) {
      showToast(
        error.response?.data?.message || "Invalid coupon",
        "error",
      );
    }
  };

  const handleAddToCart = async (product) => {
    const res = await addToCart(product);
    if (res?.ok !== false) {
      showToast(`${product.name} added to cart!`, "success");
    }
  };

  const getCartItem = (productId) => cart.find((item) => item.id === productId);

  // Stable key for recommended products effect — only changes when product IDs change
  const cartProductIdKey = useMemo(
    () =>
      cart
        .map((i) => i.id || i._id)
        .sort()
        .join(","),
    [cart]
  );

  // Load recipient from localStorage + fetch coupons on mount
  useEffect(() => {
    try {
      if (typeof window !== "undefined") {
        const raw = window.localStorage.getItem(RECIPIENT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.completeAddress && parsed.name && parsed.phone) {
            setRecipientData(parsed);
            // Saved before pins existed: prefill the form, but make them pin it first.
            if (parsed.location) setSavedRecipient(parsed);
          }
        }
      }
    } catch {
      // ignore parse errors
    }
  }, []);

  // Fetch coupons when cart store composition changes so matching store coupons appear
  const cartSellerKey = useMemo(() => getCartSellerIds(cart).sort().join(","), [cart]);

  useEffect(() => {
    let cancelled = false;
    const fetchCouponsForCart = async () => {
      try {
        const params = { status: "active" };
        if (cartSellerKey) params.sellerIds = cartSellerKey;
        const [generalRes, rewardRes] = await Promise.all([
          customerApi.getActiveCoupons(params),
          customerApi.getMyRewardCoupons().catch((error) => {
            console.error("Failed to load reward coupons", error);
            return null;
          }),
        ]);
        if (cancelled) return;

        const generalList =
          generalRes.data.success
            ? generalRes.data.result || generalRes.data.results || []
            : [];
        const rewardList =
          rewardRes && rewardRes.data.success
            ? rewardRes.data.result || rewardRes.data.results || []
            : [];

        // Reward-campaign coupons (e.g. cashback vouchers) live in a separate API
        // from platform/seller coupons and were never merged in here, so earned
        // coupons never showed up at checkout. Merge both, preferring the reward
        // copy (carries source:"digital_voucher" + campaignName) on id clashes.
        const byId = new Map();
        for (const coupon of Array.isArray(generalList) ? generalList : []) {
          if (coupon?._id) byId.set(String(coupon._id), coupon);
        }
        for (const coupon of Array.isArray(rewardList) ? rewardList : []) {
          if (coupon?._id) byId.set(String(coupon._id), coupon);
        }
        setCoupons([...byId.values()]);
      } catch (error) {
        console.error("Failed to load checkout coupons", error);
        if (!cancelled) setCoupons([]);
      }
    };
    fetchCouponsForCart();
    return () => {
      cancelled = true;
    };
  }, [cartSellerKey]);

  useEffect(() => {
    if (!selectedCoupon) return;

    const matchedCoupon =
      coupons.find((coupon) => coupon.code === selectedCoupon.code) || selectedCoupon;

    if (
      isSellerCoupon(matchedCoupon) &&
      !isSellerCouponEligibleForCart(matchedCoupon, cart)
    ) {
      setSelectedCoupon(null);
      showToast("Store coupon removed because your cart has items from multiple stores", "warning");
    }
  }, [cart, coupons, selectedCoupon, showToast]);

  // Debounced checkoutPreview. Non-address changes (tip, coupon, payment
  // toggle) still debounce at 400 ms to avoid a request per keystroke, but
  // an address swap fires immediately — the customer just picked a new
  // location and expects the summary to reflect it right away.
  const lastAddressSigRef = useRef("");
  useEffect(() => {
    const availableCartItems = cart.filter((item) => !item.isUnavailable);
    if (!isAuthenticated || availableCartItems.length === 0) {
      setPricingPreview(null);
      setPreviewError(null);
      return;
    }

    let stale = false;
    const buildPreviewPayload = () => ({
      items: availableCartItems.map((item) => ({
        product: item.id || item._id,
        name: item.name,
        variantSku: String(item.variantSku || "").trim(),
        quantity: item.quantity,
        price: item.price,
        image: item.image,
      })),
      address: buildAddressForOrder(),
      discountTotal: discountAmount,
      freeDelivery: Boolean(selectedCoupon?.freeDelivery),
      taxTotal: 0,
      tipAmount: selectedTip,
      paymentMode: selectedPayment === "online" ? "ONLINE" : "COD",
      timeSlot: selectedTimeSlot,
      fulfillmentType,
      fulfillmentMethod,
      deliveryDate: schedulePayload?.deliveryDate,
      windowLabel: schedulePayload?.windowLabel,
      campaignId: schedulePayload?.campaignId,
      preOrderCampaignId: schedulePayload?.preOrderCampaignId,
    });

    const fetchPreview = async () => {
      try {
        setIsPreviewLoading(true);
        const res = await customerApi.checkoutPreview(buildPreviewPayload());
        if (stale) return;
        if (res.data?.success) {
          setPricingPreview(res.data.result?.breakdown ?? null);
          setPreviewError(null);
        }
      } catch (error) {
        if (stale) return;
        console.error("Checkout preview failed", error);
        setPricingPreview(null);
        setPreviewError(
          error.response?.data?.message ||
            "This store does not deliver to your selected address.",
        );
      } finally {
        if (!stale) setIsPreviewLoading(false);
      }
    };

    // Detect an address swap: the id, coord pair, or city changed since
    // the last effect run. When it did, skip the debounce and mark the
    // summary as loading immediately so the user sees the recalculation
    // happening instead of stale numbers.
    const addrSig = [
      currentAddress?.id || "",
      currentAddress?.city || "",
      currentAddress?.location?.lat ?? "",
      currentAddress?.location?.lng ?? "",
    ].join("|");
    const addressChanged = addrSig !== lastAddressSigRef.current;
    lastAddressSigRef.current = addrSig;

    clearTimeout(previewDebounceRef.current);
    if (addressChanged) {
      setPricingPreview(null);
      setPreviewError(null);
      setIsPreviewLoading(true);
      previewDebounceRef.current = setTimeout(fetchPreview, 0);
    } else {
      previewDebounceRef.current = setTimeout(fetchPreview, 400);
    }

    return () => {
      stale = true;
      clearTimeout(previewDebounceRef.current);
    };
  }, [
    isAuthenticated,
    cart,
    selectedPayment,
    selectedTip,
    selectedTimeSlot,
    discountAmount,
    fulfillmentType,
    fulfillmentMethod,
    schedulePayload,
    savedRecipient,
    currentAddress,
    currentLocation,
  ]);

  // Recommended products — only re-fetches when the set of product IDs changes
  useEffect(() => {
    if (cart.length === 0) {
      setRecommendedProducts([]);
      return;
    }

    const cartIds = new Set(cart.map((i) => String(i.id || i._id)));
    const allAddons = new Set();
    
    cart.forEach((item) => {
      if (item.addons && Array.isArray(item.addons)) {
        item.addons.forEach((addon) => {
          const addonId = typeof addon === "object" ? String(addon?._id || addon?.id || "") : String(addon || "");
          if (addonId && addonId !== "[object Object]" && !cartIds.has(addonId)) {
            allAddons.add(addonId);
          }
        });
      }
    });

    const addonIdsStr = Array.from(allAddons).join(",");
    const primarySellerId = resolveCartItemSellerId(cart[0]);

    // Build common query parameters
    const queryParams = { limit: 12 };
    if (primarySellerId) {
      queryParams.sellerId = primarySellerId;
    }
    if (currentLocation?.latitude && currentLocation?.longitude) {
      queryParams.lat = currentLocation.latitude;
      queryParams.lng = currentLocation.longitude;
    }

    const formatRecommended = (p) => ({
      ...p,
      id: p._id || p.id,
      image: p.mainImage || p.image,
      price: p.customerSalePrice ?? p.customerPrice ?? p.salePrice ?? p.price,
      originalPrice: p.customerPrice ?? p.price,
    });

    const isAvailable = (p) => {
      const stock = Number(p.stock ?? p.quantity ?? 1);
      const hasVariantStock = Array.isArray(p.variants) && p.variants.some((v) => Number(v?.stock || 0) > 0);
      const isOos = Boolean(p.isOutOfStock || p.outOfStock) || (stock <= 0 && !hasVariantStock);
      const isActive = p.status ? p.status === "active" : true;
      const productSellerId = resolveCartItemSellerId(p);
      const matchesSeller = primarySellerId ? productSellerId === primarySellerId : true;
      return !isOos && isActive && matchesSeller && !cartIds.has(String(p._id || p.id));
    };

    if (addonIdsStr) {
      // Fetch specific add-ons
      customerApi
        .getProducts({ productIds: addonIdsStr, ...queryParams })
        .then((res) => {
          if (res.data?.success) {
            const rawItems = res.data.result?.items || [];
            const items = rawItems.filter(isAvailable).map(formatRecommended);
            setRecommendedProducts(items.slice(0, 8));
            setIsAddonRecommendation(true);
          }
        })
        .catch(() => {});
    } else {
      // Check if any product in cart has newly configured addons on backend (stale cart fallback)
      const cartProductIdsStr = Array.from(cartIds).join(",");
      customerApi
        .getProducts({ productIds: cartProductIdsStr, ...queryParams })
        .then((res) => {
          if (res.data?.success) {
            const freshItems = res.data.result?.items || [];
            const freshAddons = new Set();
            freshItems.forEach((item) => {
              if (item.addons && Array.isArray(item.addons)) {
                item.addons.forEach((addon) => {
                  const aid = typeof addon === "object" ? String(addon?._id || addon?.id || "") : String(addon || "");
                  if (aid && aid !== "[object Object]" && !cartIds.has(aid)) {
                    freshAddons.add(aid);
                  }
                });
              }
            });

            if (freshAddons.size > 0) {
              const freshAddonsStr = Array.from(freshAddons).join(",");
              customerApi
                .getProducts({ productIds: freshAddonsStr, ...queryParams })
                .then((addonRes) => {
                  if (addonRes.data?.success) {
                    const rawAddons = addonRes.data.result?.items || [];
                    const items = rawAddons.filter(isAvailable).map(formatRecommended);
                    setRecommendedProducts(items.slice(0, 8));
                    setIsAddonRecommendation(true);
                  }
                })
                .catch(() => {});
              return;
            }
          }

          // Fallback: fetch by category of the first item
          const categoryId = cart[0]?.categoryId?._id || cart[0]?.categoryId;
          if (!categoryId) return;

          customerApi
            .getProducts({ categoryId, ...queryParams })
            .then((catRes) => {
              if (catRes.data?.success) {
                const rawItems = catRes.data.result?.items || [];
                const items = rawItems.filter(isAvailable).map(formatRecommended);
                setRecommendedProducts(items.slice(0, 8));
                setIsAddonRecommendation(false);
              }
            })
            .catch(() => {});
        })
        .catch(() => {});
    }
  }, [cartProductIdKey, cart]);

  const [scheduleNotice, setScheduleNotice] = useState("");
  const operatingHours = settings?.operatingHours;
  const isClosedNow = useMemo(() => {
    if (!operatingHours || !operatingHours.enabled) return false;
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const [startH, startM] = (operatingHours.startHour || "06:00").split(":").map(Number);
    const startMinutes = (startH || 0) * 60 + (startM || 0);
    const [endH, endM] = (operatingHours.endHour || "22:00").split(":").map(Number);
    const endMinutes = (endH || 0) * 60 + (endM || 0);

    if (startMinutes <= endMinutes) {
      return currentMinutes < startMinutes || currentMinutes > endMinutes;
    } else {
      return currentMinutes < startMinutes && currentMinutes > endMinutes;
    }
  }, [operatingHours]);

  const handlePlaceOrder = async () => {
    if (cart.some((item) => item.isUnavailable)) {
      showToast("Please remove unavailable items before placing your order", "error");
      return;
    }
    if (!preorderSlotReady) {
      showToast("Pick a delivery date and time for your advance booking", "error");
      return;
    }
    if (isClosedNow) {
      showToast(operatingHours?.cutoffMessage || "Orders are currently closed.", "error");
      return;
    }
    if (!policyAccepted) {
      showToast("Please accept the Return and Exchange Policy to proceed.", "error");
      return;
    }
    if (previewError) {
      showToast(previewError, "error");
      return;
    }
    setIsPlacingOrder(true);
    try {
      // Clear a previously-shown stock warning so it doesn't linger after
      // the customer fixes their cart. The actual stock check happens
      // transactionally inside createOrder below — a separate pre-flight
      // call here would just add a second blocking round-trip for the
      // common case where stock is fine.
      setUnavailableItems([]);

      const taxAmount = pricingPreview?.taxTotal || 0;
      const orderData = {
        address: buildAddressForOrder(),
        paymentMode: selectedPayment === "online" ? "ONLINE" : "COD",
        discountTotal: discountAmount,
        freeDelivery: Boolean(selectedCoupon?.freeDelivery),
        couponId: selectedCoupon?.couponId || selectedCoupon?._id || null,
        couponCode: selectedCoupon?.code || null,
        taxTotal: taxAmount,
        tipAmount: selectedTip,
        timeSlot: selectedTimeSlot,
        fulfillmentType,
        fulfillmentMethod,
        deliveryDate: schedulePayload?.deliveryDate,
        windowLabel: schedulePayload?.windowLabel,
        campaignId: schedulePayload?.campaignId,
        preOrderCampaignId: schedulePayload?.preOrderCampaignId,
        walletAmount: walletAmountToUse,
        // Needed server-side so wallet min-order/max-wallet-percent rules evaluate
        // against the real order value instead of defaulting to 0.
        grandTotal: pricingPreview?.grandTotal || 0,
        cartTotal: pricingPreview?.productSubtotal || cartTotal || 0,
        items: cart.map((item) => ({
          product: item.id || item._id,
          name: item.name,
          variantSku: String(item.variantSku || "").trim(),
          quantity: item.quantity,
          price: item.price,
          image: item.image,
        })),
      };

      const signature = JSON.stringify(orderData);
      if (!checkoutAttemptRef.current.key || checkoutAttemptRef.current.signature !== signature) {
        checkoutAttemptRef.current = { key: generateCheckoutIdempotencyKey(), signature };
      }

      const response = await customerApi.createOrder(orderData, {
        idempotencyKey: checkoutAttemptRef.current.key,
      });
      checkoutAttemptRef.current = { key: null, signature: null };

      if (response.data.success) {
        const result = response.data.result;
        const mainOrder =
          result.order ||
          (Array.isArray(result.orders) ? result.orders[0] : null);
        const mainOrderId = mainOrder?.orderId || result.orderId;
        const paymentRef =
          result.paymentRef || result.checkoutGroupId || mainOrderId;

        if (!mainOrderId) {
          setIsPlacingOrder(false);
          showToast(
            "Order placed but ID not received. Checking order history...",
            "warning"
          );
          navigate("/orders");
          return;
        }

        if (selectedPayment === "online") {
          try {
            const paymentRes = await customerApi.createPaymentOrder({
              orderRef: paymentRef,
              orderId: mainOrderId,
            });
            const checkout = paymentRes.data?.result;
            if (!paymentRes.data.success || !checkout?.razorpayOrderId) {
              throw new Error(
                paymentRes.data.message || "Failed to initiate payment gateway"
              );
            }

            await openRazorpayCheckout({
              razorpayOrderId: checkout.razorpayOrderId,
              amount: checkout.amount,
              currency: checkout.currency,
              keyId: checkout.keyId,
              description: `Order #${formatOrderId(mainOrder || mainOrderId)}`,
              prefill: {
                name: user?.name || "",
                email: user?.email || "",
                contact: user?.phone || "",
              },
              onSuccess: async ({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) => {
                try {
                  await customerApi.verifyPaymentStatus(razorpayOrderId, {
                    razorpayPaymentId,
                    razorpaySignature,
                  });
                } catch {
                  // Webhook is the authoritative fallback if this verify call fails.
                }
                clearCart();
                setIsPlacingOrder(false);
                navigate(`/orders/${mainOrderId}`);
              },
              onFailure: async (error) => {
                await customerApi.cancelPaymentOrder(checkout.razorpayOrderId, error?.description || "Payment failed").catch(() => {});
                setIsPlacingOrder(false);
                showToast(
                  error?.description || "Payment failed. Your order was not placed.",
                  "error"
                );
              },
              onDismiss: async () => {
                await customerApi.cancelPaymentOrder(checkout.razorpayOrderId, "Payment cancelled by customer").catch(() => {});
                setIsPlacingOrder(false);
                showToast("Payment cancelled. Your order was not placed.", "info");
              },
            });
            return;
          } catch (payError) {
            await customerApi.cancelOrder(mainOrderId, "Payment gateway failed").catch(() => {});
            setIsPlacingOrder(false);
            showToast(
              payError.message ||
                "Payment gateway failed. Your order was not placed.",
              "error"
            );
            return;
          }
        }

        // COD flow
        clearCart();
        showToast("Order placed — waiting for seller to accept.", "success");
        setOrderId(mainOrder?.shortOrderId || mainOrderId);
        setShowSuccess(true);

        if (postOrderNavigateRef.current) {
          clearTimeout(postOrderNavigateRef.current);
        }
        postOrderNavigateRef.current = setTimeout(() => {
          postOrderNavigateRef.current = null;
          setIsPlacingOrder(false);
          navigate(`/orders/${mainOrderId}`);
        }, 3000);
      } else {
        setIsPlacingOrder(false);
        showToast(response.data.message || "Could not place order.", "error");
      }
    } catch (error) {
      setIsPlacingOrder(false);
      // A real server answer means nothing was placed under this key, so the
      // next attempt gets a fresh one. No answer (timeout/offline) keeps it.
      if (error.response) {
        checkoutAttemptRef.current = { key: null, signature: null };
      }
      const insufficientStockItems = error.response?.data?.result?.insufficientStockItems;
      if (Array.isArray(insufficientStockItems) && insufficientStockItems.length > 0) {
        setUnavailableItems(
          insufficientStockItems.map((u) => ({ name: u.name, label: u.reason })),
        );
      }
      showToast(
        error.response?.data?.message ||
          "Failed to place order. Please try again.",
        "error"
      );
    }
  };

  // After order placement: WebSocket listener + single fallback fetch
  useEffect(() => {
    if (!orderId || !showSuccess) return undefined;

    const getToken = () => localStorage.getItem("auth_customer");
    getOrderSocket(getToken);
    joinOrderRoom(orderId, getToken);

    const applyCancelled = (order) => {
      if (order.workflowStatus === "CANCELLED" || order.status === "cancelled") {
        if (postOrderNavigateRef.current) {
          clearTimeout(postOrderNavigateRef.current);
          postOrderNavigateRef.current = null;
        }
        setShowSuccess(false);
        showToast("Order cancelled — seller did not accept in time.", "error");
        navigate(`/orders/${orderId}`, { replace: true });
        return true;
      }
      return false;
    };

    // Single immediate check (covers WebSocket-unavailable case)
    customerApi
      .getOrderDetails(orderId)
      .then((r) => {
        if (r.data?.result) applyCancelled(r.data.result);
      })
      .catch(() => {});

    const off = onOrderStatusUpdate(getToken, (order) => applyCancelled(order));

    return () => {
      off();
      leaveOrderRoom(orderId, getToken);
    };
  }, [orderId, showSuccess]);

  // ─── Empty cart state ────────────────────────────────────────────────────────
  if (cart.length === 0 && !showSuccess) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6 relative overflow-hidden font-sans">
        <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-brand-50/50 via-transparent to-transparent pointer-events-none" />
        <div className="absolute -top-20 -right-20 w-80 h-80 bg-brand-100/30 rounded-full blur-3xl pointer-events-none animate-pulse" />
        <div className="absolute top-40 -left-20 w-60 h-60 bg-yellow-100/40 rounded-full blur-3xl pointer-events-none animate-pulse" />
        <div className="relative z-10 flex flex-col items-center text-center max-w-sm mx-auto">
          <div ref={emptyCartAnimRef} className="relative w-56 h-56 md:w-64 md:h-64 mb-8 flex items-center justify-center">
            <motion.div
              animate={emptyCartVisible ? { y: [-8, 8, -8] } : { y: 0 }}
              transition={emptyCartVisible ? { duration: 4, repeat: Infinity, ease: "easeInOut" } : { duration: 0 }}
              className="relative z-10 rounded-[2rem] bg-white/90 p-6 shadow-[0_20px_50px_rgba(0,0,0,0.1)] border border-brand-100">
              {emptyBoxData ? (
                <Lottie animationData={emptyBoxData} loop className="h-36 w-36 md:h-44 md:w-44" />
              ) : (
                <div className="w-56 h-56" />
              )}
            </motion.div>
            <motion.div
              animate={emptyCartVisible ? { rotate: 360 } : { rotate: 0 }}
              transition={emptyCartVisible ? { duration: 20, repeat: Infinity, ease: "linear" } : { duration: 0 }}
              className="absolute inset-0 border-2 border-dashed border-slate-200 rounded-full"
            />
          </div>
          <h2 className="text-3xl font-black text-slate-800 mb-3 tracking-tight">Your Cart is Empty</h2>
          <p className="text-slate-500 mb-8 leading-relaxed font-medium">
            It feels lighter than air! <br />
            Explore our aisles and fill it with goodies.
          </p>
          <Link
            to="/"
            className="group relative inline-flex items-center justify-center px-8 py-4 bg-gradient-to-r from-primary to-[var(--brand-400)] text-white font-bold rounded-2xl overflow-hidden shadow-xl shadow-brand-600/20 transition-all hover:scale-[1.02] active:scale-95 w-full sm:w-auto">
            <div className="absolute inset-0 bg-white/20 translate-y-full group-hover:translate-y-0 transition-transform duration-300" />
            <span className="relative flex items-center gap-2 text-lg">
              Start Shopping <ChevronRight size={20} />
            </span>
          </Link>
          <div className="mt-8 flex gap-6 text-slate-400">
            <div className="flex flex-col items-center gap-2">
              <div className="p-3 bg-slate-50 rounded-2xl"><Clock size={20} /></div>
              <span className="text-[10px] font-bold uppercase tracking-wider">Fast Delivery</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <div className="p-3 bg-slate-50 rounded-2xl"><Tag size={20} /></div>
              <span className="text-[10px] font-bold uppercase tracking-wider">Daily Deals</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <div className="p-3 bg-slate-50 rounded-2xl"><Sparkles size={20} /></div>
              <span className="text-[10px] font-bold uppercase tracking-wider">Fresh Items</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─── Main checkout return ────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#f5f1e8] pb-32 font-sans">
      {/* Order Success Overlay */}
      <CheckoutOrderSuccess orderId={orderId} show={showSuccess} />

      {/* Premium Header */}
      <div className="bg-gradient-to-br from-[var(--brand-700)] via-[var(--brand-600)] to-[var(--brand-400)] pt-6 pb-12 md:pb-24 relative z-10 shadow-lg md:rounded-b-[4rem] rounded-b-[2rem] overflow-hidden">
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-white/5 rounded-full blur-[100px] -mr-32 -mt-64 pointer-events-none" />
        <div className="absolute bottom-0 left-1/4 w-64 h-64 bg-brand-400/10 rounded-full blur-[80px] pointer-events-none" />
        <div className="max-w-7xl mx-auto px-4 md:px-8 relative z-10">
          <div className="flex items-center justify-between">
            <button
              onClick={() => navigate(-1)}
              className="w-12 h-12 flex items-center justify-center bg-white/10 hover:bg-white/20 backdrop-blur-md rounded-2xl transition-all active:scale-95">
              <ChevronLeft size={28} className="text-white" />
            </button>
            <div className="flex flex-col items-center">
              <h1 className="text-xl md:text-3xl font-[1000] text-white tracking-tight uppercase">Checkout</h1>
              <div className="flex items-center gap-2 mt-1">
                <span className="h-1.5 w-1.5 bg-brand-400 rounded-full animate-pulse" />
                <p className="text-brand-100/90 text-[10px] md:text-xs font-black tracking-[0.2em] uppercase">
                  {cartCount} {cartCount === 1 ? "Item" : "Items"} in cart
                </p>
              </div>
            </div>
            {/* Spacer to keep the title centered now that the share button is gone */}
            <div className="w-12 h-12" aria-hidden="true" />
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 md:px-8 -mt-6 md:-mt-10 lg:-mt-12 relative z-20">
        <div className="lg:grid lg:grid-cols-12 lg:gap-8 items-start">

          {/* Left Column */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-6 pb-8">

            {/* Address Section */}
            <CheckoutAddressSection
              currentAddress={currentAddress}
              savedRecipient={savedRecipient}
              savedAddresses={locationSavedAddresses}
              onSelectAddress={() => setIsAddressModalOpen(true)}
              onEditAddress={handleOpenEditAddress}
              onUseCurrentLocation={handleUseCurrentLiveLocation}
              isFetchingLocation={isFetchingLocation}
              showRecipientForm={showRecipientForm}
              onToggleRecipientForm={() => setShowRecipientForm((v) => !v)}
              recipientData={recipientData}
              onRecipientDataChange={setRecipientData}
              onSaveRecipient={handleSaveRecipient}
              onRemoveRecipient={() => setSavedRecipient(null)}
              displayName={displayName}
              displayPhone={displayPhone}
              displayAddress={displayAddress}
              onPinAddress={() => setMapPinTarget("address")}
              hasAddressPin={Boolean(isValidLatLng(currentAddress.location))}
              onPinRecipient={() => setMapPinTarget("recipient")}
            />

            {/* Cart Summary */}
            <CheckoutCartSummary
              cart={cart}
              onUpdateQuantity={updateQuantity}
              onRemoveFromCart={removeFromCart}
              onMoveToWishlist={handleMoveToWishlist}
              showAll={showAllCartItems}
              onToggleShowAll={() => setShowAllCartItems((v) => !v)}
            />

            {/* Wishlist Section */}
            <CheckoutWishlistSection
              wishlist={wishlist}
              sectionRef={wishlistSectionRef}
            />

            {/* Recommended Products */}
            <CheckoutRecommendedProducts
              products={recommendedProducts}
              cart={cart}
              onAddToCart={handleAddToCart}
              onGetCartItem={getCartItem}
              isAddon={isAddonRecommendation}
            />
          </div>

          {/* Right Column */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-6 lg:sticky lg:top-8 pb-32 lg:pb-8">
            {/* Coupon Section */}
            <CheckoutCouponSection
              coupons={availableCoupons}
              selectedCoupon={selectedCoupon}
              manualCode={manualCode}
              onApplyCoupon={handleApplyCoupon}
              onRemoveCoupon={() => setSelectedCoupon(null)}
              onManualCodeChange={setManualCode}
              isOpen={isCouponModalOpen}
              onOpenChange={setIsCouponModalOpen}
              onApplyManualCode={handleApplyManualCode}
            />

            {/* Pricing Breakdown */}
            <CheckoutPricingBreakdown
              pricingPreview={pricingPreview}
              isPreviewLoading={isPreviewLoading}
              fulfillmentMethod={fulfillmentMethod}
              selectedTip={selectedTip}
              onSelectTip={setSelectedTip}
              tipAmounts={tipAmounts}
              walletAmountToUse={walletAmountToUse}
              finalAmountToPay={finalAmountToPay}
              cartTotal={cartTotal}
              selectedCoupon={selectedCoupon}
              discountAmount={discountAmount}
            />

            <FulfillmentMethodPicker
              sellerId={primarySellerId}
              productIds={cart.map((item) => item.productId?._id || item.productId || item.id || item._id).filter(Boolean).map(String)}
              fulfillmentType={fulfillmentType}
              customerLocation={buildAddressForOrder().location}
              value={fulfillmentMethod}
              onChange={setFulfillmentMethod}
              deliveryDate={schedulePayload?.deliveryDate}
              windowLabel={schedulePayload?.windowLabel}
              onInstantUnavailable={(reason) => {
                if (preorderItem) return;
                const d = new Date();
                d.setDate(d.getDate() + 1);
                const tomorrow = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                setScheduleNotice(`${reason}. Pick a delivery slot for tomorrow or later.`);
                setSchedule({ fulfillmentType: "scheduled", deliveryDate: tomorrow, timeSlot: "" });
              }}
            />

            {scheduleNotice && fulfillmentType === "scheduled" && (
              <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-800">
                {scheduleNotice}
              </p>
            )}

            {preorderItem ? (
              <section aria-label="Advance booking delivery" className="rounded-2xl bg-slate-900 p-4 text-white space-y-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-brand-300">Advance booking</p>
                  <p className="mt-1 text-xs text-white/70">Pick one of the seller's delivery dates</p>
                </div>
                {primarySellerId && (
                  <DeliverySlotPicker
                    sellerId={primarySellerId}
                    fulfillmentType="preorder"
                    campaignId={preorderItem.campaignId}
                    initialTimeSlot={schedulePayload?.timeSlot}
                    initialDeliveryDate={schedulePayload?.deliveryDate}
                    initialWindowLabel={schedulePayload?.windowLabel}
                    onChange={setSchedule}
                  />
                )}
              </section>
            ) : (
            <div className="rounded-2xl border border-slate-100 bg-white p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Delivery mode</p>
                <p className="mt-1 text-sm font-black text-slate-900">
                  {fulfillmentType === "instant"
                    ? "Deliver now"
                    : schedulePayload?.deliveryDate && schedulePayload?.windowLabel
                      ? `${new Date(schedulePayload.deliveryDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} · ${schedulePayload.windowLabel}`
                      : "Scheduled"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsScheduleSheetOpen(true)}
                className="shrink-0 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200 transition-colors"
              >
                Change
              </button>
            </div>
            )}

            {isScheduleSheetOpen && typeof document !== "undefined" && createPortal(
              <div
                className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4"
                onClick={() => setIsScheduleSheetOpen(false)}
              >
                <div
                  className="w-full sm:max-w-md max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between">
                    <p className="text-base font-black text-slate-900">Delivery mode</p>
                    <button
                      type="button"
                      onClick={() => setIsScheduleSheetOpen(false)}
                      className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 transition-colors"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <div className="flex gap-2">
                    {["instant", "scheduled"].map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setSchedule({
                          fulfillmentType: mode,
                          timeSlot: mode === "instant" ? "now" : schedulePayload?.timeSlot,
                          deliveryDate: schedulePayload?.deliveryDate,
                          windowLabel: schedulePayload?.windowLabel,
                        })}
                        className={cn(
                          "flex-1 flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold transition-all",
                          fulfillmentType === mode
                            ? "bg-primary text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                        )}
                      >
                        {mode === "instant" ? "Deliver now" : "Schedule"}
                      </button>
                    ))}
                  </div>
                  {primarySellerId && (
                    <DeliverySlotPicker
                      sellerId={primarySellerId}
                      fulfillmentType={fulfillmentType}
                      initialTimeSlot={schedulePayload?.timeSlot || (selectedTimeSlot !== "now" ? selectedTimeSlot : null)}
                      initialDeliveryDate={schedulePayload?.deliveryDate}
                      initialWindowLabel={schedulePayload?.windowLabel}
                      campaignId={schedulePayload?.campaignId || schedulePayload?.preOrderCampaignId}
                      onChange={setSchedule}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setIsScheduleSheetOpen(false)}
                    className="w-full py-3 rounded-xl bg-primary text-white text-sm font-bold shadow-md hover:brightness-105 active:scale-[0.99] transition-all"
                  >
                    Done
                  </button>
                </div>
              </div>,
              document.body
            )}

            {/* Payment Selector */}
            <CheckoutPaymentSelector
              paymentMethods={paymentMethods}
              selectedPayment={selectedPayment}
              onSelectPayment={setSelectedPayment}
              useWallet={useWallet}
              onToggleWallet={() => setUseWallet((v) => !v)}
              walletBalance={user?.walletBalance !== undefined ? user.walletBalance : 0}
              walletAmountToUse={walletAmountToUse}
            />

            {/* Return Policy Checkbox */}
            <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm space-y-2.5">
              {(() => {
                const nonRefundableNames = Array.from(
                  new Set(cart.filter(isProductNonRefundable).map((i) => i.name).filter(Boolean)),
                );
                if (nonRefundableNames.length === 0) return null;
                return (
                  <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-snug">
                    Non-refundable {nonRefundableNames.length === 1 ? "item" : "items"}: {nonRefundableNames.join(", ")}. These cannot be returned or refunded after delivery.
                  </p>
                );
              })()}
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id="policy-accept"
                  checked={policyAccepted}
                  onChange={(e) => setPolicyAccepted(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                />
                <label htmlFor="policy-accept" className="text-xs text-slate-600 leading-snug cursor-pointer">
                  I agree to the <Link to="/return-policy" className="text-primary font-bold hover:underline">Return & Exchange Policy</Link> and understand that items can only be returned if they meet the criteria.
                </label>
              </div>
            </div>

            {/* Product disclaimers — last block before the pay action */}
            <CheckoutProductDisclaimers cart={cart} />

            {/* Desktop Slide to Pay */}
            <div className="hidden lg:block">
              {unavailableItems.length > 0 && (
                <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3">
                  <p className="text-[11px] font-black uppercase tracking-wider text-red-700 mb-1">
                    These items cannot be ordered right now
                  </p>
                  <ul className="space-y-0.5">
                    {unavailableItems.map((row) => (
                      <li key={row.productId || row.name} className="text-sm text-red-700 font-semibold">
                        {row.name}: {row.label}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {previewError && (
                <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3">
                  <p className="text-[11px] font-black uppercase tracking-wider text-red-700 mb-1">
                    Out of delivery range
                  </p>
                  <p className="text-sm text-red-700 font-semibold">{previewError}</p>
                  <button
                    type="button"
                    onClick={() => setIsAddressModalOpen(true)}
                    className="mt-2 text-xs font-black uppercase tracking-wider text-red-700 underline"
                  >
                    Change address
                  </button>
                </div>
              )}
              <SlideToPay
                amount={finalAmountToPay}
                onSuccess={handlePlaceOrder}
                isLoading={isPlacingOrder || isPreviewLoading || (!pricingPreview && !previewError)}
                disabled={Boolean(previewError)}
                text={previewError ? "Out of range" : slideCtaText}
              />
              <p className="text-center text-[10px] text-slate-400 font-bold mt-4 uppercase tracking-[0.1em]">
                🔒 SSL encrypted secure checkout
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Footer — Mobile Only */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 px-4 py-4 shadow-[0_-10px_40px_rgba(0,0,0,0.1)] z-50 rounded-t-3xl">
        <div className="max-w-4xl mx-auto">
          {unavailableItems.length > 0 && (
            <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5">
              {unavailableItems.map((row) => (
                <p key={row.productId || row.name} className="text-xs text-red-700 font-semibold leading-snug">
                  {row.name}: {row.label}
                </p>
              ))}
            </div>
          )}
          {previewError && (
            <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5">
              <p className="text-xs text-red-700 font-semibold leading-snug">{previewError}</p>
              <button
                type="button"
                onClick={() => setIsAddressModalOpen(true)}
                className="text-[11px] font-black uppercase tracking-wider text-red-700 underline"
              >
                Change address
              </button>
            </div>
          )}
          <SlideToPay
            amount={finalAmountToPay}
            onSuccess={handlePlaceOrder}
            isLoading={isPlacingOrder || isPreviewLoading || (!pricingPreview && !previewError)}
            disabled={Boolean(previewError)}
            text={previewError ? "Out of range" : slideCtaText}
          />
        </div>
      </div>

      {/* Address Selection Modal */}
      <Dialog open={isAddressModalOpen} onOpenChange={setIsAddressModalOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Select Delivery Address</DialogTitle>
            <DialogDescription>Choose where you want your order delivered.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            {locationSavedAddresses.map((addr) => (
              <button
                key={addr.id}
                onClick={() => handleSelectSavedAddress(addr)}
                disabled={isResolvingAddressCoords}
                className={`w-full p-4 rounded-2xl border-2 text-left transition-all ${
                  currentAddress.id === addr.id
                    ? "border-primary bg-brand-50 shadow-sm"
                    : "border-slate-100 bg-white hover:border-slate-200"
                }`}>
                <div className="flex items-center gap-3 mb-2">
                  <div className={`p-2 rounded-full ${currentAddress.id === addr.id ? "bg-primary text-primary-foreground" : "bg-slate-100 text-slate-500"}`}>
                    <MapPin size={16} />
                  </div>
                  <span className="font-black text-slate-800 uppercase tracking-widest text-[10px]">{addr.label}</span>
                </div>
                <p className="text-sm font-bold text-slate-800">{user?.name || currentAddress.name}</p>
                <p className="text-xs text-slate-500 leading-relaxed mb-1">{addr.address}</p>
                {addr.phone && (
                  <p className="text-[11px] text-slate-400 font-medium">Phone: {addr.phone}</p>
                )}
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="w-full border-brand-600 text-brand-600 hover:bg-brand-50"
              onClick={() => navigate("/addresses")}>
              <Plus size={16} className="mr-2" /> Add New Address
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {mapPinTarget && (
        <MapPicker
          isOpen
          onClose={() => setMapPinTarget(null)}
          onConfirm={handleMapPinConfirm}
          initialLocation={
            (mapPinTarget === "recipient" ? recipientData.location : currentAddress.location) || null
          }
          preferCurrentLocationOnOpen={mapPinTarget === "address" && !currentAddress.location}
          showRadius={false}
          title="Pin delivery location"
          searchPlaceholder="Search for the delivery area..."
        />
      )}

      {/* Edit Current Address Modal */}
      <Dialog open={isEditAddressOpen} onOpenChange={setIsEditAddressOpen}>
        <DialogContent className="sm:max-w-[425px] overflow-hidden p-0">
          <motion.div
            initial={{ y: "100%", opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 25 }}
            className="p-6">
            <DialogHeader>
              <DialogTitle>Edit Delivery Address</DialogTitle>
              <DialogDescription>Update the details of your current delivery address.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="edit-address" className="text-xs font-semibold text-slate-700">Address</Label>
                <Input
                  id="edit-address"
                  value={editAddressForm.address}
                  onChange={(e) => setEditAddressForm((prev) => ({ ...prev, address: e.target.value }))}
                  className="h-10"
                  placeholder="House, street, area"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-landmark" className="text-xs font-semibold text-slate-700">Nearest Landmark (optional)</Label>
                <Input
                  id="edit-landmark"
                  value={editAddressForm.landmark || ""}
                  onChange={(e) => setEditAddressForm((prev) => ({ ...prev, landmark: e.target.value }))}
                  className="h-10"
                  placeholder="e.g. Near City Mall, Opp. Temple"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-city" className="text-xs font-semibold text-slate-700">City / Pincode</Label>
                <Input
                  id="edit-city"
                  value={editAddressForm.city}
                  onChange={(e) => setEditAddressForm((prev) => ({ ...prev, city: e.target.value }))}
                  className="h-10"
                  placeholder="City - Pincode"
                />
              </div>
            </div>
            <DialogFooter className="mt-2">
              <Button
                variant="outline"
                onClick={() => setIsEditAddressOpen(false)}
                className="border-slate-200 text-slate-600 hover:bg-slate-50">
                Cancel
              </Button>
              <Button
                onClick={handleSaveEditedAddress}
                className="bg-primary hover:bg-[#0b721b] text-white font-bold">
                Save changes
              </Button>
            </DialogFooter>
          </motion.div>
        </DialogContent>
      </Dialog>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            .no-scrollbar::-webkit-scrollbar { display: none; }
            .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
          `,
        }}
      />
    </div>
  );
};

export default CheckoutPage;
