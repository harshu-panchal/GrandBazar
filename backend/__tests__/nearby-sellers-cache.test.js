import { jest } from "@jest/globals";

// Three stores around one customer point:
//  A: inside its service radius, owner operational -> visible
//  B: outside its service radius -> hidden
//  C: inside radius but owner not operational -> hidden by the business-model filter
const stores = [
  { _id: "aaaaaaaaaaaaaaaaaaaaaaaa", ownerId: "owner-a", location: { coordinates: [77.5946, 12.9716] }, serviceRadius: 5 },
  { _id: "bbbbbbbbbbbbbbbbbbbbbbbb", ownerId: "owner-b", location: { coordinates: [77.9, 12.9] }, serviceRadius: 5 },
  { _id: "cccccccccccccccccccccccc", ownerId: "owner-c", location: { coordinates: [77.5950, 12.9720] }, serviceRadius: 5 },
];

const storeFind = jest.fn(() => ({ select: () => ({ lean: async () => stores }) }));
const filterByBusinessModel = jest.fn(async (ownerIds) => new Set(ownerIds.filter((id) => id !== "owner-c")));
const cacheStore = new Map();
const getOrSet = jest.fn(async (key, fetchFn) => {
  if (cacheStore.has(key)) return cacheStore.get(key);
  const value = await fetchFn();
  cacheStore.set(key, value);
  return value;
});

jest.unstable_mockModule("../app/models/store.js", () => ({ default: { find: storeFind } }));
jest.unstable_mockModule("../app/services/sellerBusinessModelService.js", () => ({
  getOwnerIdsWithOperationalBusinessModel: filterByBusinessModel,
}));
jest.unstable_mockModule("../app/services/cacheService.js", () => ({
  buildKey: (...parts) => parts.filter(Boolean).join(":"),
  getOrSet,
  getTTL: () => 300,
}));

const { getNearbySellersWithDistanceForCustomer } = await import(
  "../app/services/customerVisibilityService.js"
);

test("only in-radius, business-model-allowed stores are returned, with distance", async () => {
  const result = await getNearbySellersWithDistanceForCustomer(12.9716, 77.5946);
  expect(result.map((r) => r.id)).toEqual(["aaaaaaaaaaaaaaaaaaaaaaaa"]);
  expect(typeof result[0].distanceKm).toBe("number");
  expect(Object.keys(result[0]).sort()).toEqual(["distanceKm", "id"]);
});

test("cache hit does not re-run the business-model lookup", async () => {
  filterByBusinessModel.mockClear();
  await getNearbySellersWithDistanceForCustomer(12.9716, 77.5946);
  expect(filterByBusinessModel).not.toHaveBeenCalled();
});
