import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DirectionsRenderer,
  DirectionsService,
  GoogleMap,
  Marker,
  Polyline,
  useJsApiLoader,
} from '@react-google-maps/api';
import { Loader2, LocateFixed, MapPin, Navigation, Play, Square } from 'lucide-react';
import customerPin from '@/assets/customer-pin.png';
import deliveryIcon from '@/assets/deliveryIcon.png';
import storePin from '@/assets/store-pin.png';
import { getGoogleMapsJsApiLoaderOptions } from '@/core/services/googleMapsLoader';
import {
  computeStartPointNear,
  fetchDrivableLegRoute,
  buildSimulatedGuestRoute,
  getSimulatedGuestRiderState,
  createSimulationPlaybackState,
  startSimulationPlayback,
  syncSimulationPlayback,
  getSimulationElapsedMs,
  buildRotatedBikeIconUrl,
} from '@/modules/customer/components/order/guestRiderSimulation';

const mapContainerStyle = { width: '100%', height: '100%' };
const ROUTE_REFRESH_DISTANCE_METERS = 150;
const SIM_TICK_MS = 250;

function validLocation(location) {
  return location && Number.isFinite(Number(location.lat)) && Number.isFinite(Number(location.lng));
}

function toLatLng(location) {
  return validLocation(location)
    ? { lat: Number(location.lat), lng: Number(location.lng) }
    : null;
}

