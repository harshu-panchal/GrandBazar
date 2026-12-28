import fs from "fs";
import path from "path";
import {
  hasValidLatLng,
  computeBearingDeg,
  decodeEncodedPolyline,
  extractDirectionsPath,
  measurePathDistances,
  interpolateAlongPath,
  fetchDrivableLegRoute,
  buildSimulatedGuestRoute,
  getSimulatedGuestRiderState,
  createSimulationPlaybackState,
  startSimulationPlayback,
  pauseSimulationPlayback,
  syncSimulationPlayback,
  getSimulationElapsedMs,
  resetSimulationPlaybackForRoute,
} from "../modules/customer/components/order/guestRiderSimulation.js";

// Two orthogonal road segments of equal length (~1.1 km each) forming an L-shaped curve:
// Segment 1 goes East (~90°), Segment 2 goes North (~0°).
const LEG1_CURVED = [
  { lat: 26.900, lng: 75.790 },
  { lat: 26.900, lng: 75.800 }, // East turn corner
  { lat: 26.910, lng: 75.800 }, // seller (North of corner)
];

// Segment 1 goes East (~90°), Segment 2 goes North (~0°).
const LEG2_CURVED = [
  { lat: 26.910, lng: 75.800 }, // seller
  { lat: 26.910, lng: 75.810 }, // road bend
  { lat: 26.920, lng: 75.810 }, // customer
];

// Return leg: South (~180°) then West (~270°) back to seller.
const RETURN_TO_SELLER_CURVED = [
  { lat: 26.920, lng: 75.810 }, // customer
  { lat: 26.910, lng: 75.810 }, // corner going South
  { lat: 26.910, lng: 75.800 }, // seller going West
];

