export function hasValidLatLng(location) {
  return Boolean(
    location &&
      typeof location.lat === "number" &&
      typeof location.lng === "number" &&
      Number.isFinite(location.lat) &&
      Number.isFinite(location.lng),
  );
}

const ROTATED_BIKE_CANVAS_SIZE = 56;

/** Draws a top-down scooter image rotated clockwise by headingDeg onto an offscreen canvas (cached in 5° steps). */
export function buildRotatedBikeIconUrl(img, headingDeg, cacheMap) {
  if (!img || typeof document === "undefined") return null;
  const bucket = ((Math.round((Number(headingDeg) || 0) / 5) * 5) % 360 + 360) % 360;
  if (cacheMap?.has(bucket)) return cacheMap.get(bucket);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = ROTATED_BIKE_CANVAS_SIZE;
    canvas.height = ROTATED_BIKE_CANVAS_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.translate(ROTATED_BIKE_CANVAS_SIZE / 2, ROTATED_BIKE_CANVAS_SIZE / 2);
    ctx.rotate((bucket * Math.PI) / 180);
    ctx.drawImage(img, -17, -25, 34, 50);
    const dataUrl = canvas.toDataURL("image/png");
    cacheMap?.set(bucket, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

const METERS_PER_DEG_LAT = 111320;
const EARTH_RADIUS_M = 6371000;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function toDegrees(rad) {
  return (rad * 180) / Math.PI;
}

function metersPerDegLng(lat) {
  return METERS_PER_DEG_LAT * Math.max(0.2, Math.cos(toRadians(lat)));
}

export function distanceMeters(a, b) {
  if (!hasValidLatLng(a) || !hasValidLatLng(b)) return 0;
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Forward compass bearing in degrees [0, 360) where 0=North, 90=East, 180=South, 270=West. */
export function computeBearingDeg(from, to) {
  if (!hasValidLatLng(from) || !hasValidLatLng(to)) return null;
  if (distanceMeters(from, to) < 0.5) return null;
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const dLng = toRadians(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (toDegrees(Math.atan2(y, x)) + 360) % 360;
  return Number.isFinite(deg) ? deg : null;
}

function toPlainLatLng(pt) {
  if (!pt || typeof pt !== "object") return null;
  const lat = typeof pt.lat === "function" ? pt.lat() : Number(pt.lat);
  const lng = typeof pt.lng === "function" ? pt.lng() : Number(pt.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function dedupeSequentialPoints(points = []) {
  const out = [];
  for (const raw of points) {
    const pt = toPlainLatLng(raw);
    if (!pt) continue;
    const prev = out[out.length - 1];
    if (prev && prev.lat === pt.lat && prev.lng === pt.lng) continue;
    out.push(pt);
  }
  return out;
}

/** Standard Google Encoded Polyline decoder (usable in both browser and Node). */
export function decodeEncodedPolyline(encoded) {
  if (typeof encoded !== "string" || !encoded.length) return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let b;
    do {
      if (index >= encoded.length) return dedupeSequentialPoints(points);
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length) return dedupeSequentialPoints(points);
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    const pLat = lat / 1e5;
    const pLng = lng / 1e5;
    if (Number.isFinite(pLat) && Number.isFinite(pLng)) {
      points.push({ lat: pLat, lng: pLng });
    }
  }

  return dedupeSequentialPoints(points);
}

/** Extracts full step-level road geometry from a Google Maps DirectionsResult. */
export function extractDirectionsPath(directionsResult) {
  const route = directionsResult?.routes?.[0];
  if (!route) return [];

  const stepPoints = [];
  const legs = Array.isArray(route.legs) ? route.legs : [];
  for (const leg of legs) {
    const steps = Array.isArray(leg?.steps) ? leg.steps : [];
    for (const step of steps) {
      if (Array.isArray(step?.path) && step.path.length) {
        stepPoints.push(...step.path);
      } else if (typeof step?.polyline?.points === "string") {
        stepPoints.push(...decodeEncodedPolyline(step.polyline.points));
      } else if (typeof step?.polyline === "string") {
        stepPoints.push(...decodeEncodedPolyline(step.polyline));
      }
    }
  }

  const merged = dedupeSequentialPoints(stepPoints);
  if (merged.length >= 2) return merged;

  if (Array.isArray(route.overview_path) && route.overview_path.length >= 2) {
    return dedupeSequentialPoints(route.overview_path);
  }
  const overviewEncoded =
    typeof route.overview_polyline === "string"
      ? route.overview_polyline
      : route.overview_polyline?.points;
  if (overviewEncoded) {
    return decodeEncodedPolyline(overviewEncoded);
  }
  return [];
}

/**
 * Deterministic ~650m offset from `target` (away from `awayFrom` when given)
 * used as the simulated origin so Google Directions snaps onto a nearby drivable road.
 */
export function computeStartPointNear(target, awayFrom = null, offsetMeters = 650) {
  if (!hasValidLatLng(target)) return null;
  const mPerLng = metersPerDegLng(target.lat);

  if (hasValidLatLng(awayFrom)) {
    const dLatM = (target.lat - awayFrom.lat) * METERS_PER_DEG_LAT;
    const dLngM = (target.lng - awayFrom.lng) * mPerLng;
    const dist = Math.hypot(dLatM, dLngM);
    if (dist > 25) {
      const ux = dLngM / dist;
      const uy = dLatM / dist;
      const bend = 200;
      return {
        lat: target.lat + (uy * offsetMeters - ux * bend) / METERS_PER_DEG_LAT,
        lng: target.lng + (ux * offsetMeters + uy * bend) / mPerLng,
      };
    }
  }

  return {
    lat: target.lat - (offsetMeters * 0.7) / METERS_PER_DEG_LAT,
    lng: target.lng - (offsetMeters * 0.7) / mPerLng,
  };
}

function findSegmentHeading(points, segIndex, fallbackHeading = 0) {
  for (let i = segIndex; i < points.length - 1; i += 1) {
    const b = computeBearingDeg(points[i], points[i + 1]);
    if (b !== null) return b;
  }
  for (let i = segIndex - 1; i >= 0; i -= 1) {
    const b = computeBearingDeg(points[i], points[i + 1]);
    if (b !== null) return b;
  }
  return fallbackHeading;
}

export function measurePathDistances(rawPoints) {
  const points = dedupeSequentialPoints(rawPoints);
  if (points.length < 2) return null;

  const cumulativeMeters = [0];
  let totalMeters = 0;
  for (let i = 1; i < points.length; i += 1) {
    totalMeters += distanceMeters(points[i - 1], points[i]);
    cumulativeMeters.push(totalMeters);
  }

  const startHeading = findSegmentHeading(points, 0, 0);
  const endHeading = findSegmentHeading(points, points.length - 2, startHeading);

  return { points, cumulativeMeters, totalMeters, startHeading, endHeading };
}

/** Arc-length interpolation along road polyline geometry (never cuts across curves). */
export function interpolateAlongPath(measuredPath, progress, fallbackHeading = 0) {
  if (!measuredPath?.points?.length) return null;
  const { points, cumulativeMeters, totalMeters } = measuredPath;
  const clamped = Math.max(0, Math.min(1, progress));

  if (points.length === 1 || totalMeters <= 0 || clamped <= 0) {
    return {
      position: { ...points[0] },
      heading: measuredPath.startHeading ?? findSegmentHeading(points, 0, fallbackHeading),
      remainingPath: points.map((p) => ({ ...p })),
      traveledPath: [{ ...points[0] }],
    };
  }
  if (clamped >= 1) {
    const last = points[points.length - 1];
    return {
      position: { ...last },
      heading: measuredPath.endHeading ?? findSegmentHeading(points, points.length - 2, fallbackHeading),
      remainingPath: [{ ...last }],
      traveledPath: points.map((p) => ({ ...p })),
    };
  }

  const targetDist = clamped * totalMeters;
  let segIndex = 0;
  while (
    segIndex < cumulativeMeters.length - 2 &&
    cumulativeMeters[segIndex + 1] < targetDist
  ) {
    segIndex += 1;
  }

  const segStart = cumulativeMeters[segIndex];
  const segEnd = cumulativeMeters[segIndex + 1];
  const segLen = segEnd - segStart;
  const localT = segLen > 0 ? Math.max(0, Math.min(1, (targetDist - segStart) / segLen)) : 0;

  const a = points[segIndex];
  const b = points[segIndex + 1];
  const position = {
    lat: a.lat + (b.lat - a.lat) * localT,
    lng: a.lng + (b.lng - a.lng) * localT,
  };
  const heading = computeBearingDeg(a, b) ?? findSegmentHeading(points, segIndex, fallbackHeading);

  return {
    position,
    heading,
    remainingPath: [position, ...points.slice(segIndex + 1)],
    traveledPath: [...points.slice(0, segIndex + 1), position],
  };
}

function resolveRoutePoints(routeInput) {
  if (!routeInput || routeInput.degraded) return null;
  if (Array.isArray(routeInput)) {
    const pts = dedupeSequentialPoints(routeInput);
    return pts.length >= 2 ? pts : null;
  }
  if (Array.isArray(routeInput.points)) {
    const pts = dedupeSequentialPoints(routeInput.points);
    return pts.length >= 2 ? pts : null;
  }
  if (typeof routeInput.polyline === "string" && routeInput.polyline.length > 0) {
    const pts = decodeEncodedPolyline(routeInput.polyline);
    return pts.length >= 2 ? pts : null;
  }
  return null;
}

function durationMsForMeters(meters) {
  if (!Number.isFinite(meters) || meters <= 0) return 10000;
  return Math.max(8000, Math.min(20000, Math.round((meters / 150) * 1000)));
}

function createSegments(stops) {
  let totalDurationMs = 0;
  const segments = stops.map((seg) => {
    const startMs = totalDurationMs;
    totalDurationMs += seg.durationMs;
    return { ...seg, startMs, endMs: totalDurationMs };
  });
  return { segments, totalDurationMs };
}

/**
 * Builds a simulated guest route strictly from actual drivable road geometry.
 * Returns `null` if any required leg lacks a valid road polyline (never falls back to a straight line).
 */
export function buildSimulatedGuestRoute({
  leg1Route = null,
  leg2Route = null,
  routePhase = "pickup",
  isReturn = false,
  hasSeller = true,
  hasCustomer = true,
}) {
  if (!hasSeller && !hasCustomer) return null;

  const leg1Points = resolveRoutePoints(leg1Route);
  const leg2Points = resolveRoutePoints(leg2Route);
  const leg1Measured = leg1Points ? measurePathDistances(leg1Points) : null;
  const leg2Measured = leg2Points ? measurePathDistances(leg2Points) : null;

  let rawSegments = null;
  let fullPath = [];

  if (!isReturn) {
    if (hasSeller && hasCustomer) {
      if (routePhase === "delivery") {
        if (!leg2Measured) return null;
        const endPt = leg2Measured.points[leg2Measured.points.length - 1];
        rawSegments = [
          { type: "travel", measuredPath: leg2Measured, futurePoints: [], leg: "to_customer", label: "Heading to customer", durationMs: durationMsForMeters(leg2Measured.totalMeters) },
        ];
        fullPath = [...leg2Measured.points];
        return buildRouteResult(rawSegments, fullPath, {
          position: endPt,
          heading: leg2Measured.endHeading,
          leg: "arrived",
          label: "Arrived at customer",
        });
      }
      if (!leg1Measured || !leg2Measured) return null;
      const sellerStop = leg1Measured.points[leg1Measured.points.length - 1];
      const custStop = leg2Measured.points[leg2Measured.points.length - 1];
      rawSegments = [
        { type: "travel", measuredPath: leg1Measured, futurePoints: leg2Measured.points, leg: "to_seller", label: "Heading to seller", durationMs: durationMsForMeters(leg1Measured.totalMeters) },
        { type: "pause", at: sellerStop, heading: leg1Measured.endHeading, futurePoints: leg2Measured.points, leg: "at_seller", label: "At seller for pickup", durationMs: 2000 },
        { type: "travel", measuredPath: leg2Measured, futurePoints: [], leg: "to_customer", label: "Heading to customer", durationMs: durationMsForMeters(leg2Measured.totalMeters) },
      ];
      fullPath = dedupeSequentialPoints([...leg1Measured.points, ...leg2Measured.points]);
      return buildRouteResult(rawSegments, fullPath, {
        position: custStop,
        heading: leg2Measured.endHeading,
        leg: "arrived",
        label: "Arrived at customer",
      });
    }
    if (hasSeller) {
      if (!leg1Measured) return null;
      const sellerStop = leg1Measured.points[leg1Measured.points.length - 1];
      rawSegments = [
        { type: "travel", measuredPath: leg1Measured, futurePoints: [], leg: "to_seller", label: "Heading to seller", durationMs: durationMsForMeters(leg1Measured.totalMeters) },
      ];
      fullPath = [...leg1Measured.points];
      return buildRouteResult(rawSegments, fullPath, {
        position: sellerStop,
        heading: leg1Measured.endHeading,
        leg: "arrived",
        label: "Arrived at seller",
      });
    }
    if (!leg2Measured) return null;
    const custStop = leg2Measured.points[leg2Measured.points.length - 1];
    rawSegments = [
      { type: "travel", measuredPath: leg2Measured, futurePoints: [], leg: "to_customer", label: "Heading to customer", durationMs: durationMsForMeters(leg2Measured.totalMeters) },
    ];
    fullPath = [...leg2Measured.points];
    return buildRouteResult(rawSegments, fullPath, {
      position: custStop,
      heading: leg2Measured.endHeading,
      leg: "arrived",
      label: "Arrived at customer",
    });
  }

  if (hasSeller && hasCustomer) {
    if (routePhase === "pickup") {
      if (!leg2Measured) return null;
      const sellerStop = leg2Measured.points[leg2Measured.points.length - 1];
      rawSegments = [
        { type: "travel", measuredPath: leg2Measured, futurePoints: [], leg: "to_seller", label: "Returning to seller", durationMs: durationMsForMeters(leg2Measured.totalMeters) },
      ];
      fullPath = [...leg2Measured.points];
      return buildRouteResult(rawSegments, fullPath, {
        position: sellerStop,
        heading: leg2Measured.endHeading,
        leg: "arrived",
        label: "Arrived at seller",
      });
    }
    if (!leg1Measured || !leg2Measured) return null;
    const custStop = leg1Measured.points[leg1Measured.points.length - 1];
    const sellerStop = leg2Measured.points[leg2Measured.points.length - 1];
    rawSegments = [
      { type: "travel", measuredPath: leg1Measured, futurePoints: leg2Measured.points, leg: "to_customer", label: "Heading to customer", durationMs: durationMsForMeters(leg1Measured.totalMeters) },
      { type: "pause", at: custStop, heading: leg1Measured.endHeading, futurePoints: leg2Measured.points, leg: "at_customer", label: "At customer for pickup", durationMs: 2000 },
      { type: "travel", measuredPath: leg2Measured, futurePoints: [], leg: "to_seller", label: "Returning to seller", durationMs: durationMsForMeters(leg2Measured.totalMeters) },
    ];
    fullPath = dedupeSequentialPoints([...leg1Measured.points, ...leg2Measured.points]);
    return buildRouteResult(rawSegments, fullPath, {
      position: sellerStop,
      heading: leg2Measured.endHeading,
      leg: "arrived",
      label: "Arrived at seller",
    });
  }

  if (hasCustomer) {
    if (!leg1Measured) return null;
    const custStop = leg1Measured.points[leg1Measured.points.length - 1];
    rawSegments = [
      { type: "travel", measuredPath: leg1Measured, futurePoints: [], leg: "to_customer", label: "Heading to customer", durationMs: durationMsForMeters(leg1Measured.totalMeters) },
    ];
    fullPath = [...leg1Measured.points];
    return buildRouteResult(rawSegments, fullPath, {
      position: custStop,
      heading: leg1Measured.endHeading,
      leg: "arrived",
      label: "Arrived at customer",
    });
  }

  if (!leg2Measured) return null;
  const sellerStop = leg2Measured.points[leg2Measured.points.length - 1];
  rawSegments = [
    { type: "travel", measuredPath: leg2Measured, futurePoints: [], leg: "to_seller", label: "Returning to seller", durationMs: durationMsForMeters(leg2Measured.totalMeters) },
  ];
  fullPath = [...leg2Measured.points];
  return buildRouteResult(rawSegments, fullPath, {
    position: sellerStop,
    heading: leg2Measured.endHeading,
    leg: "arrived",
    label: "Arrived at seller",
  });
}

function buildRouteResult(rawSegments, fullPath, endpoint) {
  const { segments, totalDurationMs } = createSegments(rawSegments);
  return { segments, totalDurationMs, fullPath, boundsPoints: fullPath, endpoint };
}

export function getSimulatedGuestRiderState(route, elapsedMs = 0) {
  if (!route || !Array.isArray(route.segments) || !route.segments.length || !route.totalDurationMs) {
    return null;
  }

  const clampedElapsed = Math.max(0, Number(elapsedMs) || 0);
  if (clampedElapsed >= route.totalDurationMs && route.endpoint) {
    return {
      position: { ...route.endpoint.position },
      heading: route.endpoint.heading ?? 0,
      leg: route.endpoint.leg || "arrived",
      label: route.endpoint.label || "Arrived",
      remainingPath: [{ ...route.endpoint.position }],
      fullPath: route.fullPath,
      progress: 1,
      hasArrived: true,
    };
  }

  const active =
    route.segments.find((seg) => clampedElapsed >= seg.startMs && clampedElapsed < seg.endMs) ||
    route.segments[route.segments.length - 1];

  const progress = active.durationMs > 0 ? (clampedElapsed - active.startMs) / active.durationMs : 1;

  if (active.type === "travel") {
    const interp = interpolateAlongPath(active.measuredPath, progress);
    if (!interp) return null;
    return {
      position: interp.position,
      heading: interp.heading,
      leg: active.leg,
      label: active.label,
      remainingPath: dedupeSequentialPoints([...interp.remainingPath, ...(active.futurePoints || [])]),
      fullPath: route.fullPath,
      progress: clampedElapsed / route.totalDurationMs,
      hasArrived: false,
    };
  }

  return {
    position: { ...active.at },
    heading: active.heading ?? 0,
    leg: active.leg,
    label: active.label,
    remainingPath: dedupeSequentialPoints([{ ...active.at }, ...(active.futurePoints || [])]),
    fullPath: route.fullPath,
    progress: clampedElapsed / route.totalDurationMs,
    hasArrived: false,
  };
}

/** Playback state helpers for Start / Pause / Resume and automatic stop on arrival. */
export function createSimulationPlaybackState() {
  return { isRunning: false, elapsedMs: 0, startedAtMs: null, hasArrived: false };
}

export function startSimulationPlayback(state, nowMs = Date.now(), totalDurationMs = null) {
  if (state?.isRunning || state?.hasArrived) return state;
  const elapsed = Math.max(0, Number(state?.elapsedMs) || 0);
  if (Number.isFinite(totalDurationMs) && totalDurationMs > 0 && elapsed >= totalDurationMs) {
    return { isRunning: false, elapsedMs: totalDurationMs, startedAtMs: null, hasArrived: true };
  }
  return {
    isRunning: true,
    elapsedMs: elapsed,
    startedAtMs: nowMs - elapsed,
    hasArrived: false,
  };
}

export function pauseSimulationPlayback(state, nowMs = Date.now(), totalDurationMs = null) {
  if (!state?.isRunning) return state;
  const rawElapsed =
    state.startedAtMs != null
      ? Math.max(0, nowMs - state.startedAtMs)
      : Math.max(0, Number(state.elapsedMs) || 0);
  if (Number.isFinite(totalDurationMs) && totalDurationMs > 0 && rawElapsed >= totalDurationMs) {
    return { isRunning: false, elapsedMs: totalDurationMs, startedAtMs: null, hasArrived: true };
  }
  return {
    isRunning: false,
    elapsedMs: rawElapsed,
    startedAtMs: null,
    hasArrived: false,
  };
}

export function syncSimulationPlayback(state, totalDurationMs, nowMs = Date.now()) {
  if (!state) return createSimulationPlaybackState();
  const rawElapsed = getSimulationElapsedMs(state, nowMs);
  if (Number.isFinite(totalDurationMs) && totalDurationMs > 0 && rawElapsed >= totalDurationMs) {
    if (!state.isRunning && state.hasArrived && state.elapsedMs === totalDurationMs) {
      return state;
    }
    return {
      isRunning: false,
      elapsedMs: totalDurationMs,
      startedAtMs: null,
      hasArrived: true,
    };
  }
  return state;
}

export function getSimulationElapsedMs(state, nowMs = Date.now(), totalDurationMs = null) {
  if (!state) return 0;
  const raw =
    state.isRunning && state.startedAtMs != null
      ? Math.max(0, nowMs - state.startedAtMs)
      : Math.max(0, Number(state.elapsedMs) || 0);
  if (Number.isFinite(totalDurationMs) && totalDurationMs > 0) {
    return Math.min(raw, totalDurationMs);
  }
  return raw;
}

export function resetSimulationPlaybackForRoute(state, nowMs = Date.now()) {
  const isRunning = Boolean(state?.isRunning) && !state?.hasArrived;
  return {
    isRunning,
    elapsedMs: 0,
    startedAtMs: isRunning ? nowMs : null,
    hasArrived: false,
  };
}

/**
 * Resolves a drivable road route using existing routing infrastructure:
 * 1) Backend `/orders/.../route` (Redis/Firebase-cached Google Directions / Routes API v2)
 * 2) Browser Google Maps `DirectionsService` fallback
 * 3) Browser Google Routes API v2 (`routes.googleapis.com/directions/v2:computeRoutes`) fallback
 *    for projects where legacy Directions v3 is blocked
 * Returns `null` when no drivable route is available (never falls back to a straight line).
 */
export async function fetchDrivableLegRoute({
  origin,
  destination,
  phase,
  fetchBackendRoute,
  directionsService,
  routesApiKey = "",
  fetchFn = typeof fetch === "function" ? fetch : null,
}) {
  if (!hasValidLatLng(origin) || !hasValidLatLng(destination)) {
    return null;
  }

  if (typeof fetchBackendRoute === "function") {
    try {
      const res = await fetchBackendRoute({
        phase,
        originLat: origin.lat,
        originLng: origin.lng,
      });
      const data = res?.data?.result || res?.result || res;
      if (data && !data.degraded && typeof data.polyline === "string" && data.polyline.length > 0) {
        const points = decodeEncodedPolyline(data.polyline);
        if (points.length >= 2) {
          return {
            points,
            distanceMeters: data.distanceMeters ?? data.distance ?? null,
            duration: data.duration ?? null,
            source: data.source || "backend",
          };
        }
      }
    } catch {
      // Fall through to browser DirectionsService / Routes API v2.
    }
  }

  const svc =
    directionsService ||
    (typeof window !== "undefined" && window.google?.maps?.DirectionsService
      ? new window.google.maps.DirectionsService()
      : null);

  if (svc && typeof svc.route === "function") {
    try {
      const result = await new Promise((resolve) => {
        let settled = false;
        const done = (val) => {
          if (!settled) {
            settled = true;
            resolve(val);
          }
        };
        const maybePromise = svc.route(
          {
            origin,
            destination,
            travelMode:
              (typeof window !== "undefined" && window.google?.maps?.TravelMode?.DRIVING) || "DRIVING",
          },
          (res, status) => {
            done(status === "OK" && res ? res : null);
          },
        );
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then((res) => done(res || null)).catch(() => done(null));
        }
      });

      const points = extractDirectionsPath(result);
      if (points.length >= 2) {
        const leg = result?.routes?.[0]?.legs?.[0];
        return {
          points,
          distanceMeters: leg?.distance?.value ?? null,
          duration: leg?.duration?.value ?? null,
          source: "directions",
        };
      }
    } catch {
      // Fall through to Routes API v2.
    }
  }

  const key = String(routesApiKey || "").trim();
  if (key && typeof fetchFn === "function") {
    try {
      const resp = await fetchFn("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline",
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
          destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
          travelMode: "DRIVE",
          polylineQuality: "HIGH_QUALITY",
          polylineEncoding: "ENCODED_POLYLINE",
        }),
      });
      if (resp?.ok) {
        const data = await resp.json();
        const route = data?.routes?.[0];
        const encoded = route?.polyline?.encodedPolyline;
        if (typeof encoded === "string" && encoded.length > 0) {
          const points = decodeEncodedPolyline(encoded);
          if (points.length >= 2) {
            const dur = route?.duration
              ? parseInt(String(route.duration).replace(/s$/i, ""), 10)
              : null;
            return {
              points,
              distanceMeters: Number.isFinite(Number(route?.distanceMeters))
                ? Number(route.distanceMeters)
                : null,
              duration: Number.isFinite(dur) ? dur : null,
              source: "routes_v2",
            };
          }
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}
