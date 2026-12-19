import { resolveApiBaseUrl } from '@core/api/resolveApiBaseUrl';

// Counts Google Maps calls made directly by this browser tab (map loads, Places, JS Geocoder,
// Directions) and reports them to the backend for the admin System Health page.
const FLUSH_MS = 30000;
const counts = {};
const tracked = new WeakSet();
let timer = null;

export function trackMapsUsage(api, n = 1) {
  counts[api] = (counts[api] || 0) + n;
  if (!timer) timer = setTimeout(flushMapsUsage, FLUSH_MS);
}

export function flushMapsUsage() {
  clearTimeout(timer);
  timer = null;
  const payload = { ...counts };
  if (!Object.keys(payload).length) return;
  Object.keys(counts).forEach((k) => delete counts[k]);
  try {
    // text/plain + keepalive: no CORS preflight, and it still sends while the tab closes.
    fetch(`${resolveApiBaseUrl()}/maps/usage`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ counts: payload }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // reporting is best-effort; never break the map
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushMapsUsage();
  });
}

function wrapMethod(proto, name, api) {
  const fn = proto?.[name];
  if (typeof fn !== 'function' || tracked.has(fn)) return;
  const wrapped = function trackedMapsMethod(...args) {
    trackMapsUsage(api);
    return fn.apply(this, args);
  };
  tracked.add(wrapped);
  try { proto[name] = wrapped; } catch { /* read-only in this Maps version */ }
}

function wrapConstructor(ns, name, api) {
  const Ctor = ns?.[name];
  if (typeof Ctor !== 'function' || tracked.has(Ctor)) return;
  const proxy = new Proxy(Ctor, {
    construct(target, args, newTarget) {
      trackMapsUsage(api);
      return Reflect.construct(target, args, newTarget);
    },
  });
  tracked.add(proxy);
  try { ns[name] = proxy; } catch { /* read-only in this Maps version */ }
}

/** Idempotent: wraps whatever parts of window.google.maps are loaded so far. */
export function instrumentGoogleMaps() {
  const maps = typeof window !== 'undefined' ? window.google?.maps : null;
  if (!maps) return;
  wrapConstructor(maps, 'Map', 'map_load');
  wrapMethod(maps.Geocoder?.prototype, 'geocode', 'geocode');
  wrapMethod(maps.DirectionsService?.prototype, 'route', 'directions');
  wrapMethod(maps.DistanceMatrixService?.prototype, 'getDistanceMatrix', 'distance_matrix');
  const places = maps.places;
  if (!places) return;
  wrapMethod(places.AutocompleteService?.prototype, 'getPlacePredictions', 'places_autocomplete');
  wrapMethod(places.AutocompleteService?.prototype, 'getQueryPredictions', 'places_autocomplete');
  wrapConstructor(places, 'Autocomplete', 'places_autocomplete_widget');
  wrapMethod(places.PlacesService?.prototype, 'getDetails', 'places_details');
  ['nearbySearch', 'textSearch', 'findPlaceFromQuery'].forEach((m) => wrapMethod(places.PlacesService?.prototype, m, 'places_search'));
}
