import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { importLibrary } from '@googlemaps/js-api-loader';
import { MapPin, CheckCircle2, Crosshair, Loader2 } from 'lucide-react';
import {
  geocodeKenyanHierarchy,
  GeocodedLocation
} from '../utils/kenyaGeocoding';

// Map move request from the form (e.g. lister picked an estate). Moves the
// view only; it never places or removes the building pin.
export interface PickerMapFocus {
  lat: number;
  lng: number;
  zoom: number;
  key: number;
  areaKey?: string;
}

// Pin request from the form (e.g. "I'm at the property" button).
export interface PickerPinRequest {
  lat: number;
  lng: number;
  key: number;
}

// Same key the form builds, so the map knows an area change was already
// handled by a focus request and does not jump a second time.
export const locationAreaKey = (
  county?: string,
  subCounty?: string,
  ward?: string
) => [county || '', subCounty || '', ward || ''].join('|');

const KENYA_CENTRE = { lat: 0.0236, lng: 37.9062 };

interface PropertyLocationPickerMapProps {
  initialLat?: number | null;
  initialLng?: number | null;
  lat?: number | null;
  lng?: number | null;
  county?: string;
  subCounty?: string;
  ward?: string;
  estate?: string;
  onLocationSelect?: (coords: { lat: number; lng: number }) => void;
  onChange?: (lat: number, lng: number) => void;
  selectedEstateName?: string;
  unitTypeLabel?: string;
  focus?: PickerMapFocus | null;
  pinRequest?: PickerPinRequest | null;
  showLocateButton?: boolean;
  onClear?: () => void;
}

const GOOGLE_MAPS_MAP_ID = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID;