function encodePolyline(points) {
  let prevLat = 0;
  let prevLng = 0;
  let result = "";
  const encodeSigned = (num) => {
    let sgn = num < 0 ? ~(num << 1) : num << 1;
    let out = "";
    while (sgn >= 0x20) {
      out += String.fromCharCode((0x20 | (sgn & 0x1f)) + 63);
      sgn >>= 5;
    }
    out += String.fromCharCode(sgn + 63);
    return out;
  };
  for (const pt of points) {
    const lat = Math.round(pt.lat * 1e5);
    const lng = Math.round(pt.lng * 1e5);
    result += encodeSigned(lat - prevLat);
    result += encodeSigned(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return result;
}

describe("guestRiderSimulation (arrival, pause/resume, road-route, direction)", () => {
  test("hasValidLatLng validates finite numeric coordinates", () => {
    expect(hasValidLatLng(LEG1_CURVED[0])).toBe(true);
    expect(hasValidLatLng({ lat: "26.9", lng: 75.7 })).toBe(false);
    expect(hasValidLatLng({ lat: NaN, lng: 75.7 })).toBe(false);
    expect(hasValidLatLng(null)).toBe(false);
  });

  test("computeBearingDeg calculates compass directions accurately", () => {
    const origin = { lat: 26.900, lng: 75.800 };
    expect(computeBearingDeg(origin, { lat: 26.910, lng: 75.800 })).toBeCloseTo(0, 0);   // North
    expect(computeBearingDeg(origin, { lat: 26.900, lng: 75.810 })).toBeCloseTo(90, 0);  // East
    expect(computeBearingDeg(origin, { lat: 26.890, lng: 75.800 })).toBeCloseTo(180, 0); // South
    expect(computeBearingDeg(origin, { lat: 26.900, lng: 75.790 })).toBeCloseTo(270, 0); // West
  });

  test("start, pause, and resume freeze the bike and continue from the exact same position and heading", () => {
    const route = buildSimulatedGuestRoute({
      leg1Route: { polyline: encodePolyline(LEG1_CURVED) },
      leg2Route: { polyline: encodePolyline(LEG2_CURVED) },
      routePhase: "pickup",
      isReturn: false,
      hasSeller: true,
      hasCustomer: true,
    });
    const totalMs = route.totalDurationMs;

    // 1. Initial state is paused at elapsed=0 at start of leg1 facing East (~90°)
    let playback = createSimulationPlaybackState();
    expect(playback.isRunning).toBe(false);
    expect(playback.hasArrived).toBe(false);
    expect(getSimulationElapsedMs(playback, 1000, totalMs)).toBe(0);
    const initialBike = getSimulatedGuestRiderState(route, getSimulationElapsedMs(playback, 1000, totalMs));
    expect(initialBike.position.lat).toBeCloseTo(LEG1_CURVED[0].lat, 4);
    expect(initialBike.position.lng).toBeCloseTo(LEG1_CURVED[0].lng, 4);
    expect(initialBike.heading).toBeCloseTo(90, 0);
    expect(initialBike.hasArrived).toBe(false);

    // 2. Start simulation at t=1000 and advance to t=5000 (4s elapsed along leg1)
    playback = startSimulationPlayback(playback, 1000, totalMs);
    expect(playback.isRunning).toBe(true);
    expect(startSimulationPlayback(playback, 4000, totalMs)).toBe(playback);

    const movedElapsed = getSimulationElapsedMs(playback, 5000, totalMs);
    expect(movedElapsed).toBe(4000);
    const movedBike = getSimulatedGuestRiderState(route, movedElapsed);
    expect(movedBike.position.lng).toBeGreaterThan(initialBike.position.lng);

    // 3. Pause at t=5000 -> position & heading freeze even as time advances to t=25000
    playback = pauseSimulationPlayback(playback, 5000, totalMs);
    expect(playback.isRunning).toBe(false);
    expect(playback.hasArrived).toBe(false);
    expect(getSimulationElapsedMs(playback, 25000, totalMs)).toBe(4000);
    const frozenBike = getSimulatedGuestRiderState(route, getSimulationElapsedMs(playback, 25000, totalMs));
    expect(frozenBike.position).toEqual(movedBike.position);
    expect(frozenBike.heading).toBe(movedBike.heading);

    // 4. Resume (Start again) at t=25000 -> continues from exact frozen position
    playback = startSimulationPlayback(playback, 25000, totalMs);
    expect(playback.isRunning).toBe(true);
    expect(getSimulationElapsedMs(playback, 25000, totalMs)).toBe(4000);
    const resumedBikeAtStart = getSimulatedGuestRiderState(route, getSimulationElapsedMs(playback, 25000, totalMs));
    expect(resumedBikeAtStart.position).toEqual(frozenBike.position);
    expect(resumedBikeAtStart.heading).toBe(frozenBike.heading);

    // 2s later (t=27000 -> 6000ms total elapsed), advances forward
    expect(getSimulationElapsedMs(playback, 27000, totalMs)).toBe(6000);
    const resumedBikeLater = getSimulatedGuestRiderState(route, getSimulationElapsedMs(playback, 27000, totalMs));
    expect(resumedBikeLater.progress).toBeGreaterThan(resumedBikeAtStart.progress);

    // 5. Phase reset preserves running state (while not arrived) and resets elapsed to 0
    const resetState = resetSimulationPlaybackForRoute(playback, 30000);
    expect(resetState.isRunning).toBe(true);
    expect(resetState.hasArrived).toBe(false);
    expect(getSimulationElapsedMs(resetState, 30000, totalMs)).toBe(0);
  });

  test("arrival & no post-arrival motion: automatically stops at customer endpoint and never loops or restarts implicitly", () => {
    const route = buildSimulatedGuestRoute({
      leg1Route: { polyline: encodePolyline(LEG1_CURVED) },
      leg2Route: { polyline: encodePolyline(LEG2_CURVED) },
      routePhase: "pickup",
      isReturn: false,
      hasSeller: true,
      hasCustomer: true,
    });
    const totalMs = route.totalDurationMs;

    let playback = startSimulationPlayback(createSimulationPlaybackState(), 1000, totalMs);
    expect(playback.isRunning).toBe(true);

    // Advance past totalDurationMs -> syncSimulationPlayback stops automatically at endpoint
    playback = syncSimulationPlayback(playback, totalMs, 1000 + totalMs + 15000);
    expect(playback.isRunning).toBe(false);
    expect(playback.hasArrived).toBe(true);
    expect(playback.elapsedMs).toBe(totalMs);

    const arrivedBike = getSimulatedGuestRiderState(route, getSimulationElapsedMs(playback, 1000 + totalMs + 15000, totalMs));
    expect(arrivedBike.hasArrived).toBe(true);
    expect(arrivedBike.leg).toBe("arrived");
    expect(arrivedBike.progress).toBe(1);
    expect(arrivedBike.position.lat).toBeCloseTo(LEG2_CURVED[2].lat, 5);
    expect(arrivedBike.position.lng).toBeCloseTo(LEG2_CURVED[2].lng, 5);
    expect(arrivedBike.remainingPath).toHaveLength(1);

    // Much later in time (no looping, no implicit restart, no post-arrival motion)
    const laterBike = getSimulatedGuestRiderState(route, totalMs + 999999);
    expect(laterBike.hasArrived).toBe(true);
    expect(laterBike.position).toEqual(arrivedBike.position);
    expect(laterBike.heading).toBe(arrivedBike.heading);
    expect(laterBike.progress).toBe(1);

    // Calling Start or Pause or sync after arrival keeps it stopped at endpoint
    const afterStart = startSimulationPlayback(playback, 999999, totalMs);
    expect(afterStart.isRunning).toBe(false);
    expect(afterStart.hasArrived).toBe(true);
    expect(afterStart.elapsedMs).toBe(totalMs);

    const afterPause = pauseSimulationPlayback(playback, 999999, totalMs);
    expect(afterPause.isRunning).toBe(false);
    expect(afterPause.hasArrived).toBe(true);

    // Even if paused right at or past totalMs during a click, it resolves cleanly to arrived
    const runningPastEnd = startSimulationPlayback(createSimulationPlaybackState(), 0, totalMs);
    const pausedPastEnd = pauseSimulationPlayback(runningPastEnd, totalMs + 500, totalMs);
    expect(pausedPastEnd.isRunning).toBe(false);
    expect(pausedPastEnd.hasArrived).toBe(true);
    expect(pausedPastEnd.elapsedMs).toBe(totalMs);
  });

  test("curved routes & direction: animates along turns and updates bike heading across corners", () => {
    const encoded = encodePolyline(LEG2_CURVED);
    const decoded = decodeEncodedPolyline(encoded);
    expect(decoded).toHaveLength(3);

    const measured = measurePathDistances(decoded);

    const beforeTurn = interpolateAlongPath(measured, 0.25);
    expect(beforeTurn.heading).toBeCloseTo(90, 0);

    const atTurn = interpolateAlongPath(measured, 0.5);
    expect(atTurn.position.lat).toBeCloseTo(26.910, 2);
    expect(atTurn.position.lng).toBeCloseTo(75.810, 2);
    expect(Math.abs(atTurn.position.lat - 26.915)).toBeGreaterThan(0.003);

    const afterTurn = interpolateAlongPath(measured, 0.75);
    const northDelta = Math.min(afterTurn.heading, 360 - afterTurn.heading);
    expect(northDelta).toBeLessThan(5);
  });

  test("extractDirectionsPath merges step geometry from Google DirectionsResult", () => {
    const directionsResult = {
      routes: [
        {
          legs: [
            {
              steps: [
                { polyline: { points: encodePolyline(LEG1_CURVED.slice(0, 2)) } },
                { polyline: { points: encodePolyline(LEG1_CURVED.slice(1)) } },
              ],
            },
          ],
        },
      ],
    };
    const pts = extractDirectionsPath(directionsResult);
    expect(pts).toHaveLength(3);
    expect(pts[1].lat).toBeCloseTo(LEG1_CURVED[1].lat, 4);
    expect(pts[1].lng).toBeCloseTo(LEG1_CURVED[1].lng, 4);
  });

  test("phase transitions & return legs: follows forward and return road routes and stops at endpoint", () => {
    const route = buildSimulatedGuestRoute({
      leg1Route: { polyline: encodePolyline(LEG1_CURVED) },
      leg2Route: { polyline: encodePolyline(LEG2_CURVED) },
      routePhase: "pickup",
      isReturn: false,
      hasSeller: true,
      hasCustomer: true,
    });
    expect(route.segments.map((s) => s.leg)).toEqual([
      "to_seller",
      "at_seller",
      "to_customer",
    ]);

    const [leg1Seg, atSellerSeg, leg2Seg] = route.segments;

    expect(getSimulatedGuestRiderState(route, leg1Seg.startMs + leg1Seg.durationMs * 0.2).heading).toBeCloseTo(90, 0);
    const leg1Late = getSimulatedGuestRiderState(route, leg1Seg.startMs + leg1Seg.durationMs * 0.8);
    expect(Math.min(leg1Late.heading, 360 - leg1Late.heading)).toBeLessThan(5);

    const pauseAtSeller = getSimulatedGuestRiderState(route, atSellerSeg.startMs + 500);
    expect(pauseAtSeller.leg).toBe("at_seller");
    expect(pauseAtSeller.hasArrived).toBe(false);

    expect(getSimulatedGuestRiderState(route, leg2Seg.startMs + leg2Seg.durationMs * 0.2).heading).toBeCloseTo(90, 0);
    const finalState = getSimulatedGuestRiderState(route, route.totalDurationMs);
    expect(finalState.leg).toBe("arrived");
    expect(finalState.hasArrived).toBe(true);

    // Return leg follows South (~180°) then West (~270°) back to seller and stops at seller
    const returnRoute = buildSimulatedGuestRoute({
      leg1Route: { points: LEG1_CURVED },
      leg2Route: { points: RETURN_TO_SELLER_CURVED },
      routePhase: "pickup",
      isReturn: true,
      hasSeller: true,
      hasCustomer: true,
    });
    const retSeg = returnRoute.segments[0];
    expect(getSimulatedGuestRiderState(returnRoute, retSeg.startMs + retSeg.durationMs * 0.25).heading).toBeCloseTo(180, 0);
    expect(getSimulatedGuestRiderState(returnRoute, retSeg.startMs + retSeg.durationMs * 0.75).heading).toBeCloseTo(270, 0);
    const retArrived = getSimulatedGuestRiderState(returnRoute, returnRoute.totalDurationMs + 5000);
    expect(retArrived.hasArrived).toBe(true);
    expect(retArrived.position.lat).toBeCloseTo(RETURN_TO_SELLER_CURVED[2].lat, 5);
    expect(retArrived.position.lng).toBeCloseTo(RETURN_TO_SELLER_CURVED[2].lng, 5);
  });

  test("routing failure: never falls back to straight-line motion when a required route is unavailable", async () => {
    expect(
      buildSimulatedGuestRoute({
        leg1Route: null,
        leg2Route: { points: LEG2_CURVED },
        routePhase: "pickup",
        hasSeller: true,
        hasCustomer: true,
      }),
    ).toBeNull();

    expect(
      buildSimulatedGuestRoute({
        leg1Route: { points: LEG1_CURVED },
        leg2Route: { polyline: null, degraded: true },
        routePhase: "delivery",
        hasSeller: true,
        hasCustomer: true,
      }),
    ).toBeNull();

    const failed = await fetchDrivableLegRoute({
      origin: LEG1_CURVED[0],
      destination: LEG1_CURVED[2],
      phase: "pickup",
      fetchBackendRoute: async () => {
        throw new Error("network error");
      },
      directionsService: {
        route: (_req, cb) => cb(null, "ZERO_RESULTS"),
      },
      routesApiKey: "test-key",
      fetchFn: async () => ({ ok: false, status: 403 }),
    });
    expect(failed).toBeNull();

    // Falls back to Routes API v2 when backend & legacy DirectionsService fail
    const fromRoutesV2 = await fetchDrivableLegRoute({
      origin: LEG1_CURVED[0],
      destination: LEG1_CURVED[2],
      phase: "pickup",
      fetchBackendRoute: async () => ({ data: { result: { polyline: null, degraded: true } } }),
      directionsService: {
        route: (_req, cb) => cb(null, "REQUEST_DENIED"),
      },
      routesApiKey: "test-key",
      fetchFn: async () => ({
        ok: true,
        json: async () => ({
          routes: [
            {
              distanceMeters: 2200,
              duration: "320s",
              polyline: { encodedPolyline: encodePolyline(LEG1_CURVED) },
            },
          ],
        }),
      }),
    });
    expect(fromRoutesV2?.source).toBe("routes_v2");
    expect(fromRoutesV2?.points).toHaveLength(3);
    expect(fromRoutesV2?.duration).toBe(320);
  });

  test("LiveTrackingMap guards arrival stop, Start/Pause controls, rotated bike marker, simulated label, and real-rider isolation", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/modules/customer/components/order/LiveTrackingMap.jsx"),
      "utf8",
    );
    expect(src).toContain('aria-label="Start simulation"');
    expect(src).toContain('aria-label="Pause simulation"');
    expect(src).toContain("syncSimulationPlayback");
    expect(src).toContain("simPlayback.hasArrived");
    expect(src).toContain("buildRotatedBikeIconUrl");
    expect(src).toContain("Simulated road route unavailable");
    expect(src).toContain("Simulated tracking (not live GPS)");
    expect(src).toContain("!isSimulatedGuestMode && riderLocation && hasValidLatLng(activeTargetLocation)");
    // Rider details card keeps call & chat controls, without email icon/action
    expect(src).toContain("<Phone size={14} />");
    expect(src).toContain("<MessageSquare size={14} />");
    expect(src).not.toContain("mailto:");
    expect(src).not.toContain("Email courier");
    expect(src).not.toContain("<Mail");
  });

  test("GuestNavigationMap and GuestDeliveryPage include Start/Stop simulation and customer messaging", () => {
    const mapSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/modules/guestDelivery/components/GuestNavigationMap.jsx"),
      "utf8",
    );
    expect(mapSrc).toContain('aria-label="Start simulation"');
    expect(mapSrc).toContain('aria-label="Stop simulation"');
    expect(mapSrc).toContain("Simulated tracking (not live GPS)");
    expect(mapSrc).toContain("buildRotatedBikeIconUrl");
    expect(mapSrc).toContain("syncSimulationPlayback");
    expect(mapSrc).not.toContain("updateLocation");

    const pageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/modules/guestDelivery/pages/GuestDeliveryPage.jsx"),
      "utf8",
    );
    expect(pageSrc).toContain("OrderDeliveryChatModal");
    expect(pageSrc).toContain("getGuestOrderSocket");
    expect(pageSrc).toContain("guestDeliveryApi.getChat()");
    expect(pageSrc).toContain("guestDeliveryApi.sendChat");
    expect(pageSrc).toContain("order:chat:message");
  });
});