function distanceMeters(a, b) {
  if (!validLocation(a) || !validLocation(b)) return Infinity;
  const radians = (value) => (value * Math.PI) / 180;
  const lat1 = radians(Number(a.lat));
  const lat2 = radians(Number(b.lat));
  const deltaLat = lat2 - lat1;
  const deltaLng = radians(Number(b.lng) - Number(a.lng));
  const h = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export default function GuestNavigationMap({
  courierLocation,
  destination,
  alternateLocation = null,
  destinationLabel,
  destinationKind = 'customer',
  routePhase = 'pickup',
  onFetchRoute,
  onRequestLocation,
  onNavigate,
}) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const { isLoaded, loadError } = useJsApiLoader(getGoogleMapsJsApiLoaderOptions(apiKey));
  const [map, setMap] = useState(null);
  const [routeOrigin, setRouteOrigin] = useState(null);
  const [directions, setDirections] = useState(null);
  const [routeFailed, setRouteFailed] = useState(false);

  // Simulation state (strictly client-side; never modifies real GPS or real order status)
  const [simEnabled, setSimEnabled] = useState(false);
  const [simRouteStatus, setSimRouteStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'unavailable'
  const [simRoute, setSimRoute] = useState(null);
  const [simPlayback, setSimPlayback] = useState(createSimulationPlaybackState);
  const [simElapsedMs, setSimElapsedMs] = useState(0);
  const [simBikeImgReady, setSimBikeImgReady] = useState(false);
  const simBikeImgRef = useRef(null);
  const simBikeIconCacheRef = useRef(new Map());
  const fetchRouteRef = useRef(onFetchRoute);
  fetchRouteRef.current = onFetchRoute;

  const hasCourier = validLocation(courierLocation);
  const destPoint = toLatLng(destination);
  const altPoint = toLatLng(alternateLocation);
  const hasDestination = Boolean(destPoint);

  // Load scooter PNG once for rotated marker rendering during simulation
  useEffect(() => {
    if (!simEnabled || simBikeImgRef.current || typeof Image === 'undefined') return undefined;
    const img = new Image();
    img.onload = () => {
      simBikeImgRef.current = img;
      setSimBikeImgReady(true);
    };
    img.src = deliveryIcon;
    return undefined;
  }, [simEnabled]);

  // Reset simulation cleanly if the active destination changes (e.g. pickup -> delivery leg)
  useEffect(() => {
    setSimEnabled(false);
    setSimRouteStatus('idle');
    setSimRoute(null);
    setSimPlayback(createSimulationPlaybackState());
    setSimElapsedMs(0);
  }, [destPoint?.lat, destPoint?.lng, destinationKind]);

  // Avoid requesting a paid Directions route for every GPS tick.
  useEffect(() => {
    if (!hasCourier) return;
    if (!routeOrigin || distanceMeters(routeOrigin, courierLocation) >= ROUTE_REFRESH_DISTANCE_METERS) {
      setRouteOrigin({ lat: Number(courierLocation.lat), lng: Number(courierLocation.lng) });
      setDirections(null);
      setRouteFailed(false);
    }
  }, [courierLocation?.lat, courierLocation?.lng, hasCourier, routeOrigin]);

  useEffect(() => {
    setDirections(null);
    setRouteFailed(false);
  }, [destination?.lat, destination?.lng]);

  // Advance simulated position along drivable route geometry and stop automatically at destination
  useEffect(() => {
    if (!simEnabled || simRouteStatus !== 'ready' || !simRoute) return undefined;
    const totalMs = simRoute.totalDurationMs;
    if (!simPlayback.isRunning) {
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
    const id = setInterval(tick, SIM_TICK_MS);
    return () => clearInterval(id);
  }, [simEnabled, simRouteStatus, simRoute, simPlayback]);

  const simState = useMemo(
    () => (simEnabled && simRouteStatus === 'ready' && simRoute ? getSimulatedGuestRiderState(simRoute, simElapsedMs) : null),
    [simEnabled, simRouteStatus, simRoute, simElapsedMs],
  );

  const handleStartSimulation = useCallback(async () => {
    if (!destPoint) return;
    setSimEnabled(true);

    if (simRouteStatus === 'ready' && simRoute) {
      if (!simPlayback.hasArrived) {
        setSimPlayback((prev) => startSimulationPlayback(prev, Date.now(), simRoute.totalDurationMs));
      }
      return;
    }

    setSimRouteStatus('loading');
    const candidateOrigin = toLatLng(courierLocation)
      || (destinationKind === 'customer' && altPoint ? altPoint : null);
    const origin = candidateOrigin && distanceMeters(candidateOrigin, destPoint) >= 50
      ? candidateOrigin
      : computeStartPointNear(destPoint, altPoint);

    const legRoute = await fetchDrivableLegRoute({
      origin,
      destination: destPoint,
      phase: routePhase,
      fetchBackendRoute: fetchRouteRef.current,
      routesApiKey: apiKey,
    });

    const isToStore = destinationKind === 'store';
    const built = buildSimulatedGuestRoute({
      leg1Route: isToStore ? legRoute : null,
      leg2Route: isToStore ? null : legRoute,
      routePhase: isToStore ? 'pickup' : 'delivery',
      isReturn: false,
      hasSeller: isToStore,
      hasCustomer: !isToStore,
    });

    if (!built) {
      setSimRouteStatus('unavailable');
      setSimRoute(null);
      setSimPlayback(createSimulationPlaybackState());
      return;
    }

    setSimRoute(built);
    setSimRouteStatus('ready');
    setSimElapsedMs(0);
    setSimPlayback(startSimulationPlayback(createSimulationPlaybackState(), Date.now(), built.totalDurationMs));
  }, [destPoint, altPoint, courierLocation, destinationKind, routePhase, simRouteStatus, simRoute, simPlayback.hasArrived, apiKey]);

  const handleStopSimulation = useCallback(() => {
    setSimEnabled(false);
    setSimRouteStatus('idle');
    setSimRoute(null);
    setSimPlayback(createSimulationPlaybackState());
    setSimElapsedMs(0);
  }, []);

  useEffect(() => {
    if (!map || !isLoaded || !window.google?.maps || !hasDestination) return;
    if (simEnabled && simRoute?.boundsPoints?.length) {
      const bounds = new window.google.maps.LatLngBounds();
      simRoute.boundsPoints.forEach((pt) => bounds.extend(pt));
      map.fitBounds(bounds, 48);
      return;
    }
    if (hasCourier && routeOrigin) {
      const bounds = new window.google.maps.LatLngBounds();
      bounds.extend(routeOrigin);
      bounds.extend(destination);
      map.fitBounds(bounds, 48);
    } else {
      map.setCenter(destination);
      map.setZoom(15);
    }
  }, [map, isLoaded, hasCourier, hasDestination, routeOrigin?.lat, routeOrigin?.lng, destination?.lat, destination?.lng, simEnabled, simRoute]);

  const directionsCallback = useCallback((result, status) => {
    if (status === 'OK' && result) {
      setDirections(result);
      setRouteFailed(false);
    } else {
      setRouteFailed(true);
    }
  }, []);

  const courierIcon = useMemo(() => {
    if (!isLoaded || !window.google?.maps) return undefined;
    return {
      url: deliveryIcon,
      scaledSize: new window.google.maps.Size(38, 55),
      anchor: new window.google.maps.Point(19, 55),
    };
  }, [isLoaded]);

  const simHeadingBucket = simState
    ? ((Math.round((Number(simState.heading) || 0) / 5) * 5) % 360 + 360) % 360
    : 0;

  const simRiderIcon = useMemo(() => {
    if (!simEnabled || !simBikeImgReady || !isLoaded || !window.google?.maps) return courierIcon;
    const rotated = buildRotatedBikeIconUrl(
      simBikeImgRef.current,
      simHeadingBucket,
      simBikeIconCacheRef.current,
    );
    if (!rotated) return courierIcon;
    return {
      url: rotated,
      scaledSize: new window.google.maps.Size(46, 46),
      anchor: new window.google.maps.Point(23, 23),
    };
  }, [simEnabled, simBikeImgReady, isLoaded, simHeadingBucket, courierIcon]);

  const destinationIcon = useMemo(() => {
    if (!isLoaded || !window.google?.maps) return undefined;
    return {
      url: destinationKind === 'store' ? storePin : customerPin,
      scaledSize: new window.google.maps.Size(40, 40),
      anchor: new window.google.maps.Point(20, 40),
    };
  }, [destinationKind, isLoaded]);

  if (!hasDestination) {
    return (
      <section className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-center">
        <MapPin className="mx-auto text-amber-600" />
        <p className="mt-2 text-sm font-black text-amber-950">Destination coordinates are unavailable</p>
        <p className="mt-1 text-xs text-amber-700">Use the address shown above or contact the administrator.</p>
      </section>
    );
  }

  if (!apiKey || loadError) {
    return (
      <section className="rounded-3xl border border-slate-200 bg-white p-5 text-center shadow-sm">
        <MapPin className="mx-auto text-orange-600" />
        <p className="mt-2 text-sm font-black text-slate-900">{destinationLabel}</p>
        <button type="button" onClick={onNavigate} className="mt-3 rounded-xl bg-slate-900 px-5 py-3 text-xs font-black text-white">
          Open in Google Maps
        </button>
      </section>
    );
  }

  if (!isLoaded) {
    return <div className="flex h-72 items-center justify-center rounded-3xl bg-slate-100"><Loader2 className="animate-spin text-orange-600" /></div>;
  }

  const leg = directions?.routes?.[0]?.legs?.[0];
  const simActive = simEnabled && simRouteStatus === 'ready' && Boolean(simState);

  return (
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="relative h-72 bg-slate-100">
        <GoogleMap
          mapContainerStyle={mapContainerStyle}
          center={simActive ? simState.position : hasCourier ? courierLocation : destination}
          zoom={hasCourier || simActive ? 13 : 15}
          onLoad={setMap}
          onUnmount={() => setMap(null)}
          options={{
            disableDefaultUI: true,
            zoomControl: true,
            clickableIcons: false,
            gestureHandling: 'greedy',
          }}
        >
          {!simEnabled && routeOrigin && !directions && !routeFailed && (
            <DirectionsService
              options={{
                origin: routeOrigin,
                destination,
                travelMode: window.google.maps.TravelMode.DRIVING,
              }}
              callback={directionsCallback}
            />
          )}
          {simActive && simState.fullPath?.length >= 2 && (
            <Polyline
              path={simState.fullPath}
              options={{ strokeColor: '#f59e0b', strokeOpacity: 0.35, strokeWeight: 4, geodesic: false }}
            />
          )}
          {simActive && simState.remainingPath?.length >= 2 ? (
            <Polyline
              path={simState.remainingPath}
              options={{ strokeColor: '#d97706', strokeOpacity: 0.9, strokeWeight: 4, geodesic: false }}
            />
          ) : !simEnabled && directions ? (
            <DirectionsRenderer
              directions={directions}
              options={{
                suppressMarkers: true,
                preserveViewport: true,
                polylineOptions: { strokeColor: '#f97316', strokeOpacity: 0.9, strokeWeight: 5 },
              }}
            />
          ) : !simEnabled && routeOrigin ? (
            <Polyline path={[routeOrigin, destination]} options={{ strokeColor: '#f97316', strokeOpacity: 0.6, strokeWeight: 4, geodesic: true }} />
          ) : null}

          {simActive ? (
            <Marker position={simState.position} title="Simulated Rider (Not Live)" icon={simRiderIcon} />
          ) : (
            hasCourier && <Marker position={courierLocation} title="Your live location" icon={courierIcon} />
          )}
          <Marker position={destination} title={destinationLabel} icon={destinationIcon} />
        </GoogleMap>

        <div className="pointer-events-none absolute left-3 right-3 top-3 flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 rounded-2xl bg-white/95 px-3 py-2 shadow-lg backdrop-blur">
              <p className="truncate text-[10px] font-black uppercase tracking-wider text-slate-500">Current destination</p>
              <p className="truncate text-sm font-black text-slate-900">{destinationLabel}</p>
              <p className="text-xs font-bold text-orange-600">
                {simEnabled
                  ? simRouteStatus === 'loading'
                    ? 'Loading simulated drivable route…'
                    : simRouteStatus === 'unavailable'
                      ? 'Simulated road route unavailable'
                      : simState?.hasArrived
                        ? `Simulated arrival • ${simState.label}`
                        : `Simulated • ${simState?.label || 'Active'}`
                  : leg
                    ? `${leg.distance?.text} · ${leg.duration?.text}`
                    : routeFailed
                      ? 'Route preview unavailable'
                      : hasCourier
                        ? 'Calculating route…'
                        : 'Waiting for your location'}
              </p>
            </div>
          </div>

          {simEnabled && (
            <div className="pointer-events-auto self-start inline-flex items-center gap-2 rounded-full bg-amber-50/95 px-3 py-1 text-[11px] font-bold text-amber-900 shadow-md border border-amber-300 backdrop-blur-md">
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  simRouteStatus === 'unavailable'
                    ? 'bg-rose-500'
                    : simState?.hasArrived
                      ? 'bg-emerald-500'
                      : 'bg-amber-500 animate-pulse'
                }`}
              />
              <span>Simulated tracking (not live GPS)</span>
            </div>
          )}
        </div>

        {simEnabled && simRouteStatus === 'unavailable' && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[calc(100%-1.5rem)] max-w-sm rounded-xl border border-rose-200 bg-rose-50/95 px-3 py-2 text-center text-xs text-rose-900 shadow">
            <p className="font-bold">Simulated road route unavailable</p>
            <p className="text-[11px] text-rose-700">Drivable route could not be loaded. Live GPS is not active.</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 p-3">
        <button type="button" onClick={onRequestLocation} className="flex items-center justify-center gap-2 rounded-2xl bg-orange-50 px-3 py-3 text-xs font-black text-orange-700">
          <LocateFixed size={16} />Refresh location
        </button>
        <button type="button" onClick={onNavigate} className="flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-3 py-3 text-xs font-black text-white">
          <Navigation size={16} />Start navigation
        </button>
        <button
          type="button"
          onClick={handleStartSimulation}
          disabled={simRouteStatus === 'loading' || (simActive && simPlayback.isRunning) || Boolean(simState?.hasArrived)}
          aria-label="Start simulation"
          className="flex items-center justify-center gap-2 rounded-2xl bg-amber-600 px-3 py-2.5 text-xs font-black text-white transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Play size={14} className="fill-current" />Start simulation
        </button>
        <button
          type="button"
          onClick={handleStopSimulation}
          disabled={!simEnabled}
          aria-label="Stop simulation"
          className="flex items-center justify-center gap-2 rounded-2xl bg-slate-800 px-3 py-2.5 text-xs font-black text-white transition-colors hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Square size={14} className="fill-current" />Stop simulation
        </button>
      </div>
    </section>
  );
}