export const PropertyLocationPickerMap: React.FC<PropertyLocationPickerMapProps> = ({
  initialLat,
  initialLng,
  lat,
  lng,
  county,
  subCounty,
  ward,
  estate,
  onLocationSelect,
  onChange,
  selectedEstateName,
  unitTypeLabel = 'Building Location',
  focus,
  pinRequest,
  showLocateButton = true,
  onClear
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useApp();
  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const markerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const unitTypeLabelRef = useRef<HTMLDivElement | null>(null);
  const pinElementRef = useRef<HTMLDivElement | null>(null);
  const listenersRef = useRef<google.maps.MapsEventListener[]>([]);
  const callbacksRef = useRef({ onLocationSelect, onChange });

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [hasSelected, setHasSelected] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [activeAreaLabel, setActiveAreaLabel] = useState('');

  // The saved / chosen building position, if there is one. No more Nairobi
  // default: with no pin the map opens on the whole of Kenya.
  const pinLat = initialLat ?? lat ?? null;
  const pinLng = initialLng ?? lng ?? null;

  const latestPinRef = useRef<{ lat: number; lng: number } | null>(null);
  latestPinRef.current =
    typeof pinLat === 'number' && typeof pinLng === 'number'
      ? { lat: pinLat, lng: pinLng }
      : null;

  // True once a building pin is on the map. Area changes never remove it.
  const hasPinRef = useRef(false);
  const lastFocusAreaKeyRef = useRef<string | null>(null);
  // Keep callback references current without rebuilding the map.
  callbacksRef.current = { onLocationSelect, onChange };
  // Update the building marker label when property types change.
  useEffect(() => {
    const pin = pinElementRef.current;
    if (!pin) return;

    const isBnB = unitTypeLabel.trim().toLowerCase() === 'bnb';

    const html = isBnB
      ? pin.dataset.bnbHtml
      : pin.dataset.rentalHtml;

    if (html) {
      pin.innerHTML = html;
    }

    unitTypeLabelRef.current = pin.querySelector(
      '[data-unit-type-label]'
    ) as HTMLDivElement | null;

    if (unitTypeLabelRef.current) {
      unitTypeLabelRef.current.textContent = unitTypeLabel;
    }
  }, [unitTypeLabel]);

  const notifyLocationChange = (newLat: number, newLng: number) => {
    callbacksRef.current.onLocationSelect?.({
      lat: newLat,
      lng: newLng
    });

    callbacksRef.current.onChange?.(newLat, newLng);

    setHasSelected(true);
  };

  const notifyRef = useRef(notifyLocationChange);
  notifyRef.current = notifyLocationChange;

  // Initialize Google Maps once for this component instance.
  useEffect(() => {
    let cancelled = false;
    let createdMap: google.maps.Map | null = null;
    let createdMarker: google.maps.marker.AdvancedMarkerElement | null = null;
    const listeners: google.maps.MapsEventListener[] = [];

    const initializeMap = async () => {
      if (!mapContainerRef.current) return;

      try {
        if (!import.meta.env.VITE_GOOGLE_MAPS_API_KEY) {
          throw new Error('Google Maps API key is not configured.');
        }

        if (!GOOGLE_MAPS_MAP_ID) {
          throw new Error('Google Maps Map ID is not configured.');
        }

        const { Map } =
          await importLibrary('maps') as google.maps.MapsLibrary;

        const { AdvancedMarkerElement } =
          await importLibrary('marker') as google.maps.MarkerLibrary;

        if (cancelled || !mapContainerRef.current) return;

        const isDark = document.documentElement.classList.contains('dark');
        const startPin = latestPinRef.current;

        const map = new Map(mapContainerRef.current, {
          center: startPin ?? KENYA_CENTRE,
          zoom: startPin ? 16 : 6,
          minZoom: 5,
          maxZoom: 19,
          mapId: GOOGLE_MAPS_MAP_ID,
          colorScheme: isDark
            ? google.maps.ColorScheme.DARK
            : google.maps.ColorScheme.LIGHT,
          zoomControl: true,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          rotateControl: false,
          clickableIcons: false,
          gestureHandling: 'greedy'
        });

        createdMap = map;

        // Rentike bronze building pin.

        const isBnB = unitTypeLabel.trim().toLowerCase() === 'bnb';
        const pinElement = document.createElement('div');

        // Match the seeker-side Rentike house marker.
        pinElement.style.cssText = `
  width: 40px;
  height: 46px;
  position: relative;
  overflow: visible;
  cursor: grab;
  filter: drop-shadow(0 5px 10px rgba(0,0,0,0.22));
`;

        pinElement.innerHTML = `
  <div
    style="
      position: relative;
      width: 40px;
      height: 46px;
      display: flex;
      justify-content: center;
      overflow: visible;
    "
  >
    <!-- Neumorphic house marker -->
    <div
      style="
        width: 40px;
        height: 40px;
        border-radius: 14px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #F8F5EF;
        border: 1px solid rgba(139,107,67,0.18);
        box-shadow:
          inset 2px 2px 4px rgba(255,255,255,0.9),
          inset -3px -3px 6px rgba(139,107,67,0.10),
          0 6px 14px rgba(0,0,0,0.18);
        z-index: 2;
      "
    >
      <svg
        width="21"
        height="21"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M3 11.5L12 4L21 11.5"
          stroke="#8B6B43"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <path
          d="M5.5 10V20H18.5V10"
          stroke="#8B6B43"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <path
          d="M9.5 20V14H14.5V20"
          stroke="#8B6B43"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </div>

    <!-- Pointer -->
    <div
      style="
        position: absolute;
        bottom: 1px;
        left: 50%;
        width: 10px;
        height: 10px;
        background: #F8F5EF;
        border-right: 1px solid rgba(139,107,67,0.18);
        border-bottom: 1px solid rgba(139,107,67,0.18);
        transform: translateX(-50%) rotate(45deg);
        z-index: 1;
      "
    ></div>
    
    <!-- Dynamic property type label -->
<div data-unit-type-label="true"
      style="
       position: absolute;
top: 44px;
        left: 50%;
        transform: translateX(-50%);
        padding: 4px 8px;
        border-radius: 999px;
        white-space: nowrap;
        font-size: 10px;
        line-height: 1;
        font-weight: 700;
        font-family: sans-serif;
        background: #F8F5EF;
        color: #8B6B43;
        border: 1px solid rgba(139,107,67,0.18);
        box-shadow: 0 3px 8px rgba(0,0,0,0.13);
        pointer-events: none;
      "
    >
      ${unitTypeLabel}
    </div>

  </div>
`;
        pinElement.dataset.rentalHtml = pinElement.innerHTML;
        {
          pinElement.innerHTML = `
    <div style="position:relative;width:32px;height:38px;">
      <div style="
      width:32px;
        	height:32px;
        box-sizing:border-box;
        display:flex;
        align-items:center;
        justify-content:center;
        border-radius:12px;
        background:#152B49;
        border:2px solid #D6B87A;
        box-shadow:0 6px 16px rgba(0,0,0,0.25);
      ">
        <svg width="18" height="18" viewBox="0 0 24 24"
          fill="none" stroke="#F0D49C" stroke-width="1.8"
          stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 20V9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v11"/>
          <path d="M3 13h18M3 18h18"/>
          <path d="M6 13v-3h5v3M13 13v-3h5v3"/>
        </svg>
      </div>
      <div style="
        position:absolute;
        top:35px;
        left:16px;
        width:8px;
        height:8px;
        background:#152B49;
        border-right:1px solid #D6B87A;
        border-bottom:1px solid #D6B87A;
        transform:rotate(45deg);
      "></div>
      <div data-unit-type-label="true" style="
        position:absolute;
        top:46px;
        left:50%;
        transform:translateX(-50%);
        background:#152B49;
        color:#F0D49C;
        border:1px solid #D6B87A;
        border-radius:999px;
        padding:3px 8px;
        font-size:10px;
        font-weight:700;
        white-space:nowrap;
      ">BnB</div>
    </div>
  `;
        }
        pinElement.dataset.bnbHtml = pinElement.innerHTML;

        pinElement.innerHTML = isBnB
          ? pinElement.dataset.bnbHtml
          : pinElement.dataset.rentalHtml ?? '';
        pinElementRef.current = pinElement;
        unitTypeLabelRef.current = pinElement.querySelector(
          '[data-unit-type-label]'
        ) as HTMLDivElement | null;




        // Marker is shown straight away when editing a listing that already
        // has a pin; otherwise it waits for the first tap.
        const marker = new AdvancedMarkerElement({
          position: startPin ?? KENYA_CENTRE,
          content: pinElement,
          gmpDraggable: true,
          title: 'Building location'
        });

        createdMarker = marker;

        const selectLocation = (newLat: number, newLng: number) => {
          marker.position = {
            lat: newLat,
            lng: newLng
          };

          marker.map = map;
          hasPinRef.current = true;
          notifyRef.current(newLat, newLng);
        };

        // Tap anywhere to place the building pin.
        listeners.push(
          map.addListener('click', (event: google.maps.MapMouseEvent) => {
            if (!event.latLng) return;

            selectLocation(
              event.latLng.lat(),
              event.latLng.lng()
            );
          })
        );

        // Drag the pin to refine the building location.
        listeners.push(
          marker.addListener('dragend', () => {
            const position = marker.position;

            if (!position) return;

            const newLat =
              typeof position.lat === 'function'
                ? position.lat()
                : position.lat;

            const newLng =
              typeof position.lng === 'function'
                ? position.lng()
                : position.lng;

            if (
              typeof newLat === 'number' &&
              typeof newLng === 'number'
            ) {
              selectLocation(newLat, newLng);
            }
          })
        );

        if (cancelled) {
          listeners.forEach((listener) => listener.remove());
          marker.map = null;
          return;
        }


        mapInstanceRef.current = map;

        map.setOptions({
          colorScheme:
            document.documentElement.classList.contains('dark')
              ? google.maps.ColorScheme.DARK
              : google.maps.ColorScheme.LIGHT,
        });

        markerRef.current = marker;
        listenersRef.current = listeners;

        if (startPin) {
          marker.map = map;
          hasPinRef.current = true;
          setHasSelected(true);
        }

        setMapReady(true);
        setMapError(null);
      } catch (error) {
        if (!cancelled) {
          console.error('Google Maps initialization failed:', error);
          setMapError('Unable to load Google Maps. Please try again.');
        }
      }
    };

    void initializeMap();

    return () => {
      cancelled = true;

      listeners.forEach((listener) => listener.remove());

      if (createdMarker) {
        createdMarker.map = null;
      }

      if (mapInstanceRef.current === createdMap) {
        mapInstanceRef.current = null;
      }

      if (markerRef.current === createdMarker) {
        markerRef.current = null;
      }

      listenersRef.current = [];
    };
  }, [resolvedTheme]);

  // Move the view when the form asks (estate picked). Declared before the
  // area effect below so that effect can see this move already happened.
  useEffect(() => {
    if (!mapReady || !focus || !mapInstanceRef.current) return;

    lastFocusAreaKeyRef.current = focus.areaKey ?? null;
    mapInstanceRef.current.panTo({ lat: focus.lat, lng: focus.lng });
    mapInstanceRef.current.setZoom(focus.zoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, focus?.key]);

  // Place the building pin when the form asks ("I'm at the property").
  useEffect(() => {
    const map = mapInstanceRef.current;
    const marker = markerRef.current;
    if (!mapReady || !pinRequest || !map || !marker) return;

    marker.position = { lat: pinRequest.lat, lng: pinRequest.lng };
    marker.map = map;
    hasPinRef.current = true;
    setHasSelected(true);

    map.panTo({ lat: pinRequest.lat, lng: pinRequest.lng });
    map.setZoom(17);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, pinRequest?.key]);

  // Automatically navigate the selected Kenyan location hierarchy.
  // County approximately zoom 8
  // Sub-County approximately zoom 11
  // Ward approximately zoom 14
  // This does NOT confirm or save building coordinates, and it never removes
  // a pin that is already placed (the form shows a warning instead).
  useEffect(() => {
    if (!mapReady || !county || !mapInstanceRef.current) return;

    // Pin already placed: keep the view on the pin.
    if (hasPinRef.current) return;

    // The form already moved the map for this area (estate picked).
    if (lastFocusAreaKeyRef.current === locationAreaKey(county, subCounty, ward)) return;

    let cancelled = false;
    const abortController = new AbortController();

    const targetLabel = ward || subCounty || county;

    setActiveAreaLabel(targetLabel);
    setIsLocating(true);

    geocodeKenyanHierarchy(
      county,
      subCounty,
      ward,
      abortController.signal
    )
      .then((geocoded: GeocodedLocation) => {
        if (cancelled) return;

        setIsLocating(false);

        if (!mapInstanceRef.current) return;

        // Navigate only. Do not change the confirmed building pin.
        mapInstanceRef.current.panTo({
          lat: geocoded.lat,
          lng: geocoded.lng
        });

        mapInstanceRef.current.setZoom(geocoded.zoom);
      })
      .catch((error) => {
        if (cancelled) return;

        setIsLocating(false);

        if (error?.name !== 'AbortError') {
          console.warn('Could not centre selected area:', error);
        }
      });

    return () => {
      cancelled = true;
      abortController.abort();
    };
  }, [mapReady, county, subCounty, ward]);

  // Remove the pin, then go back to following the chosen area.
  const handleClearPin = () => {
    if (markerRef.current) {
      markerRef.current.map = null;
    }

    hasPinRef.current = false;
    lastFocusAreaKeyRef.current = null;
    setHasSelected(false);
    onClear?.();

    const map = mapInstanceRef.current;
    if (!map) return;

    if (!county) {
      map.panTo(KENYA_CENTRE);
      map.setZoom(6);
      return;
    }

    geocodeKenyanHierarchy(county, subCounty, ward)
      .then((geocoded: GeocodedLocation) => {
        if (hasPinRef.current || !mapInstanceRef.current) return;
        mapInstanceRef.current.panTo({ lat: geocoded.lat, lng: geocoded.lng });
        mapInstanceRef.current.setZoom(geocoded.zoom);
      })
      .catch(() => undefined);
  };

  // Find and select the lister's physical GPS location.
  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      alert('Your browser does not support location services.');
      return;
    }

    setIsLocating(true);
    setActiveAreaLabel('your current location');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setIsLocating(false);

        const currentLat = position.coords.latitude;
        const currentLng = position.coords.longitude;

        const map = mapInstanceRef.current;
        const marker = markerRef.current;

        if (!map || !marker) return;

        map.panTo({
          lat: currentLat,
          lng: currentLng
        });

        map.setZoom(17);

        marker.position = {
          lat: currentLat,
          lng: currentLng
        };

        marker.map = map;
        hasPinRef.current = true;

        notifyRef.current(currentLat, currentLng);
      },
      () => {
        setIsLocating(false);

        alert(
          'Rentike could not get your location. Please allow location access or place the pin manually.'
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }
    );
  };

  const displayLocationSummary =
    selectedEstateName ||
    estate ||
    ward ||
    subCounty ||
    county ||
    'Property Location';

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <label className="text-sm font-bold text-[#242424] dark:text-[#F5F1E8] block">
            Set Exact Building Location on Map
          </label>

          <p className="text-xs text-[#766B60] dark:text-[#A3A3A3] mt-1">
            Tap the map or drag the pin to mark your building.
          </p>
        </div>

        {showLocateButton && (
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={!mapReady || isLocating}

            className="
  flex items-center justify-center gap-2
  px-4 py-2.5
  bg-[#F7F3EC] dark:bg-[#24201C]
  hover:bg-[#F0E5D8] dark:hover:bg-[#34291F]
  text-[#946B46] dark:text-[#E8BE92]
  border border-[#E2D3C2] dark:border-[#40362E]
  rounded-xl text-xs font-semibold
  shadow-[3px_3px_8px_rgba(104,73,43,0.12),-3px_-3px_8px_rgba(255,255,255,0.85)]
  dark:shadow-[3px_3px_8px_rgba(0,0,0,0.45),-2px_-2px_6px_rgba(255,255,255,0.03)]
  active:shadow-[inset_2px_2px_5px_rgba(104,73,43,0.18)]
  transition-all duration-200
  cursor-pointer
  disabled:opacity-50 disabled:cursor-not-allowed
  self-start sm:self-auto
"

          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Use My Current Location</span>
          </button>
        )}
      </div>

      {/* Interactive Google Map */}
      <div className="
        relative w-full h-72 sm:h-80
        rounded-2xl overflow-hidden
        border border-[#E2D3C2] dark:border-[#40362E]
        shadow-[inset_2px_2px_5px_rgba(104,73,43,0.08)]
        dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.4)]
      ">
        <div
          ref={mapContainerRef}
          className="w-full h-full bg-[#F7F3EC] dark:bg-[#181818]"
        />

        {mapError && (
          <div className="
            absolute inset-0 z-20
            flex items-center justify-center p-5
            bg-[#F7F3EC] dark:bg-[#181818]
            text-center text-xs font-medium
            text-[#946B46] dark:text-[#E8BE92]
          ">
            {mapError}
          </div>
        )}

        {isLocating && (
          <div className="
            absolute top-3 right-3 z-10
            bg-[#F7F3EC]/95 dark:bg-[#181818]/95
            text-[#242424] dark:text-[#F5F1E8]
            text-xs font-semibold px-3 py-2 rounded-xl
            shadow-md border border-[#E2D3C2] dark:border-[#40362E]
            flex items-center gap-2 backdrop-blur-md
          ">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#946B46]" />
            <span>
              Centering on {activeAreaLabel || 'selected area'}...
            </span>
          </div>
        )}


        {hasSelected && (
          <div
            className="
      absolute bottom-3 left-3 right-3 sm:right-auto z-10
      bg-[#181818]/95 text-white
      text-xs font-semibold px-3.5 py-2 rounded-xl
      shadow-lg flex items-center gap-2
    "
          >
            <CheckCircle2
              className="w-4 h-4 text-[#C49A6C] shrink-0"
            />

            <div className="flex flex-col gap-0.5">
              <span className="font-semibold">
                Building Location Pinned
              </span>

              <span className="text-[10px] font-normal text-[#CFC5B9]">
                Drag the marker to refine its position
              </span>
            </div>

            <button
              type="button"
              onClick={handleClearPin}
              className="ml-auto sm:ml-3 shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-[#E8BE92] transition-colors cursor-pointer"
            >
              Remove pin
            </button>
          </div>
        )}


        {!hasSelected && mapReady && (
          <div className="absolute bottom-3 left-0 right-0 z-10 flex justify-center pointer-events-none px-3">
            <div
              className="
        flex items-center gap-2
        w-fit max-w-full
        px-3.5 py-2
        bg-[#181818]/95
        text-white
        rounded-full
        border border-[#C49A6C]/30
        shadow-[0_3px_10px_rgba(0,0,0,0.16)]
        backdrop-blur-sm
      "
            >
              <MapPin className="w-3.5 h-3.5 shrink-0 text-[#C49A6C]" />
              <span className="text-[11px] font-medium whitespace-nowrap">
                Tap map to place pin
              </span>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};