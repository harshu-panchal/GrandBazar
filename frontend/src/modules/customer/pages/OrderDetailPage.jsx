import AccountLayout from '../components/layout/AccountLayout';
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useSettings } from "@core/context/SettingsContext";
import { motion, AnimatePresence } from "framer-motion";
import InvoiceModal from "../components/order/InvoiceModal";
import { TaxesAndChargesDropdown } from "./checkout/components/CheckoutPricingBreakdown";
import HelpModal from "../components/order/HelpModal";
import LiveTrackingMap from "../components/order/LiveTrackingMap";
import PickupRouteMap from "../components/order/PickupRouteMap";
import OrderDeliveryChatModal from "@/shared/components/OrderDeliveryChatModal";
import { useLocation as useAppLocation } from "../context/LocationContext";
import DeliveryOtpDisplay from "../components/DeliveryOtpDisplay";
import OrderLifecycleActions from "../components/order/OrderLifecycleActions";
import RateOrderItems from "../components/order/RateOrderItems";
import ReturnProgressTracker from "../components/order/ReturnProgressTracker";
import OrderProgressTracker from "../components/order/OrderProgressTracker";
import { formatRemaining } from "../components/order/DeliveryCountdown";
import ComplaintStatusTracker from "../components/order/ComplaintStatusTracker";
import CancelOrderModal from "../components/order/CancelOrderModal";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";
import {
  ChevronLeft,
  Package,
  Truck,
  CheckCircle,
  Clock,
  MapPin,
  CreditCard,
  Download,
  HelpCircle,
  Phone,
  Mail,
  MessageSquare,
  ArrowRight,
  User,
  Loader2,
  Store,
  Navigation2,
  Camera,
  X,
  RotateCcw,
} from "lucide-react";
import { customerApi } from "../services/customerApi";
import { openRazorpayCheckout } from "@shared/hooks/useRazorpayCheckout";
import { useCart } from "../context/CartContext";
import { toast } from "sonner";
import { formatOrderId } from "@/shared/utils/orderId";
import { subscribeToOrderLocation, subscribeToOrderTrail, subscribeToOrderRoute } from "@/core/services/trackingClient";
import {
  getOrderSocket,
  joinOrderRoom,
  leaveOrderRoom,
  onOrderStatusUpdate,
  onCustomerOtp,
  onReturnPickupOtp,
  onReturnDropOtp,
} from "@/core/services/orderSocket";
import {
  CUSTOMER_CANCELLATION_STATE,
  canCustomerCancelOrder,
  getCustomerCancellationState,
  getLegacyStatusFromOrder,
} from "@/shared/utils/orderStatus";
import { qtyLabel } from "@shared/utils/variantLabel";

const coordsToLatLng = (coords) => {
  if (!Array.isArray(coords) || coords.length < 2) return null;

  const [lng, lat] = coords;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return { lat, lng };
};

const hasValidLatLng = (location) =>
  location &&
  typeof location.lat === "number" &&
  typeof location.lng === "number" &&
  Number.isFinite(location.lat) &&
  Number.isFinite(location.lng);

const DEFAULT_CITY_SPEED_KMPH = 24;
const ROUTE_REFRESH_THRESHOLD_M = 150;
const ROUTE_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

const toRadians = (value) => (value * Math.PI) / 180;

