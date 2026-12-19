import React, { useState, useCallback, useEffect, useRef } from "react";
import {
  GoogleMap,
  useJsApiLoader,
  Marker,
} from "@react-google-maps/api";
import { Search, MapPin, Navigation, Loader2 } from "lucide-react";
import Modal from "./ui/Modal";
import Button from "./ui/Button";
import AddressAutocompleteInput from "./AddressAutocompleteInput";
import {
  getGoogleMapsJsApiLoaderOptions,
  reverseGeocodeV4,
} from "@/core/services/googleMapsLoader";

const mapContainerStyle = {
  width: "100%",
  height: "340px",
};

const defaultCenter = {
  lat: 20.5937, // India center
  lng: 78.9629,
};

const ADDRESS_COMPONENT_PRIORITY = {
  locality: [
    "sublocality_level_1",
    "sublocality",
    "neighborhood",
    "locality",
    "administrative_area_level_3",
  ],
  city: [
    "locality",
    "administrative_area_level_3",
    "administrative_area_level_2",
  ],
  state: ["administrative_area_level_1"],
  pincode: ["postal_code"],
};

const getAddressComponent = (components = [], types = []) => {
  const match = components.find((component) =>
    types.some((type) => component.types?.includes(type)),
  );
  return match?.longText || "";
};

const extractAddressDetails = (result) => {
  const components = result?.addressComponents || [];
  const locality =
    getAddressComponent(components, ADDRESS_COMPONENT_PRIORITY.locality) || "";
  const city =
    getAddressComponent(components, ADDRESS_COMPONENT_PRIORITY.city) || "";
  const state =
    getAddressComponent(components, ADDRESS_COMPONENT_PRIORITY.state) || "";
  const pincode =
    getAddressComponent(components, ADDRESS_COMPONENT_PRIORITY.pincode) || "";

  return {
    locality,
    city,
    state,
    pincode,
  };
};

