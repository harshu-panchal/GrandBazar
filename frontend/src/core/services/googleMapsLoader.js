/**
 * Singleton Google Maps loader to prevent multiple map loads
 * and reduce Google Maps API costs
 */

import { instrumentGoogleMaps, trackMapsUsage } from "./mapsUsageTracker";

let mapsLoadPromise = null;
let isLoaded = false;

/** Shared @react-google-maps/api loader options — must be identical across every useJsApiLoader call */
export const GOOGLE_MAPS_SCRIPT_ID = "google-map-script";
export const GOOGLE_MAPS_LIBRARIES = Object.freeze(["places", "geometry"]);

export function getGoogleMapsJsApiLoaderOptions(apiKey) {
  // Every useJsApiLoader caller builds its options here on each render, including the render where
  // isLoaded flips true — before any <GoogleMap> mounts — so usage counting is installed in time.
  instrumentGoogleMaps();
  return {
    id: GOOGLE_MAPS_SCRIPT_ID,
    googleMapsApiKey:
      apiKey ||
      import.meta.env.VITE_GOOGLE_MAPS_API_KEY ||
      "",
    libraries: GOOGLE_MAPS_LIBRARIES,
  };
}

const ensurePlacesLibrary = async () => {
  if (!window.google?.maps) return;
  if (!window.google.maps.places && typeof window.google.maps.importLibrary === "function") {
    try {
      await window.google.maps.importLibrary("places");
    } catch {
      // ignore; caller can decide fallback behavior
    }
  }
  instrumentGoogleMaps();
};

export const loadGoogleMaps = (apiKey) => {
  // Return existing promise if already loading
  if (mapsLoadPromise) {
    return mapsLoadPromise.then(async (maps) => {
      await ensurePlacesLibrary();
      return maps;
    });
  }

  // Return resolved promise if already loaded
  if (isLoaded && window.google?.maps) {
    return Promise.resolve(window.google.maps).then(async (maps) => {
      await ensurePlacesLibrary();
      return maps;
    });
  }

  // Create new load promise
  mapsLoadPromise = new Promise((resolve, reject) => {
    // Check if already loaded by another script
    if (window.google?.maps) {
      isLoaded = true;
      resolve(window.google.maps);
      return;
    }

    // Create script element
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=geometry,places`;
    script.async = true;
    script.defer = true;

    script.onload = async () => {
      isLoaded = true;
      await ensurePlacesLibrary();
      resolve(window.google.maps);
    };

    script.onerror = () => {
      mapsLoadPromise = null; // Reset so it can be retried
      reject(new Error("Failed to load Google Maps"));
    };

    document.head.appendChild(script);
  });

  return mapsLoadPromise;
};

export const isGoogleMapsLoaded = () => {
  return isLoaded && window.google?.maps;
};

const getDefaultKey = (apiKey) =>
  apiKey || import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "";

// Places API (New) and Geocoding API v4 work on new Google Cloud projects where legacy v3 endpoints are blocked.
export async function autocompletePlaces({ input, lat, lng, sessionToken, apiKey } = {}) {
  const key = getDefaultKey(apiKey);
  if (!key) throw new Error("Google Maps API key is missing");

  const body = {
    input,
    includedPrimaryTypes: ["geocode"],
    includedRegionCodes: ["in"],
    languageCode: "en",
  };
  if (sessionToken) body.sessionToken = sessionToken;
  const latN = Number(lat);
  const lngN = Number(lng);
  if (Number.isFinite(latN) && Number.isFinite(lngN)) {
    body.locationBias = { circle: { center: { latitude: latN, longitude: lngN }, radius: 30000 } };
  }

  trackMapsUsage("places_autocomplete");
  const resp = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error?.message || "Google search is temporarily unavailable");
  }

  return (data.suggestions || [])
    .map((s) => s.placePrediction)
    .filter((p) => p?.placeId)
    .map((p) => ({
      place_id: p.placeId,
      description: p.text?.text || "",
      structured_formatting: {
        main_text: p.structuredFormat?.mainText?.text || p.text?.text || "",
        secondary_text: p.structuredFormat?.secondaryText?.text || "",
      },
    }));
}

export async function geocodePlaceIdV4(placeId, apiKey) {
  const key = getDefaultKey(apiKey);
  if (!key) throw new Error("Google Maps API key is missing");

  trackMapsUsage("geocode_rest");
  const params = new URLSearchParams({ key, languageCode: "en" });
  const resp = await fetch(
    `https://geocode.googleapis.com/v4/geocode/places/${encodeURIComponent(placeId)}?${params.toString()}`,
  );
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error?.message || "Could not resolve selected location");
  }
  const result = data?.location ? data : data?.results?.[0];
  if (!result?.location) throw new Error("Location coordinates not available");
  return result;
}

export async function reverseGeocodeV4(latitude, longitude, apiKey) {
  const key = getDefaultKey(apiKey);
  if (!key) return null;

  trackMapsUsage("geocode_rest");
  const params = new URLSearchParams({ key, languageCode: "en" });
  const resp = await fetch(
    `https://geocode.googleapis.com/v4/geocode/location/${Number(latitude)},${Number(longitude)}?${params.toString()}`,
  );
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error?.message || "Failed to fetch address from Google Maps");
  }
  if (!data.results || data.results.length === 0) {
    throw new Error(data?.error?.message || "No address found for current location");
  }
  return data.results[0];
}