const distanceMeters = (from, to) => {
  if (!hasValidLatLng(from) || !hasValidLatLng(to)) return null;
  const r = 6371000;
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const formatArrivalTime = (arrivalMs) =>
  new Date(arrivalMs).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

const formatArrivingIn = (minutes) => {
  if (!Number.isFinite(minutes) || minutes < 0) return "Soon";
  const rounded = Math.max(1, Math.round(minutes));
  return `${rounded} min${rounded === 1 ? "" : "s"}`;
};

const formatDistance = (meters) => {
  if (!Number.isFinite(meters) || meters <= 0) return "—";
  if (meters < 1000) {
    return `${Math.max(50, Math.round(meters / 10) * 10)} m`;
  }
  return `${(meters / 1000).toFixed(meters >= 10000 ? 1 : 2)} km`;
};

const estimateMinutesFromDistance = (meters) => {
  if (!Number.isFinite(meters) || meters <= 0) return null;
  return (meters * 60) / (DEFAULT_CITY_SPEED_KMPH * 1000);
};

// Order line items are persisted with the seller's raw price; the commission-inclusive
// amount the customer was actually charged lives on paymentBreakdown.lineItems (same
// index order as order.items, since both are built from the same checkout item list).
// Falls back to the raw price*quantity if the breakdown isn't available.
const getItemLineTotal = (order, item, idx) => {
  const breakdownLine = order?.paymentBreakdown?.lineItems?.[idx];
  if (breakdownLine && Number.isFinite(Number(breakdownLine.itemSubtotal))) {
    return Number(breakdownLine.itemSubtotal);
  }
  return Number(item.price || 0) * Number(item.quantity || 0);
};

const getTrackingRoutePhase = (order) => {
  if (!order) return "pickup";

  const workflowStatus = String(order.workflowStatus || "").toUpperCase();
  const legacyStatus = String(order.status || "").toLowerCase();
  const riderStep = Number(order.deliveryRiderStep) || 0;

  const isDeliveryPhase =
    workflowStatus === "OUT_FOR_DELIVERY" ||
    workflowStatus === "DELIVERED" ||
    workflowStatus === "DISPUTED" ||
    legacyStatus === "out_for_delivery" ||
    legacyStatus === "delivered" ||
    legacyStatus === "disputed" ||
    riderStep >= 3 ||
    Boolean(order.pickupConfirmedAt);

  return isDeliveryPhase ? "delivery" : "pickup";
};

const matchesOrderIdentifier = (payloadOrderId, identifiers = []) => {
  const normalizedPayloadId = String(payloadOrderId || "").trim();
  if (!normalizedPayloadId) return false;
  return identifiers
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .includes(normalizedPayloadId);
};

const OrderDetailPage = () => {
  const { settings } = useSettings();
  const {
    currentLocation,
    hasValidLocation,
    refreshLocation,
    isFetchingLocation,
  } = useAppLocation();
  const { orderId } = useParams();
  const [showInvoice, setShowInvoice] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showChatModal, setShowChatModal] = useState(false);
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [complaintDetails, setComplaintDetails] = useState(null);
  const [complaintLoading, setComplaintLoading] = useState(false);
  const [complaintError, setComplaintError] = useState("");
  const [returnDetails, setReturnDetails] = useState(null);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [requestingReturn, setRequestingReturn] = useState(false);
  const [isCancellingOrder, setIsCancellingOrder] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [selectedReturnItems, setSelectedReturnItems] = useState({});
  const [returnReason, setReturnReason] = useState("");
  const [returnReasonDetail, setReturnReasonDetail] = useState("");
  const [returnConditionAssurance, setReturnConditionAssurance] = useState(false);
  const [returnImages, setReturnImages] = useState([]);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const fileInputRef = useRef(null);
  const [liveLocation, setLiveLocation] = useState(null);
  const [trail, setTrail] = useState([]);
  const [routePolyline, setRoutePolyline] = useState(null);
  const [handoffOtp, setHandoffOtp] = useState(null);
  const [pickupOtp, setPickupOtp] = useState("");
  const [pickupQr, setPickupQr] = useState("");
  const isPickupReady = String(order?.workflowStatus || "").toUpperCase() === "CUSTOMER_PICKUP_READY";
  // The live push carries the code only once; fetch it after a reload or a missed push.
  useEffect(() => {
    if (!isPickupReady || pickupOtp || !order?.orderId) return undefined;
    let ignore = false;
    customerApi
      .getPickupStatus(order.orderId)
      .then((res) => {
        const status = res.data?.result;
        if (ignore || !status?.ready) return;
        if (status.otp) setPickupOtp(status.otp);
        if (status.qrToken) setPickupQr(status.qrToken);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [isPickupReady, pickupOtp, order?.orderId]);
  const [clockTick, setClockTick] = useState(Date.now());
  const returnWindowMinutes = useMemo(() => {
    // Prefer the Complaint Window's own hours (Admin Settings > Complaints &
    // Settlement) — it can be set independently of the older refundWindowHours
    // field, and this countdown must match what the server actually enforces
    // when raising a complaint (complaintService.js reads complaint.windowHours
    // first, falling back to refundWindowHours only when unset).
    const complaintHours = settings?.complaint?.windowHours;
    if (typeof complaintHours === "number" && complaintHours > 0) {
      return complaintHours * 60;
    }
    if (settings?.refundWindowHours && typeof settings.refundWindowHours === "number" && settings.refundWindowHours > 0) {
      return settings.refundWindowHours * 60;
    }
    const parsed = parseInt(import.meta.env.VITE_RETURN_WINDOW_MINUTES || "1440", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1440;
  }, [settings?.complaint?.windowHours, settings?.refundWindowHours]);
  const routeOriginRef = useRef(null);
  const routeRequestRef = useRef({ phase: "", startedAt: 0 });
  const [returnCountdown, setReturnCountdown] = useState(null);
  const refreshRef = useRef({ inFlight: false, lastAt: 0 });
  const identifiersRef = useRef([]);
  const extraRoomRef = useRef("");

  const navigate = useNavigate();
  const { addToCart } = useCart();
  const [isReordering, setIsReordering] = useState(false);
  const resolveOrderLookupId = (ord) =>
    String(ord?.orderId || ord?.checkoutGroupId || orderId || "").trim();

  const refreshComplaint = async (ord = order) => {
    const lookupId = resolveOrderLookupId(ord);
    if (!lookupId) return;
    setComplaintLoading(true);
    setComplaintError("");
    try {
      const response = await customerApi.getOrderComplaint(lookupId);
      setComplaintDetails(response.data.result || null);
    } catch (error) {
      setComplaintError(error?.response?.data?.message || "Could not load the latest complaint status.");
    } finally {
      setComplaintLoading(false);
    }
  };

  const handleReorder = async () => {
    setIsReordering(true);
    try {
      const res = await customerApi.reorderOrder(resolveOrderLookupId(order));
      const { addable = [], unavailable = [] } = res.data?.result || {};

      for (const item of addable) {
        await addToCart({
          id: item.productId,
          _id: item.productId,
          sellerId: item.sellerId,
          variantSku: item.variantSku,
          variantName: item.variantName,
          name: item.name,
          image: item.image,
          price: item.price,
          salePrice: item.price,
          quantity: item.quantity || 1,
        });
      }

      if (addable.length > 0) {
        toast.success(`${addable.length} item${addable.length === 1 ? '' : 's'} added to cart`);
      }
      if (unavailable.length > 0) {
        toast.message(`${unavailable.length} item${unavailable.length === 1 ? '' : 's'} couldn't be added`, {
          description: unavailable.map((u) => `${u.name} — ${u.reason}`).join(', '),
        });
      }
      if (addable.length > 0) {
        navigate('/checkout');
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to reorder');
    } finally {
      setIsReordering(false);
    }
  };

  const handleBack = () => {
    const idx = window?.history?.state?.idx;
    if (typeof idx === "number" && idx > 0) {
      navigate(-1);
      return;
    }
    navigate("/orders");
  };

  // Scroll to top on load
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const refreshOrder = async () => {
    if (!orderId) return;
    try {
      refreshRef.current.inFlight = true;
      const response = await customerApi.getOrderDetails(orderId);
      setOrder(response.data.result);
    } catch (error) {
      console.error("Failed to refresh order details:", error);
    } finally {
      refreshRef.current.inFlight = false;
    }
  };

  useEffect(() => {
    const isInvalid = !orderId || orderId === "undefined" || orderId === "null";
    if (isInvalid) {
      console.warn(`[OrderDetailPage] Invalid orderId from URL: ${orderId}. Redirecting...`);
      navigate("/orders", { replace: true });
      return;
    }

    const fetchOrderDetails = async () => {
      try {
        refreshRef.current.inFlight = true;
        const response = await customerApi.getOrderDetails(orderId);
        const ord = response.data.result;
        setOrder(ord);

        await refreshComplaint(ord);

        try {
          const retRes = await customerApi.getReturnDetails(resolveOrderLookupId(ord));
          const ret = retRes.data.result;
          setReturnDetails(ret);
          if (ret?.returnPickupOtp) {
            setHandoffOtp(ret.returnPickupOtp);
          }
        } catch {
          setReturnDetails(null);
        }
      } catch (error) {
        console.error("Failed to fetch order details:", error);
        toast.error("Failed to load order details");
      } finally {
        refreshRef.current.inFlight = false;
        setLoading(false);
      }
    };

    if (orderId) {
      fetchOrderDetails();
    }
  }, [orderId]);

  // Keep an open complaint current while this order page is visible. Polling
  // stops automatically once the ticket is resolved.
  useEffect(() => {
    if (!complaintDetails?.complaint || complaintDetails.complaint.status === "CLOSED") return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshComplaint();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [complaintDetails?.complaint?.complaintId, complaintDetails?.complaint?.status, order?.orderId]);

  useEffect(() => {
    if (!orderId) return undefined;
    const getToken = () => {
      const raw = localStorage.getItem("auth_customer");
      if (!raw) return null;
      const trimmed = String(raw).trim();
      if (!trimmed) return null;
      if (trimmed.startsWith("{")) {
        try {
          return JSON.parse(trimmed)?.token || null;
        } catch {
          return trimmed;
        }
      }
      return trimmed;
    };
    getOrderSocket(getToken);
    joinOrderRoom(orderId, getToken);

    // Also join using the canonical order.orderId once loaded (may differ from URL param)
    if (order?.orderId && order.orderId !== orderId) {
      joinOrderRoom(order.orderId, getToken);
    }

    const refresh = () => {
      const now = Date.now();
      if (refreshRef.current.inFlight) return;
      if (now - refreshRef.current.lastAt < 2000) return;
      refreshRef.current.lastAt = now;
      refreshRef.current.inFlight = true;
      customerApi
        .getOrderDetails(orderId)
        .then(async (r) => {
          const ord = r.data.result;
          setOrder(ord);
          try {
            const retRes = await customerApi.getReturnDetails(resolveOrderLookupId(ord));
            setReturnDetails(retRes.data.result);
          } catch {
            setReturnDetails(null);
          }
        })
        .catch(() => { })
        .finally(() => {
          refreshRef.current.inFlight = false;
        });
    };

    const offStatus = onOrderStatusUpdate(getToken, (payload) => {
      // The customer room receives updates for every order belonging to the
      // customer. Never apply another order's event to the currently open one.
      if (!matchesOrderIdentifier(payload?.orderId, identifiersRef.current)) return;
      if (
        payload?.liveLocation &&
        Number.isFinite(Number(payload.liveLocation.lat)) &&
        Number.isFinite(Number(payload.liveLocation.lng))
      ) {
        setLiveLocation({
          ...payload.liveLocation,
          lat: Number(payload.liveLocation.lat),
          lng: Number(payload.liveLocation.lng),
          source: payload.liveLocation.source || "order_socket",
        });
      }
      if (payload?.returnStatus) {
        setOrder((prev) => prev ? { ...prev, returnStatus: payload.returnStatus } : prev);
        setReturnDetails((prev) => ({
          ...(prev || {}),
          ...Object.fromEntries(
            Object.entries(payload).filter(([key, value]) =>
              key.startsWith("return") && value !== undefined
            )
          ),
        }));
      }
      // Immediately update order state from socket payload — no waiting for API re-fetch
      const ws = String(payload?.workflowStatus || "").toUpperCase();
      if (ws) {
        setOrder((prev) => {
          if (!prev) return prev;
          const patched = {
            ...prev,
            workflowStatus: ws,
            displayStatus: undefined,
            ...(payload?.deliveryAssigneeType && { deliveryAssigneeType: payload.deliveryAssigneeType }),
          };
          return {
            ...patched,
            // Keep legacy status in sync for components that read
            // order.status — derived via the same resolver every other
            // module uses instead of a hand-maintained list that only
            // covered 4 of ~14 workflow states (every other transition left
            // order.status stale until the throttled refresh() below landed).
            status: getLegacyStatusFromOrder(patched),
            ...(payload?.customerPickupOtp && { customerPickupOtp: payload.customerPickupOtp }),
          };
        });
      }
      if (payload?.customerPickupOtp) {
        setPickupOtp(payload.customerPickupOtp);
      }
      if (payload?.customerPickupQr) {
        setPickupQr(payload.customerPickupQr);
      }
      refresh();
    });
    const offOtp = onCustomerOtp(getToken, (payload) => {
      if (matchesOrderIdentifier(payload?.orderId, identifiersRef.current) && (payload?.code || payload?.otp)) {
        setHandoffOtp(payload.code || payload.otp);
        toast.info("Delivery OTP received — share with rider if asked.");
      }
    });
    const offReturnOtp = onReturnPickupOtp(getToken, (payload) => {
      if (matchesOrderIdentifier(payload?.orderId, identifiersRef.current) && payload?.otp) {
        setHandoffOtp(payload.otp);
        toast.info("Return pickup OTP received — share with rider.");
      }
    });

    return () => {
      offStatus();
      offOtp();
      offReturnOtp();
      leaveOrderRoom(orderId, getToken);
    };
  }, [orderId]);

  useEffect(() => {
    identifiersRef.current = [orderId, order?.orderId, order?.checkoutGroupId]
      .map((value) => String(value || "").trim())
      .filter(Boolean);
  }, [orderId, order?.orderId, order?.checkoutGroupId]);

  useEffect(() => {
    if (!orderId) return undefined;
    const getToken = () => {
      const raw = localStorage.getItem("auth_customer");
      if (!raw) return null;
      const trimmed = String(raw).trim();
      if (!trimmed) return null;
      if (trimmed.startsWith("{")) {
        try {
          return JSON.parse(trimmed)?.token || null;
        } catch {
          return trimmed;
        }
      }
      return trimmed;
    };

    const nextExtraRoom =
      order?.orderId && order.orderId !== orderId ? String(order.orderId) : "";

    if (extraRoomRef.current && extraRoomRef.current !== nextExtraRoom) {
      leaveOrderRoom(extraRoomRef.current, getToken);
      extraRoomRef.current = "";
    }

    if (nextExtraRoom && extraRoomRef.current !== nextExtraRoom) {
      joinOrderRoom(nextExtraRoom, getToken);
      extraRoomRef.current = nextExtraRoom;
    }

    return () => {
      if (extraRoomRef.current) {
        leaveOrderRoom(extraRoomRef.current, getToken);
        extraRoomRef.current = "";
      }
    };
  }, [orderId, order?.orderId]);

  // Subscribe with the canonical business order ID. The route parameter can
  // also be a Mongo ID (for example after checkout), while tracking writers
  // always use order.orderId.
  useEffect(() => {
    const trackingOrderId = order?.orderId || orderId;
    if (!trackingOrderId) return undefined;

    console.log(`[OrderDetailPage] Setting up Firebase subscriptions for order ${trackingOrderId}`);
    const offLocation = subscribeToOrderLocation(trackingOrderId, (loc) => {
      console.log(`[OrderDetailPage] Location update:`, loc);
      setLiveLocation(loc);
    });
    const offTrail = subscribeToOrderTrail(trackingOrderId, (t) => {
      console.log(`[OrderDetailPage] Trail update: ${t.length} points`);
      setTrail(t);
    });
    const offRoute = subscribeToOrderRoute(trackingOrderId, (route) => {
      console.log(`[OrderDetailPage] Route update:`, route);
      setRoutePolyline(route);
    });

    return () => {
      console.log(`[OrderDetailPage] Cleaning up Firebase subscriptions for order ${trackingOrderId}`);
      offLocation && offLocation();
      offTrail && offTrail();
      offRoute && offRoute();
    };
  }, [orderId, order?.orderId]);

  // Initial/refresh fallback from MongoDB. Socket events replace this as soon
  // as the guest courier sends another GPS point.
  useEffect(() => {
    const fallback = order?.guestCourierLiveLocation;
    const updatedAt = new Date(fallback?.lastUpdatedAt || 0).getTime();
    const isRecent = Number.isFinite(updatedAt) && Date.now() - updatedAt <= 10 * 60 * 1000;
    if (
      isRecent &&
      Number.isFinite(Number(fallback?.lat)) &&
      Number.isFinite(Number(fallback?.lng))
    ) {
      setLiveLocation({
        ...fallback,
        lat: Number(fallback.lat),
        lng: Number(fallback.lng),
        source: fallback.source || "order_snapshot",
      });
    }
  }, [order?.guestCourierLiveLocation?.lastUpdatedAt]);

  useEffect(() => {
    const iv = setInterval(() => setClockTick(Date.now()), 30000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (!order) {
      setReturnCountdown(null);
      return;
    }

    const calculateCountdown = () => {
      const isDelivered =
        order.status === "delivered" ||
        order.status === "disputed" ||
        order.workflowStatus === "DELIVERED" ||
        order.workflowStatus === "DISPUTED" ||
        Boolean(order.deliveredAt);

      if (!isDelivered) {
        setReturnCountdown(null);
        return;
      }
      const windowStart = new Date(order.deliveredAt || order.createdAt).getTime();
      const now = Date.now();
      const windowMs = returnWindowMinutes * 60 * 1000;
      const remaining = Math.max(0, (windowStart + windowMs) - now);

      if (remaining <= 0) {
        setReturnCountdown(0);
        return;
      }

      const totalSeconds = Math.floor(remaining / 1000);
      const hours = Math.floor(totalSeconds / 3600);
      const mins = Math.floor((totalSeconds % 3600) / 60);
      const secs = totalSeconds % 60;

      if (hours > 0) {
        const formattedHours = hours.toString().padStart(2, "0");
        const formattedMins = mins.toString().padStart(2, "0");
        const formattedSecs = secs.toString().padStart(2, "0");
        setReturnCountdown(`${formattedHours}:${formattedMins}:${formattedSecs}`);
      } else {
        setReturnCountdown(`${mins}:${secs.toString().padStart(2, "0")}`);
      }
    };

    calculateCountdown();
    const iv = setInterval(calculateCountdown, 1000);
    return () => clearInterval(iv);
  }, [order, returnWindowMinutes]);

  const handleOpenInMaps = () => {
    const loc = order?.address?.location;
    const dest =
      loc &&
        typeof loc.lat === "number" &&
        typeof loc.lng === "number" &&
        Number.isFinite(loc.lat) &&
        Number.isFinite(loc.lng)
        ? loc
        : null;

    const rider =
      liveLocation &&
        typeof liveLocation.lat === "number" &&
        typeof liveLocation.lng === "number"
        ? liveLocation
        : null;

    if (rider && dest) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&origin=${rider.lat},${rider.lng}&destination=${dest.lat},${dest.lng}`,
        "_blank",
      );
      return;
    }

    if (dest) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}`,
        "_blank",
      );
      return;
    }

    window.open("https://maps.google.com", "_blank");
  };

  const status = order ? getLegacyStatusFromOrder(order) : null;
  const isDeliveredOrder =
    status === "delivered" ||
    status === "disputed" ||
    order?.workflowStatus === "DELIVERED" ||
    order?.workflowStatus === "DISPUTED" ||
    Boolean(order?.deliveredAt);
  const cancellationState = getCustomerCancellationState(order);
  const canCancelOrder = canCustomerCancelOrder(order);
  const cancellationRequestStatus = String(order?.cancellationRequest?.status || "none").toLowerCase();
  const isAwaitingOnlinePayment =
    Boolean(order) &&
    order.paymentMode === "ONLINE" &&
    order.paymentStatus !== "PAID" &&
    status !== "cancelled";
  const returnCourier = order?.returnDeliveryAssignee ||
    (order?.returnDeliveryBoy && typeof order.returnDeliveryBoy === "object"
      ? order.returnDeliveryBoy
      : null);
  const activeReturnStatus = String(returnDetails?.returnStatus || order?.returnStatus || "");
  const isActiveReturnTracking = [
    "return_pickup_assigned",
    "return_in_transit",
    "return_drop_pending",
  ].includes(activeReturnStatus) && Boolean(returnCourier);
  const sellerLocation = coordsToLatLng(order?.seller?.location?.coordinates);
  const customerOwnLocation = hasValidLocation
    ? { lat: Number(currentLocation.latitude), lng: Number(currentLocation.longitude) }
    : null;
  const routePhase = getTrackingRoutePhase(order);
  const routeMatchesPhase =
    routePhase === "pickup"
      ? routePolyline?.phase
        ? routePolyline.phase === routePhase
        : !!routePolyline?.polyline
      : routePolyline?.phase === routePhase;
  const activeRoutePolyline = routeMatchesPhase ? routePolyline : null;
  const estimatedArrival = useMemo(() => {
    if (!order) {
      return {
        arrivalTimeText: "--",
        arrivingInText: "--",
      };
    }

    if (isDeliveredOrder) {
      return {
        arrivalTimeText: "Arrived",
        arrivingInText: "Delivered",
      };
    }

    // Admin-configured delivery deadline wins over the distance-based guess.
    const deadlineMs = order?.deliveryTimer?.deadlineAt
      ? new Date(order.deliveryTimer.deadlineAt).getTime()
      : null;
    if (deadlineMs) {
      return {
        arrivalTimeText: formatArrivalTime(deadlineMs),
        arrivingInText:
          deadlineMs > clockTick ? formatRemaining(deadlineMs - clockTick) : "Delayed",
        totalDistanceText: "—",
      };
    }

    const targetLocation =
      routePhase === "delivery" ? order?.address?.location : sellerLocation;

    let minutes = null;
    const routeDurationSeconds = Number(activeRoutePolyline?.duration);
    if (Number.isFinite(routeDurationSeconds) && routeDurationSeconds > 0) {
      minutes = routeDurationSeconds / 60;
    } else {
      const routeDistanceMeters = Number(activeRoutePolyline?.distanceMeters);
      minutes =
        estimateMinutesFromDistance(routeDistanceMeters) ??
        estimateMinutesFromDistance(distanceMeters(liveLocation, targetLocation));
    }

    if (!Number.isFinite(minutes) || minutes <= 0) {
      minutes = status === "confirmed" ? 12 : 8;
    }

    const arrivalMs = clockTick + minutes * 60 * 1000;
    const routeDistanceMeters = Number(
      activeRoutePolyline?.distanceMeters ?? activeRoutePolyline?.distance,
    );
    return {
      arrivalTimeText: formatArrivalTime(arrivalMs),
      arrivingInText: formatArrivingIn(minutes),
      totalDistanceText: formatDistance(
        routeDistanceMeters ||
        distanceMeters(liveLocation, targetLocation),
      ),
    };
  }, [
    activeRoutePolyline?.distanceMeters,
    activeRoutePolyline?.duration,
    liveLocation,
    order,
    routePhase,
    sellerLocation,
    status,
    isDeliveredOrder,
    clockTick,
  ]);

  useEffect(() => {
    if (!orderId || isDeliveredOrder || status === "cancelled") return;
    if (!hasValidLatLng(liveLocation)) return;

    const currentOrigin = {
      lat: liveLocation.lat,
      lng: liveLocation.lng,
    };
    const originDrift =
      routeOriginRef.current && hasValidLatLng(routeOriginRef.current)
        ? distanceMeters(routeOriginRef.current, currentOrigin)
        : null;
    const routeIsFresh =
      activeRoutePolyline?.polyline &&
      originDrift !== null &&
      originDrift < ROUTE_REFRESH_THRESHOLD_M &&
      routePhase === activeRoutePolyline?.phase;

    if (routeIsFresh) return;

    const now = Date.now();
    if (
      routeRequestRef.current.phase === routePhase &&
      now - routeRequestRef.current.startedAt < ROUTE_REFRESH_INTERVAL_MS &&
      (originDrift === null || originDrift < ROUTE_REFRESH_THRESHOLD_M)
    ) {
      return;
    }

    routeRequestRef.current = { phase: routePhase, startedAt: now };
    let ignore = false;

    customerApi
      .getOrderRoute(orderId, {
        phase: routePhase,
        originLat: liveLocation.lat,
        originLng: liveLocation.lng,
        _t: now,
      })
      .then((response) => {
        if (ignore) return;
        const nextRoute = response.data?.result;
        if (nextRoute?.polyline) {
          setRoutePolyline(nextRoute);
          routeOriginRef.current = currentOrigin;
        }
      })
      .catch(() => { });

    return () => {
      ignore = true;
    };
  }, [
    activeRoutePolyline?.polyline,
    liveLocation,
    orderId,
    routePhase,
    status,
    isDeliveredOrder,
  ]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-slate-50 to-white">
        <Loader2 className="animate-spin text-brand-600" size={32} />
      </div>
    );
  }

  const canRequestReturn = () => {
    if (!order) return false;
    if (order.status === "cancelled") {
      return false;
    }
    const isOrderDelivered =
      order.status === "delivered" ||
      order.status === "disputed" ||
      order.workflowStatus === "DELIVERED" ||
      order.workflowStatus === "DISPUTED" ||
      Boolean(order.deliveredAt);
    if (!isOrderDelivered) return false;
    if (
      returnDetails &&
      returnDetails.returnStatus &&
      returnDetails.returnStatus !== "none" &&
      returnDetails.returnStatus !== null
    ) {
      return false;
    }

    const windowStart = new Date(order.deliveredAt || order.createdAt).getTime();
    const now = Date.now();
    const windowMs = returnWindowMinutes * 60 * 1000;
    return now - windowStart <= windowMs;
  };

  const toggleItemSelection = (index) => {
    setSelectedReturnItems((prev) => {
      const next = { ...prev };
      if (next[index]) {
        delete next[index];
      } else {
        next[index] = { quantity: order.items[index].quantity };
      }
      return next;
    });
  };

  const handleReturnSubmit = async () => {
    if (!order) return;
    if (!Object.keys(selectedReturnItems).length) {
      toast.error("Please select at least one item to return.");
      return;
    }
    if (!returnReason.trim()) {
      toast.error("Please provide a reason for return.");
      return;
    }
    if (!returnConditionAssurance) {
      toast.error("Please confirm that the product is in good condition with accessories.");
      return;
    }
    if (returnImages.length === 0) {
      toast.error("Please upload at least 1 image of the product.");
      return;
    }

    const payload = {
      items: Object.entries(selectedReturnItems).map(([idx, val]) => ({
        itemIndex: Number(idx),
        quantity: val.quantity,
      })),
      reason: returnReason,
      reasonDetail: returnReasonDetail,
      conditionAssurance: returnConditionAssurance,
      images: returnImages,
    };

    try {
      setRequestingReturn(true);
      await customerApi.requestReturn(order.orderId, payload);
      toast.success("Return request submitted");
      setShowReturnModal(false);
      setSelectedReturnItems({});
      setReturnReason("");
      setReturnReasonDetail("");
      setReturnConditionAssurance(false);
      setReturnImages([]);

      const [orderRes, retRes] = await Promise.all([
        customerApi.getOrderDetails(orderId),
        customerApi.getReturnDetails(resolveOrderLookupId(order)),
      ]);
      setOrder(orderRes.data.result);
      setReturnDetails(retRes.data.result);
    } catch (error) {
      console.error("Failed to submit return request", error);
      toast.error(
        error.response?.data?.message || "Failed to submit return request",
      );
    } finally {
      setRequestingReturn(false);
    }
  };

  const handleImageSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const remaining = 5 - returnImages.length;
    const toProcess = files.slice(0, remaining);

    setIsUploadingImage(true);
    const newImages = [];

    for (const file of toProcess) {
      try {
        const formData = new FormData();
        formData.append("file", file);
        let url;
        try {
          const { default: axiosInstance } = await import("@core/api/axios");
          const uploadRes = await axiosInstance.post("/media/upload", formData, {
            headers: { "Content-Type": "multipart/form-data" },
          });
          url =
            uploadRes.data?.result?.url ||
            uploadRes.data?.data?.url ||
            uploadRes.data?.url;
        } catch {
          url = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.readAsDataURL(file);
          });
        }
        if (url) newImages.push(url);
      } catch (err) {
        toast.error("Failed to process image.");
      }
    }

    setReturnImages((prev) => [...prev, ...newImages].slice(0, 5));
    setIsUploadingImage(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeImage = (index) => {
    setReturnImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRetryPayment = async () => {
    try {
      if (!order) return;
      const paymentRef =
        Number(order.checkoutGroupSize || 1) > 1
          ? (order.checkoutGroupId || order.orderId)
          : order.orderId;
      const response = await customerApi.createPaymentOrder({
        orderRef: paymentRef,
      });
      const checkout = response.data?.result;
      if (!response.data.success || !checkout?.razorpayOrderId) {
        toast.error(response.data.message || "Failed to initiate payment");
        return;
      }

      await openRazorpayCheckout({
        razorpayOrderId: checkout.razorpayOrderId,
        amount: checkout.amount,
        currency: checkout.currency,
        keyId: checkout.keyId,
        description: `Order #${formatOrderId(order)}`,
        onSuccess: async ({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) => {
          try {
            await customerApi.verifyPaymentStatus(razorpayOrderId, {
              razorpayPaymentId,
              razorpaySignature,
            });
            toast.success("Payment successful");
          } catch {
            toast.success("Payment received — confirming shortly");
          }
          refreshOrder();
        },
        onFailure: (error) => {
          toast.error(error?.description || "Payment failed. Please try again.");
        },
      });
    } catch (err) {
      console.error("[OrderDetailPage] Retry payment error:", err);
      toast.error(
        err?.response?.data?.message ||
        err?.message ||
        "Unable to start payment. Please try again later.",
      );
    }
  };

  const handleCancelOrder = () => {
    if (!order || !canCustomerCancelOrder(order) || isCancellingOrder) {
      return;
    }
    setShowCancelModal(true);
  };

  const handleConfirmCancelOrder = async (reason) => {
    if (!order || !canCustomerCancelOrder(order) || isCancellingOrder) {
      return;
    }

    const cancellationState = getCustomerCancellationState(order);
    const isApprovalFlow =
      cancellationState === CUSTOMER_CANCELLATION_STATE.APPROVAL_REQUIRED;

    try {
      setIsCancellingOrder(true);
      const cancelResponse = await customerApi.cancelOrder(resolveOrderLookupId(order), {
        reason,
      });

      const updatedOrder = cancelResponse?.data?.result;
      if (updatedOrder) {
        setOrder(updatedOrder);
      }

      setShowCancelModal(false);

      if (cancelResponse?.status === 202 || isApprovalFlow) {
        toast.success("Cancellation request sent to admin for approval");
      } else {
        setReturnDetails(null);
        setShowReturnModal(false);
        toast.success("Order cancelled successfully");
      }
    } catch (error) {
      console.error("Failed to cancel order:", error);
      toast.error(error?.response?.data?.message || "Failed to cancel order");
    } finally {
      setIsCancellingOrder(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-b from-slate-50 to-white px-4">
        <Loader2 className="h-10 w-10 animate-spin text-brand-600 mb-3" />
        <p className="text-sm font-bold text-slate-700">Loading order details...</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-b from-slate-50 to-white px-4 text-center">
        <div className="h-20 w-20 rounded-full bg-slate-100 flex items-center justify-center mb-4 text-slate-400">
          <Package size={44} />
        </div>
        <h3 className="text-xl font-black text-slate-800 tracking-tight">Order Not Found</h3>
        <p className="text-sm text-slate-500 mt-2 max-w-sm leading-relaxed">
          We couldn't retrieve this order. It may have expired, or you might be logged in under a different account.
        </p>
        <div className="flex items-center gap-3 mt-6">
          <button
            onClick={() => refreshOrder()}
            className="px-5 py-2.5 rounded-2xl bg-white border border-slate-200 text-slate-700 font-bold text-xs shadow-xs hover:bg-slate-50 transition-colors"
          >
            Retry
          </button>
          <Link
            to="/orders"
            className="px-5 py-2.5 rounded-2xl bg-brand-600 text-white font-bold text-xs shadow-sm hover:bg-brand-700 transition-colors"
          >
            Back to my orders
          </Link>
        </div>
      </div>
    );
  }

  return (
    <AccountLayout
      title="Order"
      subtitle={`#${formatOrderId(order)}`}
      onBack={handleBack}
      wide
    >
      <div className="max-w-2xl mx-auto md:mx-0 md:max-w-none px-4 md:px-0 py-4 md:pt-0 space-y-4">
        {/* Payment Required Card - Only for Online Pending Orders */}
        {isAwaitingOnlinePayment && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-brand-50 rounded-3xl p-5 shadow-sm border border-brand-100 relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 p-4 opacity-10">
              <CreditCard size={64} className="text-brand-600" />
            </div>
            <div className="relative z-10 flex items-center justify-between gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="w-2 h-2 rounded-full bg-brand-500 animate-pulse" />
                  <h3 className="text-sm font-black text-brand-900 uppercase tracking-tight">Payment Required</h3>
                </div>
                <p className="text-xs text-brand-700 font-medium leading-relaxed">
                  Complete your payment of <span className="font-bold">₹{order.pricing.total}</span> to proceed with this order.
                </p>
              </div>
              <button
                onClick={handleRetryPayment}
                className="bg-brand-600 hover:bg-brand-700 text-white px-5 py-2.5 rounded-xl text-xs font-black shadow-lg shadow-brand-200 transition-all active:scale-95 flex items-center gap-2 uppercase tracking-wide shrink-0"
              >
                Pay Now <ArrowRight size={14} />
              </button>
            </div>
          </motion.div>
        )}

        {/* External courier tracking */}
        {!isAwaitingOnlinePayment && order.externalTrackingLink && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900">Shipment tracking</p>
              <p className="text-xs text-slate-500">
                {order.externalLogisticsProvider || "Courier partner"}
              </p>
            </div>
            <a
              href={order.externalTrackingLink}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-bold text-primary-600 hover:underline"
            >
              Track shipment
            </a>
          </div>
        )}

        {/* Enhanced Map with Cleaner Design - Hide when delivered, disputed or cancelled.
            Also hidden for self-pickup orders: there's no rider to search for,
            track, or estimate an arrival time for — the customer travels to
            the store, not the other way around. */}
        {!isAwaitingOnlinePayment && !isDeliveredOrder && status !== "cancelled"
          // A seller-assigned guest courier is "external" logistics but shows simulated/live tracking.
          && (order.logisticsMode !== "external" || order.deliveryAssigneeType === "guest" || order.deliveryAssignee?.type === "guest") && !order.externalTrackingLink
          && order.fulfillmentMethod !== "customer_pickup" && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-3xl overflow-hidden shadow-lg border border-slate-200/50"
          >
            <LiveTrackingMap
              status={getLegacyStatusFromOrder(order)}
              workflowStatus={order.workflowStatus}
              eta={estimatedArrival.arrivingInText}
              riderName={order.deliveryAssignee?.name || order.deliveryBoy?.name || "Delivery Partner"}
              riderPhoto={order.deliveryAssignee?.profileImage || order.deliveryBoy?.profileImage}
              riderPhone={order.deliveryAssignee?.phone || order.deliveryBoy?.phone}
              riderEmail={order.deliveryAssignee?.email || order.deliveryBoy?.email}
              riderLocation={liveLocation}
              sellerLocation={sellerLocation}
              destinationLocation={
                order.address?.location?.lat
                  ? order.address.location
                  : activeRoutePolyline?.destination || null
              }
              routePhase={routePhase}
              routePolyline={activeRoutePolyline}
              isGuestCourier={order.deliveryAssigneeType === "guest" || order.deliveryAssignee?.type === "guest"}
              onFetchRoute={(params) => customerApi.getOrderRoute(resolveOrderLookupId(order), params)}
              onOpenInMaps={handleOpenInMaps}
              onOpenChat={() => setShowChatModal(true)}
            />
          </motion.div>
        )}

        {/* Self-pickup orders get a route from the customer to the store
            instead — there's no rider to track, but the customer still
            needs to know how to get there. */}
        {!isAwaitingOnlinePayment && !isDeliveredOrder && status !== "cancelled"
          && order.fulfillmentMethod === "customer_pickup" && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <PickupRouteMap
              customerLocation={customerOwnLocation}
              storeLocation={sellerLocation}
              storeName={order?.seller?.shopName || "the store"}
              onRequestLocation={refreshLocation}
              isLocating={isFetchingLocation}
            />
          </motion.div>
        )}

        {order?.partialCancellation?.isPartial && (
          <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3">
            <Clock className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
            <p className="text-xs font-semibold text-amber-800">
              An item was removed from this order{order?.partialCancellation?.reason ? ` — ${order.partialCancellation.reason}` : "."}
              {order?.schedule?.deliveryDate && order?.schedule?.windowLabel
                ? ` The rest of your order is still on track for ${new Date(order.schedule.deliveryDate).toLocaleDateString()} · ${order.schedule.windowLabel}.`
                : " The rest of your order is unaffected."}
            </p>
          </div>
        )}

        {(() => {
          const timeline = Array.isArray(order?.modificationTimeline) ? order.modificationTimeline : [];
          const lastAdd = [...timeline].reverse().find((entry) => entry?.type === "items_added");
          if (!lastAdd) return null;
          const cashDue = Number(lastAdd.meta?.cashDueAtDelivery || 0);
          return (
            <div className="flex items-start gap-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3">
              <Package className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
              <p className="text-xs font-semibold text-emerald-800">
                Items were added to this order (₹{Number(lastAdd.meta?.deltaAmount || 0).toFixed(0)} extra).
                {cashDue > 0
                  ? ` ₹${cashDue.toFixed(0)} of this will be collected at delivery.`
                  : " Paid from your wallet."}
              </p>
            </div>
          );
        })()}

        {/* Order Progress Tracker - New Component */}
        {!isAwaitingOnlinePayment && (
          <OrderProgressTracker
            order={order}
            estimatedArrivalText={estimatedArrival.arrivalTimeText}
            arrivingInText={estimatedArrival.arrivingInText}
            totalDistanceText={estimatedArrival.totalDistanceText}
          />
        )}

        {/* Proximity-based Delivery OTP Display */}
        {!isDeliveredOrder && (
          <DeliveryOtpDisplay
            orderId={order?.orderId || orderId}
            checkoutGroupId={order?.checkoutGroupId || orderId}
            initialOtp={order?.activeDeliveryOtp}
          />
        )}

        {order?.fulfillmentMethod === "customer_pickup" && (
          <div className="rounded-3xl border border-emerald-100 bg-emerald-50 p-5 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Store Pickup</p>
            <p className="text-sm text-emerald-900">
              {String(order.workflowStatus || "").toUpperCase() === "CUSTOMER_PICKUP_READY"
                ? "Your order is ready. Show the OTP or QR code at the shop."
                : "The seller will notify you when your order is ready for pickup."}
            </p>
            {pickupOtp && (
              <div className="rounded-2xl bg-white p-4 text-center">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Pickup OTP</p>
                <p className="text-3xl font-black tracking-[0.3em] text-slate-900 mt-2">{pickupOtp}</p>
                <p className="text-[11px] text-slate-500 mt-2">Tell the seller this code — they'll enter it to confirm it's you.</p>
              </div>
            )}
            {pickupQr && (
              <div className="rounded-2xl bg-white p-4 text-center">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Pickup QR Token</p>
                <p className="text-sm font-mono break-all text-slate-800 mt-2">{pickupQr}</p>
              </div>
            )}
            {isPickupReady && !pickupOtp && !pickupQr && (
              <div className="rounded-2xl bg-white p-4 text-center">
                <p className="text-xs font-semibold text-slate-500">
                  Loading your pickup code… If it doesn't appear, ask the shop to resend it.
                </p>
              </div>
            )}
          </div>
        )}



        {/* Pickup Location Card - Redesigned */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100"
        >
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-2xl bg-orange-50 flex items-center justify-center flex-shrink-0">
              <Store size={24} className="text-orange-600" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <p className="text-xs font-bold text-orange-600 uppercase tracking-wider">Pickup Location</p>
              </div>
              <h4 className="font-bold text-slate-900 text-base mb-1">
                {order?.sellerStoreName || order?.seller?.shopName || "Store Location"}
              </h4>
              <p className="text-sm text-slate-500 leading-relaxed">
                {order.address?.address || "Address not available"}
              </p>
            </div>
            <button
              onClick={handleOpenInMaps}
              className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center hover:bg-slate-200 transition-colors flex-shrink-0"
            >
              <Navigation2 size={18} className="text-slate-700" />
            </button>
          </div>
        </motion.div>

        {/* Delivery Address Card - Redesigned */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100"
        >
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-2xl bg-brand-50 flex items-center justify-center flex-shrink-0">
              <MapPin size={24} className="text-brand-600" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <p className="text-xs font-bold text-brand-600 uppercase tracking-wider">Delivery Address</p>
                <span className="bg-brand-50 text-brand-700 text-[10px] px-2 py-0.5 rounded-full font-bold">
                  {order.address.type}
                </span>
              </div>
              <h4 className="font-bold text-slate-900 text-base mb-1">{order.address.name}</h4>
              <p className="text-sm text-slate-500 leading-relaxed">
                {order.address.address}, {order.address.city}
              </p>
              {order.address?.location &&
                typeof order.address.location.lat === "number" &&
                typeof order.address.location.lng === "number" && (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 bg-brand-50 px-2 py-1 rounded-lg">
                    <CheckCircle size={14} className="text-brand-600" />
                    Precise location confirmed
                  </p>
                )}
              <p className="text-sm text-slate-800 font-semibold mt-3 flex items-center gap-2">
                <Phone size={16} className="text-slate-400" />
                {order.address.phone}
              </p>
            </div>
          </div>
        </motion.div>

        {/* Order Items - Compact Design */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100"
        >
          <div className="mb-4">
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Package size={18} className="text-slate-400" />
              Order Items
            </h3>
            {(order?.sellerStoreName || order?.seller?.shopName) && (
              <p className="text-xs text-slate-500 font-medium mt-1 ml-6">
                Sold by {order.sellerStoreName || order.seller.shopName}
              </p>
            )}
          </div>
          <div className="space-y-3">
            {order.items.map((item, idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 p-3 rounded-2xl hover:bg-slate-50 transition-colors">
                <div className="h-14 w-14 bg-slate-50 rounded-xl overflow-hidden flex-shrink-0 border border-slate-100">
                  <img
                    src={item.image ? applyCloudinaryTransform(item.image) : "/assets/placeholder.png"}
                    alt={item.name}
                    loading="lazy"
                    className="h-full w-full object-cover"
                    onError={(e) => {
                      e.currentTarget.src = "/assets/placeholder.png";
                    }}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="font-semibold text-slate-800 text-sm mb-0.5 truncate">
                    {item.name}
                  </h4>
                  <p className="text-slate-500 text-xs font-medium">
                    Qty: {qtyLabel(item)}
                  </p>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="font-bold text-slate-900">
                    ₹{getItemLineTotal(order, item, idx)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Bill Summary - Cleaner Design */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100"
        >
          <h3 className="text-base font-bold text-slate-800 mb-4">Bill Summary</h3>
          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Item Total</span>
              <span className="font-semibold">₹{order.paymentBreakdown?.productSubtotal ?? order.pricing.subtotal}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Delivery Fee</span>
              <span
                className={
                  order.pricing.deliveryFee === 0 ? "text-brand-600 font-bold" : "font-semibold"
                }>
                {order.pricing.deliveryFee === 0
                  ? "FREE"
                  : `₹${order.pricing.deliveryFee}`}
              </span>
            </div>
            {/* Collapsed dropdown for ancillary fees, surcharges and taxes —
                same component used on the checkout page so both bill views
                stay visually and structurally consistent. */}
            <TaxesAndChargesDropdown
              handlingFee={order.paymentBreakdown?.handlingFeeCharged}
              packingFee={order.paymentBreakdown?.packingFeeCharged}
              packagingChargeAmount={order.paymentBreakdown?.packagingChargeAmount}
              customerSurchargeAmount={order.paymentBreakdown?.customerSurchargeAmount}
              customerSurchargeReason={
                order.paymentBreakdown?.customerSurchargeReason ||
                order.paymentBreakdown?.snapshots?.customerSurcharge?.reason
              }
              oddHourSurchargeAmount={order.paymentBreakdown?.oddHourSurchargeAmount}
              weatherSurchargeAmount={order.paymentBreakdown?.weatherSurchargeAmount}
              taxAmount={order.paymentBreakdown?.taxTotal}
              taxableAmount={order.paymentBreakdown?.productSubtotal ?? order.pricing?.subtotal}
              gstRates={(order.paymentBreakdown?.lineItems || order.items || []).map(
                (item) => item.gstSlab ?? item.gstRate ?? item.gst,
              )}
              cgstAmount={order.paymentBreakdown?.cgstTotal}
              sgstAmount={order.paymentBreakdown?.sgstTotal}
              igstAmount={order.paymentBreakdown?.igstTotal}
              isInterState={order.paymentBreakdown?.taxJurisdiction === "inter_state"}
            />
            {Number(order.paymentBreakdown?.discountTotal || 0) > 0 && (
              <div className="flex justify-between text-brand-600">
                <span>Coupon Discount</span>
                <span className="font-semibold">-₹{order.paymentBreakdown.discountTotal}</span>
              </div>
            )}
            {order.pricing.tip > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Tip</span>
                <span className="font-semibold">₹{order.pricing.tip}</span>
              </div>
            )}
            {Number(order.paymentBreakdown?.walletAmount || 0) > 0 && (
              <div className="flex justify-between text-brand-600">
                <span>Wallet Applied</span>
                <span className="font-semibold">-₹{order.paymentBreakdown.walletAmount}</span>
              </div>
            )}
            <div className="border-t border-slate-100 mt-3 pt-3 flex justify-between items-center">
              <span className="text-base font-bold text-slate-900">
                Total Amount
              </span>
              <span className="text-xl font-black text-brand-600">
                ₹{Number(order.paymentBreakdown?.grandTotal ?? order.pricing?.total ?? 0).toFixed(2).replace(/\.00$/, "")}
              </span>
            </div>
          </div>

          {/* Payment Method */}
          <div className="mt-4 bg-slate-50 rounded-2xl p-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 bg-white rounded-xl flex items-center justify-center shadow-sm">
                <CreditCard size={18} className="text-slate-700" />
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Payment
                </p>
                <p className="text-sm font-bold text-slate-900">
                  {order.payment.method === "cash"
                    ? "Cash on Delivery"
                    : order.payment.method}
                </p>
              </div>
            </div>
          </div>
        </motion.div>

        {cancellationRequestStatus !== "none" && status !== "cancelled" && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.32 }}
            className={`rounded-3xl p-4 border ${
              cancellationRequestStatus === "pending"
                ? "bg-amber-50 border-amber-200"
                : cancellationRequestStatus === "rejected"
                  ? "bg-rose-50 border-rose-200"
                  : "bg-slate-50 border-slate-200"
            }`}
          >
            <p className="text-sm font-bold text-slate-900">
              {cancellationRequestStatus === "pending"
                ? "Cancellation request is under admin review"
                : cancellationRequestStatus === "rejected"
                  ? "Cancellation request was rejected"
                  : "Cancellation request updated"}
            </p>
            {order?.cancellationRequest?.reason && (
              <p className="mt-1 text-xs text-slate-600">
                Reason: {order.cancellationRequest.reason}
              </p>
            )}
            {order?.cancellationRequest?.adminNote && (
              <p className="mt-1 text-xs text-slate-600">
                Admin note: {order.cancellationRequest.adminNote}
              </p>
            )}
          </motion.div>
        )}

        {(status === "disputed" || order?.workflowStatus === "DISPUTED" || Boolean(order?.disputeRef)) && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.32 }}
            className="rounded-3xl p-5 border border-amber-200 bg-amber-50/90 shadow-xs"
          >
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500 animate-pulse" />
              <p className="text-sm font-bold text-amber-900">
                Dispute Under Review
              </p>
            </div>
            <p className="mt-1 text-xs text-amber-800 leading-relaxed">
              Your dispute has been submitted. Our support team is reviewing the issue and will resolve it shortly.
            </p>
          </motion.div>
        )}

        {/* Action Buttons - Redesigned */}
        {canCancelOrder && (
          <motion.button
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.33 }}
            onClick={handleCancelOrder}
            disabled={isCancellingOrder}
            className="w-full py-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 font-bold hover:bg-rose-100 transition-all flex items-center justify-center gap-2 text-sm shadow-sm disabled:opacity-70 disabled:cursor-not-allowed active:scale-[0.98]"
          >
            {isCancellingOrder ? (
              <>
                <Loader2 size={18} className="animate-spin" /> Cancelling...
              </>
            ) : (
              <>
                <X size={18} />
                {cancellationState === CUSTOMER_CANCELLATION_STATE.APPROVAL_REQUIRED
                  ? "Request Cancellation"
                  : "Cancel Order"}
              </>
            )}
          </motion.button>
        )}

        {isDeliveredOrder && (
          <motion.button
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.32 }}
            onClick={handleReorder}
            disabled={isReordering}
            className="w-full py-3.5 rounded-2xl bg-brand-600 text-white font-bold hover:bg-brand-700 transition-all flex items-center justify-center gap-2 text-sm shadow-sm hover:shadow-md active:scale-[0.98] disabled:opacity-60"
          >
            {isReordering ? (
              <>
                <Loader2 size={18} className="animate-spin" /> Adding to cart…
              </>
            ) : (
              <>
                <RotateCcw size={18} /> Buy Again
              </>
            )}
          </motion.button>
        )}

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          className="grid grid-cols-2 gap-3"
        >
          <button
            onClick={() => setShowInvoice(true)}
            className="py-3.5 rounded-2xl bg-white border-2 border-slate-200 text-slate-700 font-bold hover:bg-slate-50 transition-all flex items-center justify-center gap-2 text-sm shadow-sm hover:shadow-md active:scale-[0.98]">
            <Download size={18} /> Invoice
          </button>
          <button
            onClick={() => setShowHelp(true)}
            className="py-3.5 rounded-2xl bg-white border-2 border-slate-200 text-slate-700 font-bold hover:bg-slate-50 transition-all flex items-center justify-center gap-2 text-sm shadow-sm hover:shadow-md active:scale-[0.98]">
            <HelpCircle size={18} /> Help
          </button>
        </motion.div>

        {/* Delivery Timeline - only when the seller split this order into
            multiple deliveries (e.g. some items weren't available together) */}
        {Array.isArray(order.splitDeliveries) && order.splitDeliveries.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.32 }}
            className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100"
          >
            <h3 className="text-base font-bold text-slate-800 mb-1 flex items-center gap-2">
              <Truck size={18} className="text-slate-400" />
              Delivery Timeline
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Some items in this order are being delivered separately.
            </p>
            <div className="space-y-3">
              {order.splitDeliveries.map((split) => {
                const splitStatusStyle = {
                  pending: "bg-amber-50 text-amber-700 ring-amber-200",
                  processing: "bg-blue-50 text-blue-700 ring-blue-200",
                  out_for_delivery: "bg-purple-50 text-purple-700 ring-purple-200",
                  delivered: "bg-emerald-50 text-emerald-700 ring-emerald-200",
                  cancelled: "bg-rose-50 text-rose-700 ring-rose-200",
                }[split.status] || "bg-slate-50 text-slate-600 ring-slate-200";
                const splitItems = (split.itemIndexes || [])
                  .map((idx) => order.items?.[idx]?.name)
                  .filter(Boolean);
                return (
                  <div key={split.splitId} className="rounded-2xl border border-slate-100 p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <p className="text-sm font-bold text-slate-800">{split.label || "Delivery"}</p>
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ring-1 ${splitStatusStyle}`}>
                        {String(split.status || "pending").replace(/_/g, " ")}
                      </span>
                    </div>
                    {splitItems.length > 0 && (
                      <p className="text-xs text-slate-500 mb-1.5">{splitItems.join(", ")}</p>
                    )}
                    {split.deliveryDate ? (
                      <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                        <Clock size={12} className="text-slate-400" />
                        {new Date(split.deliveryDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                        {split.windowLabel ? ` · ${split.windowLabel}` : ""}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold text-slate-500">Arriving with this order now</p>
                    )}
                    {split.deliveredAt && (
                      <p className="text-[11px] text-emerald-600 font-semibold mt-1">
                        Delivered {new Date(split.deliveredAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}

        {/* Delivery Proof - Only if seller/rider captured one */}
        {((order.deliveryProofImages && order.deliveryProofImages.length > 0) ||
          (order.pickupProofImages && order.pickupProofImages.length > 0)) && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35 }}
            className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100"
          >
            <h3 className="text-base font-bold text-slate-800 mb-3">Delivery Proof</h3>
            {order.deliveryProofImages && order.deliveryProofImages.length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Delivered</p>
                <div className="flex gap-2 flex-wrap">
                  {order.deliveryProofImages.map((url, i) => (
                    <a key={i} href={url} target="_blank" rel="noopener noreferrer">
                      <img src={url} alt="Delivery proof" className="h-20 w-20 rounded-xl object-cover border border-slate-200" />
                    </a>
                  ))}
                </div>
              </div>
            )}
            {order.pickupProofImages && order.pickupProofImages.length > 0 && (
              <div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Handed to delivery partner</p>
                <div className="flex gap-2 flex-wrap">
                  {order.pickupProofImages.map((url, i) => (
                    <a key={i} href={url} target="_blank" rel="noopener noreferrer">
                      <img src={url} alt="Pickup proof" className="h-20 w-20 rounded-xl object-cover border border-slate-200" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}

        {/* Return Section - Only if applicable */}
        {(canRequestReturn() || (returnDetails && returnDetails.returnStatus && returnDetails.returnStatus !== "none")) && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
            className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100"
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-800">
                Return & Refund
              </h3>
              {canRequestReturn() && returnCountdown !== 0 && (
                <div className="flex items-center gap-1.5 px-3 py-1 bg-amber-50 text-amber-700 rounded-full text-xs font-bold ring-1 ring-amber-200">
                  <Clock size={12} />
                  Ends in {returnCountdown}
                </div>
              )}
            </div>

            {returnDetails &&
              returnDetails.returnStatus &&
              returnDetails.returnStatus !== "none" ? (
              <div className="space-y-4 text-sm">
                <ReturnProgressTracker returnStatus={returnDetails.returnStatus} />

                {isActiveReturnTracking && (
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {returnCourier.type === "guest" ? "Temporary return courier" : "Return courier"}
                        </p>
                        <p className="mt-1 font-bold text-slate-900">{returnCourier.name || "Delivery Partner"}</p>
                        {returnCourier.email && <p className="mt-0.5 text-xs text-slate-500">{returnCourier.email}</p>}
                      </div>
                      <div className="flex gap-2">
                        {returnCourier.phone && (
                          <a href={`tel:${returnCourier.phone}`} aria-label="Call return courier" className="rounded-xl bg-white p-2.5 text-brand-600 shadow-sm ring-1 ring-slate-200">
                            <Phone size={16} />
                          </a>
                        )}
                        {returnCourier.email && (
                          <a href={`mailto:${returnCourier.email}`} aria-label="Email return courier" className="rounded-xl bg-white p-2.5 text-brand-600 shadow-sm ring-1 ring-slate-200">
                            <Mail size={16} />
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="h-72 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                      <LiveTrackingMap
                        status="out_for_delivery"
                        workflowStatus="DELIVERY_ASSIGNED"
                        eta={returnCourier.type === "guest" && !liveLocation ? "Simulated" : "Live return tracking"}
                        riderName={returnCourier.name || "Return Courier"}
                        riderPhoto={returnCourier.profileImage}
                        riderPhone={returnCourier.phone}
                        riderEmail={returnCourier.email}
                        riderLocation={liveLocation}
                        sellerLocation={sellerLocation}
                        destinationLocation={order.address?.location || null}
                        routePhase={activeReturnStatus === "return_pickup_assigned" ? "delivery" : "pickup"}
                        routePolyline={null}
                        isGuestCourier={returnCourier.type === "guest" || order.returnDeliveryAssigneeType === "guest"}
                        isReturn={true}
                        onFetchRoute={(params) => customerApi.getOrderRoute(resolveOrderLookupId(order), params)}
                      />
                    </div>
                  </div>
                )}

                {/* Return OTP Display for Customer if pickup is assigned */}
                {returnDetails.returnStatus === "return_pickup_assigned" && (
                  <div className="bg-brand-50 rounded-2xl p-4 border border-brand-100">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="h-8 w-8 rounded-full bg-brand-100 flex items-center justify-center">
                        <Truck size={16} className="text-brand-600" />
                      </div>
                      <p className="text-sm font-bold text-brand-900">Return Pickup Assigned</p>
                    </div>
                    <p className="text-xs text-brand-700 mb-3 ml-11">
                      A delivery partner is coming to collect your return. Please share this OTP when they arrive:
                    </p>
                    <div className="ml-11 flex items-center gap-2">
                      {handoffOtp ? (
                        <div className="flex gap-2">
                          {handoffOtp.split('').map((digit, i) => (
                            <div key={i} className="h-10 w-8 bg-white border-2 border-brand-200 rounded-lg flex items-center justify-center text-lg font-black text-brand-700 shadow-sm">
                              {digit}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs font-bold text-slate-400 italic">Waiting for rider to request OTP...</p>
                      )}
                    </div>
                  </div>
                )}

                {returnDetails.returnStatus === "return_rejected" && (
                  <p className="text-sm text-rose-600 font-medium bg-rose-50 p-3 rounded-xl border border-rose-100">
                    Return request rejected:{" "}
                    {returnDetails.returnRejectedReason || "No reason provided"}
                  </p>
                )}
                {returnDetails.returnRefundAmount > 0 &&
                  returnDetails.returnStatus === "refund_completed" && (
                    <div className="bg-brand-50 p-4 rounded-2xl border border-brand-100">
                      <p className="text-xs font-bold text-brand-800 uppercase tracking-wider mb-1">Refund Successful</p>
                      <p className="text-sm text-brand-700 font-medium">
                        ₹{returnDetails.returnRefundAmount} has been credited to your {order.paymentMethod === 'cod' ? 'hand (Cash)' : 'wallet'}.
                      </p>
                    </div>
                  )}
              </div>
            ) : (
              <p className="text-sm text-slate-500 mb-4 bg-slate-50 p-3 rounded-xl border border-slate-100">
                You can request a return within the first {returnWindowMinutes} minutes after delivery.
              </p>
            )}

            {canRequestReturn() && (
              <button
                onClick={() => setShowReturnModal(true)}
                className="w-full py-4 rounded-2xl bg-slate-900 text-white text-sm font-bold shadow-lg shadow-slate-900/10 hover:bg-slate-800 transition-all active:scale-[0.98]">
                Request Return
              </button>
            )}
          </motion.div>
        )}

        <OrderLifecycleActions
          order={order}
          onRefresh={refreshOrder}
          onComplaintSubmitted={(type) => {
            if (type === "complaint") refreshComplaint();
          }}
          returnWindowMinutes={returnWindowMinutes}
        />

        <ComplaintStatusTracker
          data={complaintDetails}
          loading={complaintLoading}
          error={complaintError}
          onRetry={() => refreshComplaint()}
        />

        <RateOrderItems order={order} />
      </div>

      {/* Modals */}
      <InvoiceModal
        isOpen={showInvoice}
        onClose={() => setShowInvoice(false)}
        order={order}
      />
      <HelpModal isOpen={showHelp} onClose={() => setShowHelp(false)} orderId={order?.orderId} />

      <CancelOrderModal
        isOpen={showCancelModal}
        onClose={() => setShowCancelModal(false)}
        onConfirm={handleConfirmCancelOrder}
        isSubmitting={isCancellingOrder}
        isApprovalFlow={cancellationState === CUSTOMER_CANCELLATION_STATE.APPROVAL_REQUIRED}
      />

      {/* Return Request Modal */}
      {showReturnModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => !requestingReturn && setShowReturnModal(false)}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="relative z-10 w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-black text-slate-900">
              Request Return
            </h3>
            <p className="text-xs text-slate-500">
              Select the items you want to return and tell us why.
            </p>
            <div className="max-h-48 overflow-y-auto space-y-3">
              {order.items.map((item, idx) => {
                const checked = !!selectedReturnItems[idx];
                return (
                  <label
                    key={idx}
                    className="flex items-center gap-3 p-3 rounded-2xl border border-slate-100 hover:bg-slate-50 cursor-pointer transition-colors">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItemSelection(idx)}
                      className="h-4 w-4 rounded border-slate-300 text-slate-900"
                    />
                    <div className="flex-1">
                      <p className="text-sm font-bold text-slate-800">
                        {item.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        Qty: {qtyLabel(item)} • ₹{getItemLineTotal(order, item, idx)}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-600">
                  Reason for return
                </label>
                <select
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
                >
                  <option value="" disabled>Select a reason...</option>
                  <option value="Defective product">Defective product</option>
                  <option value="Wrong item delivered">Wrong item delivered</option>
                  <option value="Not as expected">Not as expected</option>
                  <option value="Size issue">Size issue</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-600">
                  Detailed Issue Mention
                </label>
                <textarea
                  rows={2}
                  value={returnReasonDetail}
                  onChange={(e) => setReturnReasonDetail(e.target.value)}
                  className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
                  placeholder="Describe the issue with the product..."
                />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600 uppercase">
                  Photos ({returnImages.length}/5) *
                </p>
                <div className="flex gap-2 overflow-x-auto pb-2">
                  {returnImages.map((img, index) => (
                    <div key={index} className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-200 shrink-0">
                      <img src={img} alt="proof" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeImage(index)}
                        className="absolute top-1 right-1 w-5 h-5 bg-black/60 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/80"
                      >
                        <X size={12} className="text-white" />
                      </button>
                    </div>
                  ))}
                  {returnImages.length < 5 && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploadingImage}
                      className="w-16 h-16 rounded-xl border-2 border-dashed border-slate-300 flex flex-col items-center justify-center bg-slate-50 hover:bg-slate-100 transition-colors shrink-0"
                    >
                      {isUploadingImage ? (
                        <Loader2 className="w-5 h-5 text-slate-400 animate-spin" />
                      ) : (
                        <Camera className="w-5 h-5 text-slate-400" />
                      )}
                    </button>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleImageSelect}
                  className="hidden"
                />
              </div>

              <label className="flex items-start gap-3 p-3 rounded-2xl bg-amber-50 border border-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={returnConditionAssurance}
                  onChange={(e) => setReturnConditionAssurance(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-300 text-amber-600"
                />
                <span className="text-xs font-semibold text-amber-900 leading-tight">
                  I confirm the product is returned with proper accessories and is in good condition.
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => !requestingReturn && setShowReturnModal(false)}
                className="px-4 py-2 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                disabled={requestingReturn}>
                Cancel
              </button>
              <button
                onClick={handleReturnSubmit}
                className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-70 transition-all"
                disabled={requestingReturn}>
                {requestingReturn ? "Submitting..." : "Submit Request"}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Order Delivery Chat Modal */}
      <OrderDeliveryChatModal
        isOpen={showChatModal}
        onClose={() => setShowChatModal(false)}
        orderId={order?.orderId || orderId}
        shortOrderId={order?.shortOrderId}
        currentUserRole="customer"
        currentUserId={order?.customer?._id || order?.customer}
        orderStatus={status}
        partnerInfo={{
          name: order?.deliveryAssignee?.name || order?.deliveryBoy?.name || "Delivery Partner",
          phone: order?.deliveryAssignee?.phone || order?.deliveryBoy?.phone || "",
          email: order?.deliveryAssignee?.email || order?.deliveryBoy?.email || "",
          avatar: order?.deliveryAssignee?.profileImage || order?.deliveryBoy?.profileImage || order?.deliveryBoy?.avatar || "",
        }}
      />
    </AccountLayout>
  );
};

export default OrderDetailPage;