const MapPicker = ({
  isOpen,
  onClose,
  onConfirm,
  initialLocation = null,
  initialRadius = 5,
  maxRadius = 50,
  preferCurrentLocationOnOpen = false,
  showRadius = true,
  title = "Select Shop Location",
  searchPlaceholder = "Search for your shop area...",
}) => {
  const [center, setCenter] = useState(initialLocation || defaultCenter);
  const [marker, setMarker] = useState(initialLocation);
  const [radius, setRadius] = useState(initialRadius);
  const [address, setAddress] = useState("");
  const [isGeocoding, setIsGeocoding] = useState(false);
  const mapRef = useRef(null);
  const circleRef = useRef(null);

  const clearCircleOverlay = useCallback(() => {
    if (circleRef.current) {
      circleRef.current.setMap(null);
      circleRef.current = null;
    }
  }, []);

  const handleMapLoad = useCallback((mapInstance) => {
    mapRef.current = mapInstance;
  }, []);

  const { isLoaded, loadError } = useJsApiLoader(
    getGoogleMapsJsApiLoaderOptions(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ""),
  );

  useEffect(() => {
    if (initialLocation) {
      setCenter(initialLocation);
      setMarker(initialLocation);
    }
  }, [initialLocation]);

  useEffect(() => {
    if (!isOpen) return;

    setRadius(initialRadius);

    if (preferCurrentLocationOnOpen) {
      getCurrentLocation({ silent: true, fallbackToInitial: true });
      return;
    }

    if (initialLocation) {
      setCenter(initialLocation);
      setMarker(initialLocation);
    } else {
      setCenter(defaultCenter);
      setMarker(null);
    }
  }, [isOpen, initialLocation, initialRadius, preferCurrentLocationOnOpen]);

  const onMapClick = useCallback((e) => {
    clearCircleOverlay();
    const newPos = {
      lat: e.latLng.lat(),
      lng: e.latLng.lng(),
    };
    setMarker(newPos);
  }, [clearCircleOverlay]);

  const onMarkerDragEnd = useCallback((e) => {
    clearCircleOverlay();
    const newPos = {
      lat: e.latLng.lat(),
      lng: e.latLng.lng(),
    };
    setMarker(newPos);
  }, [clearCircleOverlay]);

  const handlePlaceSelect = ({ lat, lng, formattedAddress }) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    clearCircleOverlay();
    const newPos = { lat, lng };
    setCenter(newPos);
    setMarker(newPos);
    setAddress(formattedAddress || "");
  };

  const getCurrentLocation = ({
    silent = false,
    fallbackToInitial = false,
  } = {}) => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          clearCircleOverlay();
          const newPos = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          };
          setCenter(newPos);
          setMarker(newPos);
        },
        () => {
          if (fallbackToInitial && initialLocation) {
            setCenter(initialLocation);
            setMarker(initialLocation);
            return;
          }

          if (!silent) {
            alert("Unable to retrieve your location. Please select manually.");
          }
        },
      );
      return;
    }

    if (fallbackToInitial && initialLocation) {
      setCenter(initialLocation);
      setMarker(initialLocation);
      return;
    }

    if (!silent) {
      alert("Unable to retrieve your location. Please select manually.");
    }
  };

  useEffect(() => {
    return () => {
      clearCircleOverlay();
      mapRef.current = null;
    };
  }, [clearCircleOverlay]);

  useEffect(() => {
    if (!isLoaded || !mapRef.current || !window.google?.maps) {
      return;
    }

    clearCircleOverlay();

    if (!marker || !showRadius) {
      return;
    }

    circleRef.current = new window.google.maps.Circle({
      map: mapRef.current,
      center: marker,
      radius: radius * 1000,
      fillColor: "var(--primary)",
      fillOpacity: 0.1,
      strokeColor: "var(--primary)",
      strokeOpacity: 0.5,
      strokeWeight: 2,
      clickable: false,
      editable: false,
      zIndex: 1,
    });

    return () => {
      clearCircleOverlay();
    };
  }, [isLoaded, marker, radius, showRadius, clearCircleOverlay]);

  const handleConfirm = async () => {
    if (!marker) {
      alert("Please select a location on the map.");
      return;
    }

    setIsGeocoding(true);
    try {
      // Reverse geocode only on confirmation to save costs
      const result = await reverseGeocodeV4(marker.lat, marker.lng);
      if (!result) throw new Error("Google Maps API key is missing");

      onConfirm({
        ...marker,
        radius,
        address: result.formattedAddress,
        ...extractAddressDetails(result),
      });
      onClose();
    } catch (error) {
      console.error("Geocoding failed:", error);
      // Fallback: confirm without address
      onConfirm({
        ...marker,
        radius,
        address: address || "Custom Location",
      });
      onClose();
    } finally {
      setIsGeocoding(false);
    }
  };

  if (loadError) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} title="Select Location">
        <div className="p-8 text-center text-red-500">
          Failed to load Google Maps. Please check your API key and connection.
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="md"
      footer={
        <div className="flex flex-wrap justify-between gap-2 w-full items-center">
          <div className="text-sm text-gray-500 min-w-0 truncate">
            {marker
              ? `${marker.lat.toFixed(4)}, ${marker.lng.toFixed(4)}`
              : "No location selected"}
          </div>
          <div className="flex gap-2 shrink-0 ml-auto">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={handleConfirm} disabled={!marker || isGeocoding}>
              {isGeocoding ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : null}
              Confirm Location
            </Button>
          </div>
        </div>
      }>
      <div className="space-y-4">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4 z-10 pointer-events-none" />
            <AddressAutocompleteInput
              value={address}
              onChange={setAddress}
              onSelect={handlePlaceSelect}
              biasLocation={marker || center}
              placeholder={searchPlaceholder}
              className="pl-10 h-8 text-xs"
            />
          </div>
          <Button
            variant="outline"
            size="icon"
            onClick={getCurrentLocation}
            title="Use current location">
            <Navigation className="w-4 h-4" />
          </Button>
        </div>

        <div className="rounded-xl overflow-hidden border border-gray-200 shadow-inner relative">
          {!isLoaded ? (
            <div className="h-[340px] flex items-center justify-center bg-gray-50">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
          ) : (
            <GoogleMap
              onLoad={handleMapLoad}
              mapContainerStyle={mapContainerStyle}
              center={center}
              zoom={15}
              onClick={onMapClick}
              options={{
                disableDefaultUI: true,
                zoomControl: true,
                streetViewControl: false,
                mapTypeControl: false,
                fullscreenControl: false,
              }}>
              {marker && (
                <Marker
                  key={`${marker.lat.toFixed(6)}-${marker.lng.toFixed(6)}`}
                  position={marker}
                  draggable={true}
                  onDragEnd={onMarkerDragEnd}
                  animation={window.google.maps.Animation.DROP}
                />
              )}
            </GoogleMap>
          )}
        </div>

        {showRadius && (
        <div className="bg-gray-50 p-4 rounded-lg space-y-3">
          <div className="flex justify-between items-center">
            <label className="text-sm font-medium text-gray-700">
              Service Radius (km)
            </label>
            <span className="text-sm font-bold text-primary">{radius} km</span>
          </div>
          <input
            type="range"
            min="1"
            max={maxRadius}
            step="1"
            value={radius}
            onChange={(e) => setRadius(Number(e.target.value))}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-primary"
          />
          <div className="flex justify-between text-[10px] text-gray-400">
            <span>1 km</span>
            <span>{maxRadius} km</span>
          </div>
          <p className="text-xs text-gray-500 flex items-start gap-1">
            <MapPin className="w-3 h-3 mt-0.5 flex-shrink-0" />
            Customers within this radius from your shop will be able to see and
            order from you.
          </p>
        </div>
        )}
      </div>
    </Modal>
  );
};

export default MapPicker;

