import { jest } from '@jest/globals';

jest.unstable_mockModule('@core/api/resolveApiBaseUrl', () => ({ resolveApiBaseUrl: () => 'http://api.test/api' }), { virtual: true });
globalThis.fetch = jest.fn(() => Promise.resolve({}));

class FakeMap { constructor(el) { this.el = el; } }
class FakeGeocoder { geocode(req) { return `geo:${req.address}`; } }
class FakeAutocompleteService { getPlacePredictions() { return 'preds'; } }
globalThis.window = { google: { maps: { Map: FakeMap, Geocoder: FakeGeocoder, places: { AutocompleteService: FakeAutocompleteService } } } };

const { instrumentGoogleMaps, flushMapsUsage } = await import('../core/services/mapsUsageTracker.js');

test('counts map loads and API calls once, even if instrumented repeatedly', () => {
  instrumentGoogleMaps();
  instrumentGoogleMaps(); // idempotent: must not double-wrap
  const { maps } = window.google;
  const m = new maps.Map('div');
  expect(m).toBeInstanceOf(FakeMap);
  expect(m).toBeInstanceOf(maps.Map);
  expect(new maps.Geocoder().geocode({ address: 'x' })).toBe('geo:x');
  new maps.places.AutocompleteService().getPlacePredictions();
  new maps.places.AutocompleteService().getPlacePredictions();

  flushMapsUsage();
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('http://api.test/api/maps/usage');
  expect(init.headers['Content-Type']).toBe('text/plain');
  expect(JSON.parse(init.body)).toEqual({ counts: { map_load: 1, geocode: 1, places_autocomplete: 2 } });

  flushMapsUsage(); // nothing new: no request
  expect(fetch).toHaveBeenCalledTimes(1);
});
