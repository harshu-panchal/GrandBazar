import Store from "../models/store.js";
import { calculateDistance } from "../utils/helper.js";
import { buildKey, getOrSet, getTTL } from "./cacheService.js";
import { getOwnerIdsWithOperationalBusinessModel } from "./sellerBusinessModelService.js";

const MAX_SELLER_SEARCH_DISTANCE_M = 100000;

export function parseCustomerCoordinates(query = {}) {
  const lat = Number(query.lat);
  const lng = Number(query.lng);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { valid: false, lat: null, lng: null };
  }

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { valid: false, lat: null, lng: null };
  }

  return { valid: true, lat, lng };
}

function buildNearbySellersKey(lat, lng, includeClosed) {
  const rLat = Number(lat).toFixed(4);
  const rLng = Number(lng).toFixed(4);
  const suffix = includeClosed ? ":all" : ":open";
  return buildKey("stores", "nearbyWithDistance", `${rLat}:${rLng}${suffix}`);
}

/**
 * Nearby approved stores within service radius, with distanceKm from customer.
 * `includeClosed` keeps temporarily-closed stores in the result — used by the
 * Stores directory page, where customers should still be able to find and
 * favorite a store that's closed right now. Product listings (Home, offer
 * sections) want the default (false) so a closed store's products don't
 * surface where a customer could try to buy them.
 * @returns {Promise<Array<{ id: string, distanceKm: number }>>}
 */
export async function getNearbySellersWithDistanceForCustomer(lat, lng, { includeClosed = false } = {}) {
  // shortcut: business-model/subscription filter is cached with the nearby list (5 min), so a lapsed subscription hides after <=5 min; upgrade with explicit invalidation on subscription change.
  const fetchFn = async () => {
    const stores = await Store.find({
      isActive: true,
      isVerified: true,
      applicationStatus: "approved",
      ...(includeClosed ? {} : { isOpen: { $ne: false } }),
      location: {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [lng, lat],
          },
          $maxDistance: MAX_SELLER_SEARCH_DISTANCE_M,
        },
      },
    })
      .select("_id ownerId location serviceRadius")
      .lean();

    const candidates = stores
      .map((store) => {
        const coords = store?.location?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) return null;
        const [storeLng, storeLat] = coords;
        if (!Number.isFinite(storeLat) || !Number.isFinite(storeLng)) {
          return null;
        }
        const distanceKm = calculateDistance(lat, lng, storeLat, storeLng);
        if (distanceKm > (store.serviceRadius || 5)) return null;
        return {
          id: String(store._id),
          ownerId: String(store.ownerId || ""),
          distanceKm: Math.round(distanceKm * 10) / 10,
        };
      })
      .filter(Boolean);

    // ownerId comes with the geo query, so no extra Store lookup is needed for the business-model check.
    const operationalOwnerIds = await getOwnerIdsWithOperationalBusinessModel(
      candidates.map((entry) => entry.ownerId),
    );
    return candidates
      .filter((entry) => operationalOwnerIds.has(entry.ownerId))
      .map(({ id, distanceKm }) => ({ id, distanceKm }));
  };

  return getOrSet(
    buildNearbySellersKey(lat, lng, includeClosed),
    fetchFn,
    getTTL("nearbySellers"),
  );
}

export async function getNearbySellerIdsForCustomer(lat, lng, options) {
  const nearby = await getNearbySellersWithDistanceForCustomer(lat, lng, options);
  return nearby.map((entry) => entry.id);
}

export async function getNearbySellerDistanceMapForCustomer(lat, lng, options) {
  const nearby = await getNearbySellersWithDistanceForCustomer(lat, lng, options);
  return new Map(nearby.map((entry) => [entry.id, entry.distanceKm]));
}
