import React, { useEffect, useState, useRef, useMemo, useCallback, memo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { GoogleMap, useJsApiLoader, Marker, Polyline } from "@react-google-maps/api";
import {
  MapPin,
  Navigation,
  Phone,
  MessageSquare,
  Shield,
  Clock,
  Search,
  Loader2,
  Play,
  Pause,
} from "lucide-react";
import customerPin from "@/assets/customer-pin.png";
import deliveryIcon from "@/assets/deliveryIcon.png";
import storePin from "@/assets/store-pin.png";
import { getGoogleMapsJsApiLoaderOptions } from "@/core/services/googleMapsLoader";
import {
  hasValidLatLng,
  distanceMeters,
  computeStartPointNear,
  fetchDrivableLegRoute,
  buildSimulatedGuestRoute,
  getSimulatedGuestRiderState,
  createSimulationPlaybackState,
  startSimulationPlayback,
  pauseSimulationPlayback,
  syncSimulationPlayback,
  getSimulationElapsedMs,
  resetSimulationPlaybackForRoute,
  buildRotatedBikeIconUrl,
} from "./guestRiderSimulation";

const containerStyle = {
  width: "100%",
  height: "100%",
  minHeight: "350px",
};
const RECENTER_INTERVAL_MS = 15000;
const RIDER_FOCUS_RADIUS_M = 500;

/** Order placed, waiting for the SELLER to accept — no rider search has started yet. */
const AWAITING_SELLER_STATUSES = ["pending", "created"];

/** Delivery / rider search — genuinely searching for a rider, after seller acceptance. */
const SEARCHING_STATUSES = [
  "confirmed",
  "delivery_search",
  "seller_accepted",
];

const SIM_TICK_MS = 250;

const LiveTrackingMap = memo(({
  status = "out for delivery",
  workflowStatus,
  eta = "8 mins",
  riderName,
  riderPhoto,
  riderPhone,
  riderEmail,
  riderLocation,
  sellerLocation,
  destinationLocation,
  routePhase = "pickup",
  routePolyline,
  isGuestCourier = false,
  isReturn = false,
  onFetchRoute,
  onOpenInMaps,
  onOpenChat,
}) => {
  const mapRef = useRef(null);
  const fetchRouteRef = useRef(onFetchRoute);
  fetchRouteRef.current = onFetchRoute;
  const [mapInstance, setMapInstance] = useState(null);
  const normalizedStatus = status?.toLowerCase() || "";
  const isAwaitingSeller = AWAITING_SELLER_STATUSES.includes(normalizedStatus);
  // DELIVERY_ASSIGNED (or an assigned guest courier) means a rider has been found — no longer searching.
  const ws = String(workflowStatus || "").toUpperCase();
  const isSearching =
    !isGuestCourier &&
    ws !== "DELIVERY_ASSIGNED" &&
    (SEARCHING_STATUSES.includes(normalizedStatus) || isAwaitingSeller);
  const isTerminal =
    normalizedStatus === "cancelled" ||
    normalizedStatus === "canceled" ||
    normalizedStatus === "delivered" ||
    normalizedStatus === "disputed" ||
    normalizedStatus === "seller_pending" ||
    ws === "DELIVERED" ||
    ws === "DISPUTED" ||
    ws === "CANCELLED";
  const [dots, setDots] = useState("");
  const [simPlayback, setSimPlayback] = useState(createSimulationPlaybackState);
  const [simElapsedMs, setSimElapsedMs] = useState(0);
  const [simRoutes, setSimRoutes] = useState({
    key: "",
    status: "idle",
    leg1Route: null,
    leg2Route: null,
  });
  const [simBikeImgReady, setSimBikeImgReady] = useState(false);
  const simBikeImgRef = useRef(null);
  const simBikeIconCacheRef = useRef(new Map());
  const simRouteKeyRef = useRef("");

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "";

  const { isLoaded, loadError } = useJsApiLoader(
    getGoogleMapsJsApiLoaderOptions(apiKey),
  );

  const onMapLoad = useCallback((map) => {
    mapRef.current = map;
    setMapInstance(map);
  }, []);

  const focusOnRider500m = useCallback((map, rider) => {
    if (!map || !window.google || !hasValidLatLng(rider)) return;
    const center = new window.google.maps.LatLng(rider.lat, rider.lng);
    const bounds = new window.google.maps.LatLngBounds();
    const offsets = [0, 90, 180, 270];
    offsets.forEach((heading) => {
      const point = window.google.maps.geometry.spherical.computeOffset(
        center,
        RIDER_FOCUS_RADIUS_M,
        heading,
      );
      bounds.extend(point);
    });
    map.fitBounds(bounds, 24);
  }, []);

  const activeTargetLocation = routePhase === "delivery" ? destinationLocation : sellerLocation;
  const hasLiveRiderLocation = hasValidLatLng(riderLocation);
  const hasSellerLoc = hasValidLatLng(sellerLocation);
  const hasCustomerLoc = hasValidLatLng(destinationLocation);
  const isSimulatedGuestMode =
    Boolean(isGuestCourier) &&
    !hasLiveRiderLocation &&
    !isSearching &&
    !isTerminal;

  const simFetchKey = isSimulatedGuestMode
    ? `${sellerLocation?.lat ?? ""},${sellerLocation?.lng ?? ""}|${destinationLocation?.lat ?? ""},${destinationLocation?.lng ?? ""}|${isReturn}`
    : "";

  const needLeg1 = !isReturn
    ? hasSellerLoc && routePhase !== "delivery"
    : hasCustomerLoc && routePhase !== "pickup";
  const needLeg2 = !isReturn ? hasCustomerLoc : hasSellerLoc;

  // Fetch actual drivable map routes for required simulated legs via backend / DirectionsService.
  useEffect(() => {
    if (!isSimulatedGuestMode) {
      setSimRoutes({ key: "", status: "idle", leg1Route: null, leg2Route: null });
      return undefined;
    }

    if (!hasSellerLoc && !hasCustomerLoc) {
      setSimRoutes({ key: simFetchKey, status: "unavailable", leg1Route: null, leg2Route: null });
      return undefined;
    }

    if (!isLoaded && typeof fetchRouteRef.current !== "function") {
      return undefined;
    }

    const sameKey = simRoutes.key === simFetchKey;
    const hasLeg1 = !needLeg1 || Boolean(simRoutes.leg1Route);
    const hasLeg2 = !needLeg2 || Boolean(simRoutes.leg2Route);
    if (sameKey && (simRoutes.status === "unavailable" || (simRoutes.status === "ready" && hasLeg1 && hasLeg2))) {
      return undefined;
    }

    let cancelled = false;
    setSimRoutes((prev) => ({
      key: simFetchKey,
      status: "loading",
      leg1Route: prev.key === simFetchKey ? prev.leg1Route : null,
      leg2Route: prev.key === simFetchKey ? prev.leg2Route : null,
    }));

    const existingLeg1 = sameKey ? simRoutes.leg1Route : null;
    const existingLeg2 = sameKey ? simRoutes.leg2Route : null;

    const leg1Promise = needLeg1 && !existingLeg1
      ? fetchDrivableLegRoute({
          origin: !isReturn
            ? computeStartPointNear(sellerLocation, destinationLocation)
            : computeStartPointNear(destinationLocation, sellerLocation),
          destination: !isReturn ? sellerLocation : destinationLocation,
          phase: "pickup",
          fetchBackendRoute: fetchRouteRef.current,
          routesApiKey: apiKey,
        })
      : Promise.resolve(existingLeg1);

    const leg2Promise = needLeg2 && !existingLeg2
      ? fetchDrivableLegRoute({
          origin: !isReturn
            ? (hasSellerLoc && (!hasCustomerLoc || distanceMeters(sellerLocation, destinationLocation) >= 50)
                ? sellerLocation
                : computeStartPointNear(destinationLocation, null))
            : (hasCustomerLoc && (!hasSellerLoc || distanceMeters(destinationLocation, sellerLocation) >= 50)
                ? destinationLocation
                : computeStartPointNear(sellerLocation, null)),
          destination: !isReturn ? destinationLocation : sellerLocation,
          phase: "delivery",
          fetchBackendRoute: fetchRouteRef.current,
          routesApiKey: apiKey,
        })
      : Promise.resolve(existingLeg2);

    Promise.all([leg1Promise, leg2Promise]).then(([leg1Route, leg2Route]) => {
      if (cancelled) return;
      const missingRequired = (needLeg1 && !leg1Route) || (needLeg2 && !leg2Route);
      setSimRoutes({
        key: simFetchKey,
        status: missingRequired ? "unavailable" : "ready",
        leg1Route,
        leg2Route,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [
    isSimulatedGuestMode,
    simFetchKey,
    isLoaded,
    hasSellerLoc,
    hasCustomerLoc,
    needLeg1,
    needLeg2,
    isReturn,
    sellerLocation?.lat,
    sellerLocation?.lng,
    destinationLocation?.lat,
    destinationLocation?.lng,
  ]);

  const simulatedRoute = useMemo(() => {
    if (!isSimulatedGuestMode || simRoutes.key !== simFetchKey || simRoutes.status !== "ready") {
      return null;
    }
    return buildSimulatedGuestRoute({
      leg1Route: simRoutes.leg1Route,
      leg2Route: simRoutes.leg2Route,
      routePhase,
      isReturn,
      hasSeller: hasSellerLoc,
      hasCustomer: hasCustomerLoc,
    });
  }, [
    isSimulatedGuestMode,
    simRoutes,
    simFetchKey,
    routePhase,
    isReturn,
    hasSellerLoc,
    hasCustomerLoc,
  ]);

  const shouldSimulateGuest = isSimulatedGuestMode && Boolean(simulatedRoute);
  const isSimulatedRouteLoading =
    isSimulatedGuestMode && (simRoutes.status === "loading" || simRoutes.status === "idle");
  const isSimulatedRouteUnavailable =
    isSimulatedGuestMode &&
    simRoutes.status !== "loading" &&
    simRoutes.status !== "idle" &&
    !simulatedRoute;

  const simRouteKey = shouldSimulateGuest
    ? `${simFetchKey}|${routePhase}`
    : "";

  // Load top-down bike image once so simulated marker can rotate to match road heading.
  useEffect(() => {
    if (!isSimulatedGuestMode || simBikeImgRef.current || typeof Image === "undefined") {
      return undefined;
    }
    const img = new Image();
    img.onload = () => {
      simBikeImgRef.current = img;
      setSimBikeImgReady(true);
    };
    img.src = deliveryIcon;
    return undefined;
  }, [isSimulatedGuestMode]);

  useEffect(() => {
    if (!shouldSimulateGuest) {
      simRouteKeyRef.current = "";
      setSimPlayback(createSimulationPlaybackState());
      setSimElapsedMs(0);
      return undefined;
    }

    if (simRouteKeyRef.current !== simRouteKey) {
      simRouteKeyRef.current = simRouteKey;
      setSimPlayback((prev) => resetSimulationPlaybackForRoute(prev, Date.now()));
      setSimElapsedMs(0);
    }
    return undefined;
  }, [shouldSimulateGuest, simRouteKey]);

  useEffect(() => {
    const totalMs = simulatedRoute?.totalDurationMs ?? null;
    if (!shouldSimulateGuest || !simPlayback.isRunning) {
      setSimElapsedMs(getSimulationElapsedMs(simPlayback, Date.now(), totalMs));
      return undefined;
    }

    const tick = () => {
      const now = Date.now();
      const next = syncSimulationPlayback(simPlayback, totalMs, now);
      setSimElapsedMs(getSimulationElapsedMs(next, now, totalMs));
      if (next !== simPlayback) {
        setSimPlayback(next);
      }
    };

    tick();
    const intervalId = setInterval(tick, SIM_TICK_MS);

    return () => clearInterval(intervalId);
  }, [shouldSimulateGuest, simPlayback, simulatedRoute?.totalDurationMs]);

  const handleStartSimulation = useCallback(() => {
    const totalMs = simulatedRoute?.totalDurationMs ?? null;
    setSimPlayback((prev) => startSimulationPlayback(prev, Date.now(), totalMs));
  }, [simulatedRoute?.totalDurationMs]);

  const handlePauseSimulation = useCallback(() => {
    const now = Date.now();
    const totalMs = simulatedRoute?.totalDurationMs ?? null;
    setSimPlayback((prev) => {
      const paused = pauseSimulationPlayback(prev, now, totalMs);
      setSimElapsedMs(paused.elapsedMs);
      return paused;
    });
  }, [simulatedRoute?.totalDurationMs]);

  const simState = useMemo(
    () => (shouldSimulateGuest ? getSimulatedGuestRiderState(simulatedRoute, simElapsedMs) : null),
    [shouldSimulateGuest, simulatedRoute, simElapsedMs],
  );

  const effectiveRiderLocation = shouldSimulateGuest ? simState?.position : riderLocation;
  const shouldShowStoreMarker =
    hasSellerLoc && (isSimulatedGuestMode || routePhase === "pickup");
  const shouldShowCustomerMarker =
    hasCustomerLoc && (isSimulatedGuestMode || routePhase === "delivery");

  // Decode polyline from Firebase
  const decodedPath = useMemo(() => {
    if (!routePolyline?.polyline || !isLoaded || !window.google?.maps?.geometry?.encoding) {
      if (routePolyline && !routePolyline.polyline) {
        console.log("[LiveTrackingMap] Route data exists but no polyline:", routePolyline);
      }
      return null;
    }
    try {
      const decoded = window.google.maps.geometry.encoding.decodePath(routePolyline.polyline);
      console.log(`[LiveTrackingMap] ✓ Decoded polyline with ${decoded.length} points`);
      return decoded;
    } catch (err) {
      console.error("[LiveTrackingMap] Error decoding polyline:", err);
      return null;
    }
  }, [routePolyline, isLoaded]);

  const riderMarkerIcon = useMemo(() => {
    if (!isLoaded || !window.google?.maps) return undefined;

    return {
      url: deliveryIcon,
      scaledSize: new window.google.maps.Size(44, 64),
      anchor: new window.google.maps.Point(22, 64),
    };
  }, [isLoaded]);

  const simHeadingBucket = shouldSimulateGuest
    ? ((Math.round((Number(simState?.heading) || 0) / 5) * 5) % 360 + 360) % 360
    : 0;

  const effectiveRiderIcon = useMemo(() => {
    if (!shouldSimulateGuest || !simBikeImgReady || !isLoaded || !window.google?.maps) {
      return riderMarkerIcon;
    }
    const rotatedUrl = buildRotatedBikeIconUrl(
      simBikeImgRef.current,
      simHeadingBucket,
      simBikeIconCacheRef.current,
    );
    if (!rotatedUrl) return riderMarkerIcon;
    return {
      url: rotatedUrl,
      scaledSize: new window.google.maps.Size(48, 48),
      anchor: new window.google.maps.Point(24, 24),
    };
  }, [shouldSimulateGuest, simBikeImgReady, isLoaded, simHeadingBucket, riderMarkerIcon]);

  const customerMarkerIcon = useMemo(() => {
    if (!isLoaded || !window.google?.maps) return undefined;

    return {
      url: customerPin,
      scaledSize: new window.google.maps.Size(40, 40),
      anchor: new window.google.maps.Point(20, 40),
    };
  }, [isLoaded]);

  const storeMarkerIcon = useMemo(() => {
    if (!isLoaded || !window.google?.maps) return undefined;

    return {
      url: storePin,
      scaledSize: new window.google.maps.Size(40, 40),
      anchor: new window.google.maps.Point(20, 40),
    };
  }, [isLoaded]);

  // Calculate map center and bounds
  const mapCenter = useMemo(() => {
    if (hasValidLatLng(effectiveRiderLocation)) return effectiveRiderLocation;
    if (hasValidLatLng(activeTargetLocation)) return activeTargetLocation;
    return { lat: 20.5937, lng: 78.9629 };
  }, [activeTargetLocation, effectiveRiderLocation]);

  // Fit bounds when locations, route, or simulated journey endpoints change
  useEffect(() => {
    const map = mapInstance || mapRef.current;
    if (!map || !window.google) return;

    if (shouldSimulateGuest && simulatedRoute?.boundsPoints?.length) {
      try {
        const bounds = new window.google.maps.LatLngBounds();
        simulatedRoute.boundsPoints.forEach((pt) => bounds.extend(pt));
        map.fitBounds(bounds, 64);
      } catch (err) {
        console.error("Error fitting simulated bounds:", err);
      }
      return;
    }

    if (isSimulatedGuestMode) {
      try {
        const bounds = new window.google.maps.LatLngBounds();
        let hasPts = false;
        if (hasSellerLoc) { bounds.extend(sellerLocation); hasPts = true; }
        if (hasCustomerLoc) { bounds.extend(destinationLocation); hasPts = true; }
        if (hasPts) map.fitBounds(bounds, 64);
      } catch (err) {
        console.error("Error fitting guest endpoints:", err);
      }
      return;
    }

    if (hasValidLatLng(riderLocation)) {
      focusOnRider500m(map, riderLocation);
      return;
    }
    
    try {
      const bounds = new window.google.maps.LatLngBounds();
      let hasPoints = false;
      
      // Add route points if available
      if (decodedPath && decodedPath.length > 0) {
        decodedPath.forEach((point) => bounds.extend(point));
        hasPoints = true;
      } else {
        // Fallback to rider and current phase destination
        if (riderLocation) {
          bounds.extend(riderLocation);
          hasPoints = true;
        }
        if (hasValidLatLng(activeTargetLocation)) {
          bounds.extend(activeTargetLocation);
          hasPoints = true;
        }
      }
      
      if (hasPoints) {
        map.fitBounds(bounds, 60);
      }
    } catch (err) {
      console.error("Error fitting bounds:", err);
    }
  }, [mapInstance, activeTargetLocation, riderLocation, decodedPath, focusOnRider500m, shouldSimulateGuest, isSimulatedGuestMode, hasSellerLoc, hasCustomerLoc, sellerLocation, destinationLocation, simRouteKey, simulatedRoute]);

  // Keep rider centered during live tracking with a smooth map pan.
  useEffect(() => {
    if (isSimulatedGuestMode || !isLoaded || !mapRef.current || !hasValidLatLng(riderLocation)) return undefined;

    const intervalId = setInterval(() => {
      const map = mapRef.current;
      if (!map || !hasValidLatLng(riderLocation)) return;
      map.panTo(riderLocation);
      focusOnRider500m(map, riderLocation);
    }, RECENTER_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [shouldSimulateGuest, isLoaded, riderLocation?.lat, riderLocation?.lng, focusOnRider500m]);

  useEffect(() => {
    if (!isSearching) return;
    const interval = setInterval(() => {
      setDots((prev) => (prev.length >= 3 ? "" : prev + "."));
    }, 500);
    return () => clearInterval(interval);
  }, [isSearching]);

  const norm = status?.toLowerCase?.() || "";
  if (norm === "cancelled" || norm === "canceled") {
    return (
      <div className="relative w-full min-h-[220px] bg-gradient-to-br from-slate-100 to-slate-50 overflow-hidden rounded-b-[2rem] flex flex-col items-center justify-center gap-3 px-6 py-10 border-b border-slate-200">
        <div className="h-14 w-14 rounded-full bg-slate-200 flex items-center justify-center text-slate-600">
          <Clock size={28} />
        </div>
        <h3 className="text-lg font-black text-slate-800 text-center">
          Order cancelled
        </h3>
        <p className="text-sm text-slate-500 text-center max-w-sm font-medium">
          This order is closed. If payment was reserved, any applicable refund
          follows your store policy.
        </p>
      </div>
    );
  }

  if (norm === "seller_pending") {
    return (
      <div className="relative w-full min-h-[260px] bg-gradient-to-br from-[#f0faf4] to-[#e8f5e9] overflow-hidden rounded-b-[2rem] flex flex-col items-center justify-center gap-3 px-6 py-10 border-b border-brand-100">
        <motion.div
          animate={{ scale: [1, 1.05, 1] }}
          transition={{ duration: 2, repeat: Infinity }}
          className="h-16 w-16 bg-primary rounded-full flex items-center justify-center shadow-lg shadow-brand-200">
          <Clock size={30} className="text-white" />
        </motion.div>
        <h3 className="text-lg font-black text-gray-800 text-center">
          Waiting for seller to accept
        </h3>
        <p className="text-sm text-gray-500 text-center max-w-sm font-medium">
          The store has up to 60 seconds to confirm. If they don&apos;t, your
          order will be cancelled automatically.
        </p>
      </div>
    );
  }

  // ─── SEARCHING STATE ───────────────────────────────────────────────────
  if (isSearching) {
    return (
      <div className="relative w-full h-[320px] bg-gradient-to-br from-[#f0faf4] to-[#e8f5e9] overflow-hidden rounded-b-[2rem] flex flex-col items-center justify-center gap-4">
        {/* Animated radar rings */}
        {[1, 2, 3].map((i) => (
          <motion.div
            key={i}
            className="absolute rounded-full border-2 border-primary/20"
            initial={{ width: 60, height: 60, opacity: 0.8 }}
            animate={{ width: 60 + i * 70, height: 60 + i * 70, opacity: 0 }}
            transition={{
              duration: 2,
              repeat: Infinity,
              delay: i * 0.5,
              ease: "easeOut",
            }}
          />
        ))}

        {/* Center dot */}
        <motion.div
          animate={{ scale: [1, 1.1, 1] }}
          transition={{ duration: 1.5, repeat: Infinity }}
          className="relative z-10 h-16 w-16 bg-primary rounded-full flex items-center justify-center shadow-xl shadow-brand-200">
          <Search size={28} className="text-white" />
        </motion.div>

        {/* Text */}
        <div className="relative z-10 text-center px-6">
          <h3 className="text-lg font-black text-gray-800">
            {isAwaitingSeller
              ? `Waiting for seller to accept${dots}`
              : `Searching for delivery partner${dots}`}
          </h3>
          <p className="text-sm text-gray-500 mt-1 font-medium">
            {isAwaitingSeller
              ? "The seller is reviewing your order and will accept it shortly."
              : "Hang tight! We're finding the best rider near you."}
          </p>
        </div>

        {/* Status pill */}
        <motion.div
          animate={{ y: [0, -4, 0] }}
          transition={{ duration: 2, repeat: Infinity }}
          className="relative z-10 bg-white px-4 py-2 rounded-full shadow-md border border-brand-100 flex items-center gap-2">
          <div className="h-2 w-2 bg-brand-500 rounded-full animate-pulse" />
          <span className="text-xs font-bold text-gray-600 uppercase tracking-wider">
            {isAwaitingSeller
              ? "Order Placed · Awaiting Seller"
              : status === "confirmed"
                ? "Order Confirmed · Assigning Rider"
                : "Order Placed · Finding Rider"}
          </span>
        </motion.div>
      </div>
    );
  }

  // ─── LIVE TRACKING STATE ───────────────────────────────────────────────
  
  // If Google Maps is not loaded or no API key
  if (!apiKey) {
    return (
      <div className="relative w-full h-[350px] bg-slate-100 rounded-b-[2rem] flex items-center justify-center text-center px-4">
        <p className="text-xs text-slate-500">
          Set <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> to show live tracking.
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="relative w-full h-[350px] bg-rose-50 rounded-b-[2rem] flex items-center justify-center text-xs text-rose-700 px-4">
        Map failed to load. Check the API key and billing.
      </div>
    );
  }

  if (!isLoaded) {
    return (
      <div className="relative w-full h-[350px] bg-slate-50 rounded-b-[2rem] flex items-center justify-center">
        <Loader2 className="animate-spin text-brand-600" size={28} />
      </div>
    );
  }

  return (
    <div className="relative w-full h-[350px] bg-[#E5E3DF] overflow-hidden rounded-b-[2rem] shadow-md border-b border-gray-200">
      {/* Google Map */}
      <GoogleMap
        mapContainerStyle={containerStyle}
        center={mapCenter}
        zoom={14}
        onLoad={onMapLoad}
        options={{
          disableDefaultUI: true,
          zoomControl: false,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        }}
      >
        {/* Rider Location Marker */}
        {effectiveRiderLocation && (
          <Marker
            position={effectiveRiderLocation}
            title={shouldSimulateGuest ? "Simulated Guest Rider (Not Live)" : "Delivery Partner"}
            icon={effectiveRiderIcon}
          />
        )}

        {/* Store Marker */}
        {shouldShowStoreMarker && (
          <Marker
            position={sellerLocation}
            title="Store Location"
            icon={storeMarkerIcon}
          />
        )}

        {/* Destination Marker */}
        {shouldShowCustomerMarker && (
          <Marker
            position={destinationLocation}
            title="Your Location"
            icon={customerMarkerIcon}
          />
        )}

        {/* Line connecting rider to destination - use simulated road geometry, cached polyline, or live geodesic */}
        {shouldSimulateGuest && simState?.fullPath?.length >= 2 && (
          <Polyline
            path={simState.fullPath}
            options={{
              strokeColor: "#f59e0b",
              strokeOpacity: 0.3,
              strokeWeight: 4,
              geodesic: false,
            }}
          />
        )}
        {shouldSimulateGuest && simState?.remainingPath?.length >= 2 ? (
          <Polyline
            path={simState.remainingPath}
            options={{
              strokeColor: "#d97706",
              strokeOpacity: 0.85,
              strokeWeight: 4,
              geodesic: false,
            }}
          />
        ) : !isSimulatedGuestMode && decodedPath && decodedPath.length > 0 ? (
          <Polyline
            path={decodedPath}
            options={{
              strokeColor: "var(--primary)",
              strokeOpacity: 0.8,
              strokeWeight: 4,
              geodesic: false,
            }}
          />
        ) : !isSimulatedGuestMode && riderLocation && hasValidLatLng(activeTargetLocation) ? (
          <Polyline
            path={[riderLocation, activeTargetLocation]}
            options={{
              strokeColor: "var(--primary)",
              strokeOpacity: 0.6,
              strokeWeight: 3,
              geodesic: true,
            }}
          />
        ) : null}
      </GoogleMap>

      {/* 3. Floating Overlay Cards */}
      <div className="absolute top-4 left-4 right-4 z-40 flex flex-col gap-2 pointer-events-none">
        <div className="flex justify-between items-start gap-2">
          <motion.div
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="pointer-events-auto bg-white/90 backdrop-blur-md rounded-2xl p-3 shadow-lg border border-white/50 flex items-center gap-3">
            <div className="h-10 w-10 bg-brand-50 rounded-xl flex items-center justify-center text-primary">
              <Clock size={20} strokeWidth={2.5} />
            </div>
            <div>
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                {isSimulatedGuestMode ? "Simulated ETA" : "Arriving in"}
              </p>
              <h2 className="text-xl font-black text-gray-900 leading-none">
                {eta}
              </h2>
            </div>
          </motion.div>
          <button
            type="button"
            className="pointer-events-auto bg-white/90 backdrop-blur-md rounded-full px-3 py-2 shadow-lg border border-white/50 cursor-pointer hover:bg-white transition-colors flex items-center gap-1.5 text-[10px] font-bold text-slate-700"
            onClick={() => {
              if (typeof onOpenInMaps === "function") {
                onOpenInMaps({ riderLocation: effectiveRiderLocation, destinationLocation });
              }
            }}
          >
            <MapPin size={14} className="text-primary" />
            Open in Maps
          </button>
        </div>

        {isSimulatedGuestMode && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-amber-50/95 px-3 py-1.5 text-[11px] font-bold text-amber-900 shadow-md border border-amber-300 backdrop-blur-md">
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  isSimulatedRouteUnavailable
                    ? "bg-rose-500"
                    : simPlayback.hasArrived || simState?.hasArrived
                      ? "bg-emerald-500"
                      : shouldSimulateGuest && !simPlayback.isRunning
                        ? "bg-amber-500"
                        : "bg-amber-500 animate-pulse"
                }`}
              />
              <span>
                Simulated tracking (not live GPS)
                {shouldSimulateGuest && simState?.label
                  ? simPlayback.hasArrived || simState.hasArrived
                    ? ` • ${simState.label} (stopped)`
                    : simPlayback.isRunning
                      ? ` • ${simState.label}`
                      : ` • Paused (${simState.label})`
                  : isSimulatedRouteLoading
                    ? " • Loading drivable route..."
                    : " • Road route unavailable"}
              </span>
            </div>

            {shouldSimulateGuest && (
              <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-white/95 p-1 shadow-md border border-slate-200 backdrop-blur-md">
                <button
                  type="button"
                  onClick={handleStartSimulation}
                  disabled={simPlayback.isRunning || simPlayback.hasArrived || Boolean(simState?.hasArrived)}
                  aria-label="Start simulation"
                  className="inline-flex items-center gap-1 rounded-full bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-amber-700 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Play size={11} className="fill-current" />
                  Start
                </button>
                <button
                  type="button"
                  onClick={handlePauseSimulation}
                  disabled={!simPlayback.isRunning || simPlayback.hasArrived || Boolean(simState?.hasArrived)}
                  aria-label="Pause simulation"
                  className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-slate-900 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Pause size={11} className="fill-current" />
                  Pause
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. Rider Info Card (Compact Bottom) */}
      {riderName && (
        <div className="absolute bottom-2 left-2 right-2 z-40">
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="bg-white/95 backdrop-blur-md rounded-2xl p-3 shadow-lg border border-white/50">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="h-10 w-10 rounded-full bg-gray-100 overflow-hidden border-2 border-white shadow-sm flex items-center justify-center">
                  {riderPhoto ? (
                    <img
                      src={riderPhoto}
                      alt={riderName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Shield size={16} className="text-gray-300" />
                  )}
                </div>
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-gray-900 text-xs truncate">{riderName}</h3>
                <p className="text-[10px] text-gray-500 truncate">
                  {shouldSimulateGuest
                    ? "Guest partner • Simulated movement, not live tracking"
                    : isSimulatedRouteUnavailable
                      ? "Guest partner • Simulated route unavailable (not live tracking)"
                      : isSimulatedGuestMode
                        ? "Guest partner • Loading simulated route (not live tracking)"
                        : "Your delivery partner"}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {riderPhone && (
                  <>
                    <button
                      onClick={() => { window.location.href = `tel:${riderPhone}`; }}
                      className="h-8 w-8 rounded-full bg-brand-50 flex items-center justify-center text-primary hover:bg-brand-100 transition-colors"
                    >
                      <Phone size={14} />
                    </button>
                    <button
                      onClick={() => {
                        if (typeof onOpenChat === "function") {
                          onOpenChat();
                        } else {
                          window.location.href = `sms:${riderPhone}`;
                        }
                      }}
                      className="h-8 w-8 rounded-full bg-brand-50 flex items-center justify-center text-brand-600 hover:bg-brand-100 transition-colors"
                      title="Chat with Rider"
                    >
                      <MessageSquare size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* Location status / unavailable simulated route indicator */}
      {isSimulatedRouteUnavailable ? (
        <div className="absolute top-28 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-sm bg-rose-50/95 text-rose-900 text-xs px-3.5 py-2.5 rounded-xl border border-rose-200 shadow-md backdrop-blur-md text-center">
          <p className="font-bold">Simulated road route unavailable</p>
          <p className="text-[11px] text-rose-700 mt-0.5">
            Drivable route could not be loaded for this order. Live GPS is not active.
          </p>
        </div>
      ) : !effectiveRiderLocation && !isSimulatedRouteLoading && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-30 bg-amber-50/95 text-amber-900 text-xs px-3 py-2 rounded-lg border border-amber-200 shadow-sm">
          Waiting for rider location...
        </div>
      )}

      {/* Route cache indicator */}
      {routePolyline && (
        <div className="absolute bottom-2 right-2 bg-white/95 backdrop-blur px-2 py-1 rounded-md text-[10px] text-slate-600 font-bold border border-slate-200 shadow-sm">
          Route cached • Reduced API cost
        </div>
      )}
    </div>
  );
}, (prevProps, nextProps) => {
  // Custom comparison function for memo
  // Only re-render if these props actually change
  return (
    prevProps.status === nextProps.status &&
    prevProps.workflowStatus === nextProps.workflowStatus &&
    prevProps.eta === nextProps.eta &&
    prevProps.riderName === nextProps.riderName &&
    prevProps.riderPhoto === nextProps.riderPhoto &&
    prevProps.riderPhone === nextProps.riderPhone &&
    prevProps.riderEmail === nextProps.riderEmail &&
    prevProps.riderLocation?.lat === nextProps.riderLocation?.lat &&
    prevProps.riderLocation?.lng === nextProps.riderLocation?.lng &&
    prevProps.sellerLocation?.lat === nextProps.sellerLocation?.lat &&
    prevProps.sellerLocation?.lng === nextProps.sellerLocation?.lng &&
    prevProps.destinationLocation?.lat === nextProps.destinationLocation?.lat &&
    prevProps.destinationLocation?.lng === nextProps.destinationLocation?.lng &&
    prevProps.routePhase === nextProps.routePhase &&
    prevProps.isGuestCourier === nextProps.isGuestCourier &&
    prevProps.isReturn === nextProps.isReturn &&
    prevProps.routePolyline?.phase === nextProps.routePolyline?.phase &&
    prevProps.routePolyline?.polyline === nextProps.routePolyline?.polyline &&
    prevProps.routePolyline?.cachedAt === nextProps.routePolyline?.cachedAt &&
    prevProps.onOpenChat === nextProps.onOpenChat
  );
});

LiveTrackingMap.displayName = 'LiveTrackingMap';

export default LiveTrackingMap;

