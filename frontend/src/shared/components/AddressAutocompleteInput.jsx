import React, { useCallback, useEffect, useRef, useState } from "react";
import { MapPin, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { autocompletePlaces, geocodePlaceIdV4 } from "@/core/services/googleMapsLoader";

const MIN_QUERY_LENGTH = 4;
const SEARCH_DEBOUNCE_MS = 350;
const MAX_SUGGESTIONS = 5;

const getComponent = (components, types) =>
  components?.find((c) => types.every((t) => c.types.includes(t)))?.longText;

/**
 * Google Places-backed address input. Lets the address field suggest real,
 * geocodable addresses while typing instead of accepting arbitrary free
 * text — selecting a suggestion always writes back Google's own
 * formatted_address (plus city/state/pincode/coords) rather than whatever
 * partial text the user had typed, so only a verified address string is
 * ever saved.
 */
const AddressAutocompleteInput = ({
  id,
  value,
  onChange,
  onSelect,
  placeholder = "Start typing your address...",
  biasLocation = null,
  className,
}) => {
  const [predictions, setPredictions] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState("");

  const sessionTokenRef = useRef(null);
  const latestRequestRef = useRef(0);
  const containerRef = useRef(null);

  const getSessionToken = useCallback(() => {
    if (!sessionTokenRef.current) {
      sessionTokenRef.current =
        globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    }
    return sessionTokenRef.current;
  }, []);

  useEffect(() => {
    const query = (value || "").trim();
    if (!isOpen || query.length < MIN_QUERY_LENGTH) {
      setPredictions([]);
      setIsSearching(false);
      return undefined;
    }

    const timer = setTimeout(async () => {
      const requestId = latestRequestRef.current + 1;
      latestRequestRef.current = requestId;
      setIsSearching(true);
      setError("");

      try {
        const results = await autocompletePlaces({
          input: query,
          lat: biasLocation?.lat,
          lng: biasLocation?.lng,
          sessionToken: getSessionToken(),
        });
        if (requestId !== latestRequestRef.current) return;
        setPredictions(results.slice(0, MAX_SUGGESTIONS));
      } catch (err) {
        if (requestId !== latestRequestRef.current) return;
        setPredictions([]);
        setError(err?.message || "Address search is temporarily unavailable");
      } finally {
        if (requestId === latestRequestRef.current) setIsSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [value, isOpen, getSessionToken, biasLocation?.lat, biasLocation?.lng]);

  // Close the suggestion list on outside click.
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [isOpen]);

  const handleSelectPrediction = async (prediction) => {
    if (!prediction?.place_id) return;

    try {
      const result = await geocodePlaceIdV4(prediction.place_id);
      const loc = result.location;
      const components = result.addressComponents || [];
      const formattedAddress = result.formattedAddress || prediction.description;

      onChange?.(formattedAddress);
      onSelect?.({
        formattedAddress,
        lat: loc ? loc.latitude : null,
        lng: loc ? loc.longitude : null,
        city: getComponent(components, ["locality"]) || getComponent(components, ["administrative_area_level_2"]) || "",
        state: getComponent(components, ["administrative_area_level_1"]) || "",
        pincode: getComponent(components, ["postal_code"]) || "",
      });

      setPredictions([]);
      setIsOpen(false);
      sessionTokenRef.current = null;
    } catch (err) {
      setError(err?.message || "Could not resolve selected address");
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <Input
        id={id}
        value={value}
        onChange={(e) => {
          onChange?.(e.target.value);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        placeholder={placeholder}
        autoComplete="off"
        className={className}
      />
      {isOpen && (isSearching || predictions.length > 0 || error) && (
        <div className="absolute z-50 mt-1 w-full rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
          {isSearching && (
            <div className="flex items-center gap-2 px-3 py-2 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching...
            </div>
          )}
          {!isSearching && error && (
            <div className="px-3 py-2 text-xs text-red-500">{error}</div>
          )}
          {!isSearching &&
            predictions.map((prediction) => (
              <button
                type="button"
                key={prediction.place_id}
                onClick={() => handleSelectPrediction(prediction)}
                className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50 border-b border-slate-50 last:border-b-0"
              >
                <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0 text-slate-400" />
                <span className="text-slate-700 leading-snug">{prediction.description}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
};

export default AddressAutocompleteInput;
