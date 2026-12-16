import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiIsLoaded,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ArrowDown,
  ArrowUp,
  Bike,
  Bookmark,
  BookmarkCheck,
  Car,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  ExternalLink,
  Footprints,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  Plus,
  Route as RouteIcon,
  Search,
  Star,
  Store,
  Trash2,
  TrainFront,
  X,
} from 'lucide-react';
import {
  triggerQuotaWarningIfNeeded,
  useAdvancedMarkerRef,
  useAutocompleteSuggestions,
  useRouteCalculator,
} from '../hooks/useGoogleMapsHooks';
import { apiRequest, formatMoney } from '../lib/api';
import type { Ingredient, Recipe, SavedLocation, SavedLocationRole } from '../types';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

interface SupplyMapsViewProps {
  token: string;
  currency: string;
  ingredients: Ingredient[];
  recipes: Recipe[];
  savedLocations: SavedLocation[];
  initialSearchQuery?: string | null;
  onClearInitialSearch?: () => void;
  onLocationsUpdated: (locations: SavedLocation[]) => void;
}

interface LivePlaceItem {
  id: string;
  displayName: string;
  formattedAddress: string;
  location: google.maps.LatLngLiteral;
  rating?: number | null;
  userRatingCount?: number | null;
  businessStatus?: string | null;
  isOpenNow?: boolean | null;
  weekdayDescriptions?: string[];
  nationalPhoneNumber?: string | null;
  googleMapsURI?: string | null;
  websiteURI?: string | null;
  editorialSummary?: string | null;
  photoUrl?: string | null;
  photoAttribution?: string | null;
  reviews?: Array<{
    authorName: string;
    rating: number;
    text: string;
    relativeTime: string;
  }>;
  placeInstance?: google.maps.places.Place;
  detailsLoaded?: boolean;
}

interface RouteStop {
  key: string;
  label: string;
  address: string;
  location: google.maps.LatLngLiteral;
}

function getDefaultCameraForCurrency(currency: string): {
  center: google.maps.LatLngLiteral;
  region: string;
} {
  if (currency === 'SGD') {
    return { center: { lat: 1.3521, lng: 103.8198 }, region: 'SG' };
  }
  if (currency === 'USD') {
    return { center: { lat: 37.7749, lng: -122.4194 }, region: 'US' };
  }
  return { center: { lat: 3.139, lng: 101.6869 }, region: 'MY' };
}

function roleLabel(role: SavedLocationRole): string {
  switch (role) {
    case 'kitchen':
      return 'Kitchen Base';
    case 'supplier':
      return 'Supplier';
    case 'delivery':
      return 'Delivery Stop';
    case 'bazaar':
      return 'Bazaar / Booth';
  }
}

function rolePinColors(role: SavedLocationRole): {
  background: string;
  borderColor: string;
  glyphColor: string;
} {
  switch (role) {
    case 'kitchen':
      return { background: '#047857', borderColor: '#064e3b', glyphColor: '#ffffff' };
    case 'supplier':
      return { background: '#0f172a', borderColor: '#020617', glyphColor: '#ffffff' };
    case 'delivery':
      return { background: '#d97706', borderColor: '#92400e', glyphColor: '#ffffff' };
    case 'bazaar':
      return { background: '#2563eb', borderColor: '#1e3a8a', glyphColor: '#ffffff' };
  }
}

interface PlaceAutocompleteBoxProps {
  placeholder: string;
  region: string;
  locationBiasCenter: google.maps.LatLngLiteral;
  onPlacePicked: (place: LivePlaceItem) => void;
}

function PlaceAutocompleteBox({
  placeholder,
  region,
  locationBiasCenter,
  onPlacePicked,
}: PlaceAutocompleteBoxProps) {
  const placesLib = useMapsLibrary('places');
  const [value, setValue] = useState('');
  const [fetchingPlace, setFetchingPlace] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const requestOpts = useMemo<Partial<google.maps.places.AutocompleteRequest>>(
    () => ({
      language: 'en',
      region,
      locationBias: {
        center: locationBiasCenter,
        radius: 25000,
      },
    }),
    [region, locationBiasCenter.lat, locationBiasCenter.lng]
  );

  const { suggestions, isLoading, error, retry, resetSession } = useAutocompleteSuggestions(
    value,
    requestOpts
  );

  const handleSelectSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!placesLib || !suggestion.placePrediction) return;
    setFetchingPlace(true);
    setFetchError(null);
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'location',
          'businessStatus',
          'rating',
          'userRatingCount',
          'regularOpeningHours',
          'googleMapsURI',
          'nationalPhoneNumber',
        ],
      });

      if (!place.location) {
        setFetchError('Selected place has no map coordinates.');
        return;
      }

      const item: LivePlaceItem = {
        id: place.id,
        displayName: place.displayName || suggestion.placePrediction.text.text,
        formattedAddress: place.formattedAddress || '',
        location: {
          lat: place.location.lat(),
          lng: place.location.lng(),
        },
        rating: place.rating ?? null,
        userRatingCount: place.userRatingCount ?? null,
        businessStatus: place.businessStatus ?? null,
        weekdayDescriptions: place.regularOpeningHours?.weekdayDescriptions || [],
        nationalPhoneNumber: place.nationalPhoneNumber ?? null,
        googleMapsURI: place.googleMapsURI ?? null,
        placeInstance: place,
      };

      setValue('');
      resetSession();
      onPlacePicked(item);
    } catch (err: unknown) {
      triggerQuotaWarningIfNeeded(err);
      setFetchError(err instanceof Error ? err.message : 'Unable to load place details.');
    } finally {
      setFetchingPlace(false);
    }
  };

  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setFetchError(null);
          }}
          placeholder={placeholder}
          className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              setValue('');
              resetSession();
            }}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {(isLoading || fetchingPlace) && (
        <p className="mt-1.5 text-xs text-slate-500">Searching Google Maps places...</p>
      )}

      {(error || fetchError) && (
        <div className="mt-1.5 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span>{fetchError || 'Autocomplete request failed.'}</span>
          {error && (
            <button
              type="button"
              onClick={retry}
              className="font-semibold underline hover:text-amber-950 cursor-pointer ml-2"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {suggestions.length > 0 && (
        <ul className="absolute z-40 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => void handleSelectSuggestion(suggestion)}
                  className="w-full px-3.5 py-2.5 text-left text-xs hover:bg-emerald-50/70 transition-colors cursor-pointer flex items-start gap-2"
                >
                  <MapPin className="h-3.5 w-3.5 text-emerald-700 shrink-0 mt-0.5" />
                  <span className="text-slate-800 leading-snug">{pred.text.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

interface InteractiveMarkerProps {
  position: google.maps.LatLngLiteral;
  title: string;
  pinColors?: { background: string; borderColor: string; glyphColor: string };
  glyphText?: string;
  scale?: number;
  zIndex?: number;
  isSelected?: boolean;
  onSelect: () => void;
  infoContent?: React.ReactNode;
  onCloseInfo?: () => void;
}

function InteractiveMarker({
  position,
  title,
  pinColors,
  glyphText,
  scale = 1,
  zIndex,
  isSelected,
  onSelect,
  infoContent,
  onCloseInfo,
}: InteractiveMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={position}
        title={title}
        zIndex={zIndex}
        onClick={onSelect}
      >
        <Pin
          background={pinColors?.background || '#047857'}
          borderColor={pinColors?.borderColor || '#064e3b'}
          glyphColor={pinColors?.glyphColor || '#ffffff'}
          glyphText={glyphText}
          scale={isSelected ? scale * 1.18 : scale}
        />
      </AdvancedMarker>
      {isSelected && marker && infoContent && (
        <InfoWindow anchor={marker} maxWidth={280} onCloseClick={onCloseInfo}>
          {infoContent}
        </InfoWindow>
      )}
    </>
  );
}

function SupplyMapsWorkspace({
  token,
  currency,
  ingredients,
  recipes,
  savedLocations,
  initialSearchQuery,
  onClearInitialSearch,
  onLocationsUpdated,
  defaultCenter,
  regionCode,
}: SupplyMapsViewProps & {
  defaultCenter: google.maps.LatLngLiteral;
  regionCode: string;
}) {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const coreLib = useMapsLibrary('core');
  const apiLoaded = useApiIsLoaded();
  const apiStatus = useApiLoadingStatus();

  const kitchenLocation = useMemo(
    () => savedLocations.find((l) => l.role === 'kitchen') || null,
    [savedLocations]
  );

  const initialMapCenter = useMemo(
    () =>
      kitchenLocation
        ? { lat: kitchenLocation.lat, lng: kitchenLocation.lng }
        : defaultCenter,
    [kitchenLocation, defaultCenter]
  );

  const [panelMode, setPanelMode] = useState<'places' | 'routes' | 'saved'>('places');
  const [mapType, setMapType] = useState<'roadmap' | 'satellite' | 'hybrid' | 'terrain'>('roadmap');
  const [cameraCenter, setCameraCenter] = useState<google.maps.LatLngLiteral>(initialMapCenter);

  // Places Search State
  const [searchText, setSearchText] = useState('');
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [nearbyRadiusMeters, setNearbyRadiusMeters] = useState(5000);
  const [searchResults, setSearchResults] = useState<LivePlaceItem[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<LivePlaceItem | null>(null);
  const [activeSavedInfoId, setActiveSavedInfoId] = useState<number | null>(null);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [loadingExtraDetails, setLoadingExtraDetails] = useState(false);
  const [placesNotice, setPlacesNotice] = useState<string | null>(null);
  const [placesError, setPlacesError] = useState<string | null>(null);

  // Save Place Form State
  const [saveRole, setSaveRole] = useState<SavedLocationRole>('supplier');
  const [saveLabel, setSaveLabel] = useState('');
  const [saveNotes, setSaveNotes] = useState('');
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationActionMsg, setLocationActionMsg] = useState<string | null>(null);

  // Current GPS Location (explicit user click only)
  const [userGpsLocation, setUserGpsLocation] = useState<google.maps.LatLngLiteral | null>(null);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  // Route Planner State
  const [routeOrigin, setRouteOrigin] = useState<RouteStop | null>(() =>
    kitchenLocation
      ? {
          key: `saved-${kitchenLocation.id}`,
          label: kitchenLocation.label,
          address: kitchenLocation.formattedAddress,
          location: { lat: kitchenLocation.lat, lng: kitchenLocation.lng },
        }
      : null
  );
  const [routeIntermediates, setRouteIntermediates] = useState<RouteStop[]>([]);
  const [routeDestination, setRouteDestination] = useState<RouteStop | null>(null);
  const [travelMode, setTravelMode] = useState<'DRIVING' | 'WALKING' | 'BICYCLING' | 'TRANSIT'>(
    'DRIVING'
  );
  const [avoidTolls, setAvoidTolls] = useState(false);
  const [avoidHighways, setAvoidHighways] = useState(false);
  const [optimizeWaypoints, setOptimizeWaypoints] = useState(true);
  const [expandedLegIndex, setExpandedLegIndex] = useState<number | null>(null);

  // Business Transport Cost Estimator
  const [costPerKm, setCostPerKm] = useState<number>(0.45);
  const [fixedTripFee, setFixedTripFee] = useState<number>(0);
  const [roundTrip, setRoundTrip] = useState<boolean>(true);
  const [selectedRecipeId, setSelectedRecipeId] = useState<number | ''>(recipes[0]?.id || '');
  const [batchUnits, setBatchUnits] = useState<number>(30);

  const {
    computeRoute,
    clearRoute,
    retry: retryRoute,
    summary: routeSummary,
    isLoading: computingRoute,
    error: routeError,
  } = useRouteCalculator();

  // Sync kitchen base as default origin when user saves one and origin isn't set
  useEffect(() => {
    if (kitchenLocation && !routeOrigin) {
      setRouteOrigin({
        key: `saved-${kitchenLocation.id}`,
        label: kitchenLocation.label,
        address: kitchenLocation.formattedAddress,
        location: { lat: kitchenLocation.lat, lng: kitchenLocation.lng },
      });
    }
  }, [kitchenLocation, routeOrigin]);

  const panAndFocus = useCallback(
    (loc: google.maps.LatLngLiteral, zoom = 15) => {
      setCameraCenter(loc);
      if (map) {
        map.panTo(loc);
        map.setZoom(zoom);
      }
    },
    [map]
  );

  const lowStockSuppliers = useMemo(() => {
    const seen: Record<string, boolean> = {};
    const list: Array<{ supplier: string; ingredient: string }> = [];
    for (const ing of ingredients) {
      if (ing.stockQty <= ing.minStockQty && ing.supplier.trim()) {
        const key = ing.supplier.trim().toLowerCase();
        if (!seen[key]) {
          seen[key] = true;
          list.push({ supplier: ing.supplier.trim(), ingredient: ing.name });
        }
      }
    }
    return list;
  }, [ingredients]);

  const mapPlaceInstances = useCallback(
    (places: google.maps.places.Place[]): LivePlaceItem[] => {
      const mapped: LivePlaceItem[] = [];
      for (const p of places) {
        if (!p.location) continue;
        mapped.push({
          id: p.id,
          displayName: p.displayName || 'Unnamed Place',
          formattedAddress: p.formattedAddress || '',
          location: { lat: p.location.lat(), lng: p.location.lng() },
          rating: p.rating ?? null,
          userRatingCount: p.userRatingCount ?? null,
          businessStatus: p.businessStatus ?? null,
          weekdayDescriptions: p.regularOpeningHours?.weekdayDescriptions || [],
          nationalPhoneNumber: p.nationalPhoneNumber ?? null,
          googleMapsURI: p.googleMapsURI ?? null,
          placeInstance: p,
        });
      }
      return mapped;
    },
    []
  );

  const fitBoundsToPlaces = useCallback(
    (items: LivePlaceItem[]) => {
      if (!map || !coreLib || items.length === 0) return;
      const bounds = new coreLib.LatLngBounds();
      for (const item of items) {
        bounds.extend(item.location);
      }
      if (kitchenLocation) {
        bounds.extend({ lat: kitchenLocation.lat, lng: kitchenLocation.lng });
      }
      map.fitBounds(bounds, 70);
    },
    [map, coreLib, kitchenLocation]
  );

  const runTextSearch = useCallback(
    async (query: string) => {
      const cleanQuery = query.trim();
      if (!cleanQuery) return;
      if (!placesLib) {
        setPlacesError('Google Places library is still loading. Please try again in a moment.');
        return;
      }

      setSearchingPlaces(true);
      setPlacesError(null);
      setPlacesNotice(null);
      setActiveSavedInfoId(null);

      try {
        const request: google.maps.places.SearchByTextRequest = {
          textQuery: cleanQuery,
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'businessStatus',
            'rating',
            'userRatingCount',
            'regularOpeningHours',
            'googleMapsURI',
            'nationalPhoneNumber',
          ],
          locationBias: cameraCenter,
          ...(openNowOnly ? { isOpenNow: true } : {}),
          language: 'en',
          region: regionCode,
          maxResultCount: 10,
          internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        };

        const { places } = await placesLib.Place.searchByText(request);
        const mapped = mapPlaceInstances(places || []);
        setSearchResults(mapped);
        if (mapped.length > 0) {
          setSelectedPlace(mapped[0]);
          setSaveLabel(mapped[0].displayName);
          fitBoundsToPlaces(mapped);
        } else {
          setSelectedPlace(null);
          setPlacesNotice(`No places matched "${cleanQuery}" in this area.`);
        }
      } catch (err: unknown) {
        triggerQuotaWarningIfNeeded(err);
        setPlacesError(err instanceof Error ? err.message : 'Place search failed.');
      } finally {
        setSearchingPlaces(false);
      }
    },
    [placesLib, cameraCenter, openNowOnly, regionCode, mapPlaceInstances, fitBoundsToPlaces]
  );

  const runNearbySearch = useCallback(
    async (primaryTypes: string[], label: string) => {
      if (!placesLib) {
        setPlacesError('Google Places library is still loading.');
        return;
      }

      setSearchingPlaces(true);
      setPlacesError(null);
      setPlacesNotice(null);
      setActiveSavedInfoId(null);

      try {
        const clampedRadius = Math.min(Math.max(nearbyRadiusMeters, 500), 50000);
        const request: google.maps.places.SearchNearbyRequest = {
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'businessStatus',
            'rating',
            'userRatingCount',
            'regularOpeningHours',
            'googleMapsURI',
            'nationalPhoneNumber',
          ],
          locationRestriction: {
            center: cameraCenter,
            radius: clampedRadius,
          },
          includedPrimaryTypes: primaryTypes,
          maxResultCount: 10,
          rankPreference: placesLib.SearchNearbyRankPreference.DISTANCE,
          language: 'en',
          region: regionCode,
          internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        };

        const { places } = await placesLib.Place.searchNearby(request);
        const mapped = mapPlaceInstances(places || []);
        setSearchResults(mapped);
        if (mapped.length > 0) {
          setSelectedPlace(mapped[0]);
          setSaveLabel(mapped[0].displayName);
          fitBoundsToPlaces(mapped);
        } else {
          setSelectedPlace(null);
          setPlacesNotice(
            `No ${label.toLowerCase()} found within ${(clampedRadius / 1000).toFixed(0)} km.`
          );
        }
      } catch (err: unknown) {
        triggerQuotaWarningIfNeeded(err);
        setPlacesError(err instanceof Error ? err.message : 'Nearby search failed.');
      } finally {
        setSearchingPlaces(false);
      }
    },
    [placesLib, nearbyRadiusMeters, cameraCenter, regionCode, mapPlaceInstances, fitBoundsToPlaces]
  );

  // Trigger initial search if navigated from Inventory "Find Supplier"
  const consumedInitialSearchRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      initialSearchQuery &&
      placesLib &&
      apiLoaded &&
      consumedInitialSearchRef.current !== initialSearchQuery
    ) {
      consumedInitialSearchRef.current = initialSearchQuery;
      setPanelMode('places');
      setSearchText(initialSearchQuery);
      void runTextSearch(initialSearchQuery);
      onClearInitialSearch?.();
    }
  }, [initialSearchQuery, placesLib, apiLoaded, runTextSearch, onClearInitialSearch]);

  const handleLoadExtraPlaceDetails = async (placeItem: LivePlaceItem) => {
    if (!placesLib || loadingExtraDetails) return;
    setLoadingExtraDetails(true);
    setPlacesError(null);
    try {
      const target = placeItem.placeInstance || new placesLib.Place({ id: placeItem.id });
      await target.fetchFields({
        fields: ['editorialSummary', 'photos', 'reviews', 'websiteURI'],
      });

      const firstPhoto = target.photos?.[0];
      const photoUrl = firstPhoto ? firstPhoto.getURI({ maxWidth: 420 }) : null;
      const photoAttribution =
        firstPhoto?.authorAttributions?.map((a) => a.displayName).filter(Boolean).join(', ') ||
        null;

      const parsedReviews = (target.reviews || []).slice(0, 3).map((rev) => ({
        authorName: rev.authorAttribution?.displayName || 'Customer',
        rating: rev.rating ?? 0,
        text: rev.text || '',
        relativeTime: rev.relativePublishTimeDescription || '',
      }));

      const enriched: LivePlaceItem = {
        ...placeItem,
        websiteURI: target.websiteURI ?? null,
        editorialSummary: target.editorialSummary ?? null,
        photoUrl,
        photoAttribution,
        reviews: parsedReviews,
        detailsLoaded: true,
      };

      setSelectedPlace(enriched);
      setSearchResults((prev) => prev.map((p) => (p.id === enriched.id ? enriched : p)));
    } catch (err: unknown) {
      triggerQuotaWarningIfNeeded(err);
      setPlacesError(err instanceof Error ? err.message : 'Unable to fetch reviews & photos.');
    } finally {
      setLoadingExtraDetails(false);
    }
  };

  const handleSavePlace = async (placeItem: LivePlaceItem) => {
    setSavingLocation(true);
    setLocationActionMsg(null);
    setPlacesError(null);
    try {
      const res = await apiRequest<{ locations: SavedLocation[] }>(
        '/api/locations',
        {
          method: 'POST',
          body: JSON.stringify({
            label: saveLabel.trim() || placeItem.displayName,
            role: saveRole,
            placeId: placeItem.id,
            placeName: placeItem.displayName,
            formattedAddress: placeItem.formattedAddress,
            lat: placeItem.location.lat,
            lng: placeItem.location.lng,
            notes: saveNotes.trim(),
          }),
        },
        token
      );
      onLocationsUpdated(res.locations);
      setSaveNotes('');
      setLocationActionMsg(`Saved "${saveLabel.trim() || placeItem.displayName}" as ${roleLabel(saveRole)}.`);
    } catch (err: any) {
      setPlacesError(err.message || 'Unable to save location.');
    } finally {
      setSavingLocation(false);
    }
  };

  const handleDeleteSavedLocation = async (id: number) => {
    try {
      const res = await apiRequest<{ locations: SavedLocation[] }>(
        `/api/locations/${id}`,
        { method: 'DELETE' },
        token
      );
      onLocationsUpdated(res.locations);
      if (activeSavedInfoId === id) setActiveSavedInfoId(null);
    } catch (err: any) {
      setPlacesError(err.message || 'Failed to delete saved location.');
    }
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setGpsNotice('Browser geolocation is not supported on this device.');
      return;
    }
    setLocatingGps(true);
    setGpsNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserGpsLocation(coords);
        panAndFocus(coords, 14);
        setLocatingGps(false);
        setGpsNotice('Centered on your device location (you can clear or change origin anytime).');
      },
      (err) => {
        setLocatingGps(false);
        setGpsNotice(err.message || 'Location permission was declined or unavailable.');
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  };

  const stopFromPlace = (placeItem: LivePlaceItem): RouteStop => ({
    key: `place-${placeItem.id}`,
    label: placeItem.displayName,
    address: placeItem.formattedAddress,
    location: placeItem.location,
  });

  const stopFromSaved = (loc: SavedLocation): RouteStop => ({
    key: `saved-${loc.id}`,
    label: loc.label,
    address: loc.formattedAddress,
    location: { lat: loc.lat, lng: loc.lng },
  });

  const addStopToRoute = (stop: RouteStop, target: 'origin' | 'intermediate' | 'destination') => {
    if (target === 'origin') {
      setRouteOrigin(stop);
    } else if (target === 'destination') {
      setRouteDestination(stop);
    } else {
      setRouteIntermediates((prev) => {
        if (prev.some((s) => s.key === stop.key)) return prev;
        return [...prev, stop];
      });
    }
    setPanelMode('routes');
  };

  const handleMoveStop = (index: number, delta: -1 | 1) => {
    setRouteIntermediates((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleComputeRoute = () => {
    if (!routeOrigin || !routeDestination) return;
    setExpandedLegIndex(null);
    void computeRoute({
      origin: routeOrigin.location,
      destination: routeDestination.location,
      intermediates: routeIntermediates.map((s) => s.location),
      travelMode,
      avoidTolls,
      avoidHighways,
      optimizeWaypoints,
    });
  };

  // Business Transport Cost Metrics
  const routeDistanceKm = routeSummary ? routeSummary.distanceMeters / 1000 : 0;
  const effectiveTripKm = roundTrip ? routeDistanceKm * 2 : routeDistanceKm;
  const estimatedTripCost =
    routeSummary ? effectiveTripKm * costPerKm + fixedTripFee : 0;
  const costPerUnitAdded =
    routeSummary && batchUnits > 0 ? estimatedTripCost / batchUnits : 0;

  return (
    <div className="space-y-5">
      {/* Status Errors */}
      {(apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE) && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          Unable to initialize Google Maps JavaScript SDK. Please verify your API key restrictions
          and enabled APIs (Maps JavaScript API, Places API New, Routes API).
        </div>
      )}

      {/* Main Two-Column Map Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Control Column */}
        <div className="lg:col-span-5 space-y-4">
          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
            {[
              { id: 'places', label: 'Find Places', Icon: Store },
              { id: 'routes', label: 'Route Planner', Icon: RouteIcon },
              { id: 'saved', label: `Saved (${savedLocations.length})`, Icon: Bookmark },
            ].map(({ id, label, Icon }) => {
              const active = panelMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPanelMode(id as typeof panelMode)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2.5 min-h-[44px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {panelMode === 'places' && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Real-World Suppliers & Places Search
                </h2>
                <p className="text-xs text-slate-500">
                  Search live baking suppliers, wholesalers, markets, or customer delivery
                  addresses.
                </p>
              </div>

              {/* Autocomplete Search */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Jump to Specific Place or Address (Autocomplete)
                </label>
                <PlaceAutocompleteBox
                  placeholder="Type store, mall, street address..."
                  region={regionCode}
                  locationBiasCenter={cameraCenter}
                  onPlacePicked={(item) => {
                    setSearchResults((prev) => [
                      item,
                      ...prev.filter((p) => p.id !== item.id),
                    ]);
                    setSelectedPlace(item);
                    setSaveLabel(item.displayName);
                    setPlacesNotice(null);
                    setPlacesError(null);
                    panAndFocus(item.location, 16);
                  }}
                />
              </div>

              {/* Text Search Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runTextSearch(searchText);
                }}
                className="space-y-2.5 border-t border-slate-100 pt-3"
              >
                <label className="block text-xs font-semibold text-slate-700">
                  Area Text Search (e.g. &ldquo;baking supply store&rdquo;, &ldquo;pasar borong&rdquo;)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Search category or store name..."
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={searchingPlaces || !searchText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>{searchingPlaces ? 'Searching...' : 'Search'}</span>
                  </button>
                </div>

                {/* Filters */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={openNowOnly}
                      onChange={(e) => setOpenNowOnly(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>Open now only</span>
                  </label>

                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Nearby radius:</span>
                    <select
                      value={nearbyRadiusMeters}
                      onChange={(e) => setNearbyRadiusMeters(Number(e.target.value))}
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-mono tabular-nums"
                    >
                      <option value={3000}>3 km</option>
                      <option value={5000}>5 km</option>
                      <option value={10000}>10 km</option>
                      <option value={25000}>25 km</option>
                    </select>
                  </div>
                </div>
              </form>

              {/* Quick Food-Business Categories */}
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Quick Nearby & Category Discovery
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={searchingPlaces}
                    onClick={() => {
                      setSearchText('baking ingredient supply store');
                      void runTextSearch('baking ingredient supply store');
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-medium text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/50 cursor-pointer"
                  >
                    Baking Supply Stores
                  </button>
                  <button
                    type="button"
                    disabled={searchingPlaces}
                    onClick={() =>
                      void runNearbySearch(['supermarket', 'grocery_store'], 'Supermarkets')
                    }
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-medium text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/50 cursor-pointer"
                  >
                    Nearby Supermarkets
                  </button>
                  <button
                    type="button"
                    disabled={searchingPlaces}
                    onClick={() => {
                      setSearchText('food packaging wholesale supplier');
                      void runTextSearch('food packaging wholesale supplier');
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-medium text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/50 cursor-pointer"
                  >
                    Food Packaging Shops
                  </button>
                  <button
                    type="button"
                    disabled={searchingPlaces}
                    onClick={() => void runNearbySearch(['bakery', 'cafe'], 'Bakeries & Cafes')}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-medium text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/50 cursor-pointer"
                  >
                    Nearby Bakeries & Cafes
                  </button>
                </div>
              </div>

              {/* Low-stock supplier shortcuts */}
              {lowStockSuppliers.length > 0 && (
                <div className="border-t border-slate-100 pt-3 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                    Restock Low-Stock Suppliers
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {lowStockSuppliers.map((s) => (
                      <button
                        key={s.supplier}
                        type="button"
                        disabled={searchingPlaces}
                        onClick={() => {
                          setSearchText(s.supplier);
                          void runTextSearch(s.supplier);
                        }}
                        className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
                      >
                        Find {s.supplier} ({s.ingredient})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {placesError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  {placesError}
                </div>
              )}
              {placesNotice && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  {placesNotice}
                </div>
              )}
              {locationActionMsg && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  {locationActionMsg}
                </div>
              )}

              {/* Selected Place Inspector */}
              {selectedPlace && (
                <div className="border-t border-slate-200 pt-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-bold text-slate-900">
                        {selectedPlace.displayName}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {selectedPlace.formattedAddress || 'Address available on Google Maps'}
                      </p>
                    </div>
                    {selectedPlace.googleMapsURI && (
                      <a
                        href={selectedPlace.googleMapsURI}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 shrink-0"
                      >
                        <span>Maps</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono tabular-nums">
                    {selectedPlace.rating != null && (
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                        <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500" />
                        {selectedPlace.rating.toFixed(1)}
                        {selectedPlace.userRatingCount != null
                          ? ` (${selectedPlace.userRatingCount})`
                          : ''}
                      </span>
                    )}
                    {selectedPlace.nationalPhoneNumber && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3 w-3 text-slate-400" />
                        {selectedPlace.nationalPhoneNumber}
                      </span>
                    )}
                    {selectedPlace.businessStatus && (
                      <span className="text-[11px] uppercase tracking-wide text-slate-500">
                        {selectedPlace.businessStatus.replace(/_/g, ' ')}
                      </span>
                    )}
                  </div>

                  {/* Quick Route Buttons */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => addStopToRoute(stopFromPlace(selectedPlace), 'origin')}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Set Origin
                    </button>
                    <button
                      type="button"
                      onClick={() => addStopToRoute(stopFromPlace(selectedPlace), 'intermediate')}
                      className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                    >
                      + Route Stop
                    </button>
                    <button
                      type="button"
                      onClick={() => addStopToRoute(stopFromPlace(selectedPlace), 'destination')}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Set Destination
                    </button>
                  </div>

                  {/* Lazy Details (Photos, Summary, Reviews) */}
                  {!selectedPlace.detailsLoaded ? (
                    <button
                      type="button"
                      disabled={loadingExtraDetails}
                      onClick={() => void handleLoadExtraPlaceDetails(selectedPlace)}
                      className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline cursor-pointer"
                    >
                      {loadingExtraDetails
                        ? 'Loading photos & reviews...'
                        : 'Load storefront photo, summary & customer reviews'}
                    </button>
                  ) : (
                    <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                      {selectedPlace.photoUrl && (
                        <div>
                          <img
                            src={selectedPlace.photoUrl}
                            alt={selectedPlace.displayName}
                            className="h-36 w-full rounded-md object-cover border border-slate-200"
                          />
                          {selectedPlace.photoAttribution && (
                            <p className="mt-1 text-[10px] text-slate-500">
                              Photo by {selectedPlace.photoAttribution}
                            </p>
                          )}
                        </div>
                      )}
                      {selectedPlace.editorialSummary && (
                        <p className="text-slate-700 leading-relaxed">
                          {selectedPlace.editorialSummary}
                        </p>
                      )}
                      {selectedPlace.reviews && selectedPlace.reviews.length > 0 && (
                        <div className="space-y-1.5 border-t border-slate-200 pt-2">
                          <p className="font-semibold text-slate-800">Recent Reviews</p>
                          {selectedPlace.reviews.map((rev, idx) => (
                            <div key={idx} className="text-[11px] text-slate-600">
                              <span className="font-semibold text-slate-800">{rev.authorName}</span>{' '}
                              · <span className="font-mono">{rev.rating}/5</span>{' '}
                              {rev.relativeTime && (
                                <span className="text-slate-400">({rev.relativeTime})</span>
                              )}
                              {rev.text && <p className="mt-0.5 line-clamp-2">{rev.text}</p>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Save Location to Workspace */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <p className="text-xs font-semibold text-slate-800">Save to Smart FoodPlan</p>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={saveRole}
                        onChange={(e) => setSaveRole(e.target.value as SavedLocationRole)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="kitchen">Kitchen Base (Origin)</option>
                        <option value="supplier">Ingredient Supplier</option>
                        <option value="delivery">Customer Delivery</option>
                        <option value="bazaar">Bazaar / Sales Booth</option>
                      </select>
                      <input
                        type="text"
                        value={saveLabel}
                        onChange={(e) => setSaveLabel(e.target.value)}
                        placeholder="Custom label"
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={saveNotes}
                        onChange={(e) => setSaveNotes(e.target.value)}
                        placeholder="Notes (e.g. cheap butter, 9am delivery)..."
                        className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingLocation}
                        onClick={() => void handleSavePlace(selectedPlace)}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        <BookmarkCheck className="h-3.5 w-3.5" />
                        <span>{savingLocation ? 'Saving...' : 'Save'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Search Results List */}
              {searchResults.length > 0 && (
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Search Results ({searchResults.length})
                  </p>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {searchResults.map((place, index) => {
                      const active = selectedPlace?.id === place.id;
                      return (
                        <button
                          key={place.id}
                          type="button"
                          onClick={() => {
                            setSelectedPlace(place);
                            setSaveLabel(place.displayName);
                            setActiveSavedInfoId(null);
                            panAndFocus(place.location, 15);
                          }}
                          className={`w-full px-3 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                            active ? 'bg-emerald-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              <span className="font-mono text-emerald-700 mr-1.5">
                                {index + 1}.
                              </span>
                              {place.displayName}
                            </span>
                            {place.rating != null && (
                              <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums shrink-0">
                                ★ {place.rating.toFixed(1)}
                              </span>
                            )}
                          </div>
                          {place.formattedAddress && (
                            <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                              {place.formattedAddress}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {panelMode === 'routes' && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Restock & Delivery Route Planner
                  </h2>
                  <p className="text-xs text-slate-500">
                    Plan multi-stop pickup or delivery trips and estimate transport cost per batch.
                  </p>
                </div>
                {(routeOrigin || routeDestination || routeSummary) && (
                  <button
                    type="button"
                    onClick={() => {
                      setRouteIntermediates([]);
                      setRouteDestination(null);
                      clearRoute();
                    }}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>

              {/* Origin Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Origin (Start Point)
                  </label>
                  <div className="flex items-center gap-2">
                    {kitchenLocation && (
                      <button
                        type="button"
                        onClick={() => setRouteOrigin(stopFromSaved(kitchenLocation))}
                        className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                      >
                        Use Kitchen Base
                      </button>
                    )}
                    {userGpsLocation && (
                      <button
                        type="button"
                        onClick={() =>
                          setRouteOrigin({
                            key: 'gps-current',
                            label: 'My Current Location',
                            address: `${userGpsLocation.lat.toFixed(4)}, ${userGpsLocation.lng.toFixed(4)}`,
                            location: userGpsLocation,
                          })
                        }
                        className="text-[11px] font-semibold text-slate-600 hover:underline cursor-pointer"
                      >
                        Use GPS
                      </button>
                    )}
                  </div>
                </div>
                {routeOrigin ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{routeOrigin.label}</p>
                      <p className="text-[11px] text-slate-600 truncate">{routeOrigin.address}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRouteOrigin(null)}
                      aria-label="Clear origin"
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <PlaceAutocompleteBox
                    placeholder="Search origin (kitchen or warehouse)..."
                    region={regionCode}
                    locationBiasCenter={cameraCenter}
                    onPlacePicked={(item) => setRouteOrigin(stopFromPlace(item))}
                  />
                )}
              </div>

              {/* Intermediate Stops */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Intermediate Stops ({routeIntermediates.length})
                  </label>
                  {routeIntermediates.length > 1 && travelMode !== 'TRANSIT' && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={optimizeWaypoints}
                        onChange={(e) => setOptimizeWaypoints(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-700"
                      />
                      <span>Optimize stop order</span>
                    </label>
                  )}
                </div>

                {routeIntermediates.map((stop, idx) => (
                  <div
                    key={stop.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-800 truncate">
                        <span className="font-mono text-slate-500 mr-1.5">{idx + 1}.</span>
                        {stop.label}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMoveStop(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Move stop up"
                        className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveStop(idx, 1)}
                        disabled={idx === routeIntermediates.length - 1}
                        aria-label="Move stop down"
                        className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRouteIntermediates((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Remove stop"
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                <PlaceAutocompleteBox
                  placeholder="Add pickup or delivery stop..."
                  region={regionCode}
                  locationBiasCenter={cameraCenter}
                  onPlacePicked={(item) =>
                    addStopToRoute(stopFromPlace(item), 'intermediate')
                  }
                />
              </div>

              {/* Destination Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Destination (Final Stop)
                  </label>
                  {kitchenLocation && (
                    <button
                      type="button"
                      onClick={() => setRouteDestination(stopFromSaved(kitchenLocation))}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Return to Kitchen
                    </button>
                  )}
                </div>
                {routeDestination ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">
                        {routeDestination.label}
                      </p>
                      <p className="text-[11px] text-slate-600 truncate">
                        {routeDestination.address}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRouteDestination(null)}
                      aria-label="Clear destination"
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <PlaceAutocompleteBox
                    placeholder="Search final destination..."
                    region={regionCode}
                    locationBiasCenter={cameraCenter}
                    onPlacePicked={(item) => setRouteDestination(stopFromPlace(item))}
                  />
                )}
              </div>

              {/* Saved Places Quick-Pick */}
              {savedLocations.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-slate-500">
                    Quick add from saved places:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {savedLocations.map((loc) => (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() => {
                          const stop = stopFromSaved(loc);
                          if (!routeOrigin) setRouteOrigin(stop);
                          else if (!routeDestination) setRouteDestination(stop);
                          else addStopToRoute(stop, 'intermediate');
                        }}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/50 cursor-pointer"
                      >
                        + {loc.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Travel Mode & Route Modifiers */}
              <div className="space-y-2.5 border-t border-slate-100 pt-3">
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'DRIVING', label: 'Drive', Icon: Car },
                      { id: 'BICYCLING', label: 'Cycle', Icon: Bike },
                      { id: 'WALKING', label: 'Walk', Icon: Footprints },
                      { id: 'TRANSIT', label: 'Transit', Icon: TrainFront },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTravelMode(id)}
                      className={`flex flex-col items-center justify-center gap-1 rounded-lg border py-2 text-[11px] font-semibold cursor-pointer ${
                        travelMode === id
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {travelMode === 'DRIVING' && (
                  <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={avoidTolls}
                        onChange={(e) => setAvoidTolls(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-700"
                      />
                      <span>Avoid tolls</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={avoidHighways}
                        onChange={(e) => setAvoidHighways(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-700"
                      />
                      <span>Avoid highways</span>
                    </label>
                  </div>
                )}

                <button
                  type="button"
                  disabled={!routeOrigin || !routeDestination || computingRoute}
                  onClick={handleComputeRoute}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  <Navigation className="h-4 w-4" />
                  <span>{computingRoute ? 'Computing Route...' : 'Calculate Optimal Route'}</span>
                </button>
              </div>

              {routeError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  <span>{routeError}</span>
                  <button
                    type="button"
                    onClick={retryRoute}
                    className="font-semibold underline shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Computed Route Summary & Transport Cost Breakdown */}
              {routeSummary && (
                <div className="border-t border-slate-200 pt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] font-medium text-slate-500">Total Distance</p>
                      <p className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                        {routeDistanceKm.toFixed(1)} km
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] font-medium text-slate-500">Estimated Time</p>
                      <p className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                        {routeSummary.localizedDuration}
                      </p>
                    </div>
                  </div>

                  {/* Business Fuel & Delivery Cost Estimator */}
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-emerald-950">
                        Restock / Delivery Cost Impact
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={roundTrip}
                          onChange={(e) => setRoundTrip(e.target.checked)}
                          className="rounded border-emerald-400 text-emerald-700"
                        />
                        <span>Round trip (2x)</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">
                          Rate ({currency}/km)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.05"
                          value={costPerKm}
                          onChange={(e) => setCostPerKm(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">
                          Toll/Parking ({currency})
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.50"
                          value={fixedTripFee}
                          onChange={(e) =>
                            setFixedTripFee(Math.max(0, Number(e.target.value) || 0))
                          }
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">Batch Units</label>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={batchUnits}
                          onChange={(e) =>
                            setBatchUnits(Math.max(1, Number(e.target.value) || 1))
                          }
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    {recipes.length > 0 && (
                      <select
                        value={selectedRecipeId}
                        onChange={(e) => setSelectedRecipeId(Number(e.target.value) || '')}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                      >
                        <option value="">Custom batch size ({batchUnits} units)</option>
                        {recipes.map((r) => (
                          <option key={r.id} value={r.id}>
                            Allocate across {batchUnits} {r.yieldUnit} of {r.name}
                          </option>
                        ))}
                      </select>
                    )}

                    <div className="flex items-center justify-between border-t border-emerald-200/80 pt-2 text-xs">
                      <span className="text-emerald-950 font-medium">
                        Est. Trip Cost ({effectiveTripKm.toFixed(1)} km)
                      </span>
                      <span className="font-mono font-bold text-emerald-900 tabular-nums">
                        {formatMoney(estimatedTripCost, currency)} ({formatMoney(costPerUnitAdded, currency)}/unit)
                      </span>
                    </div>
                  </div>

                  {/* Route Legs & Turn-by-Turn */}
                  {routeSummary.legs.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-700">
                        Route Segments ({routeSummary.legs.length})
                      </p>
                      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                        {routeSummary.legs.map((leg) => {
                          const isOpen = expandedLegIndex === leg.index;
                          return (
                            <div key={leg.index} className="text-xs">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedLegIndex(isOpen ? null : leg.index)
                                }
                                className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-slate-50 cursor-pointer"
                              >
                                <span className="font-semibold text-slate-800">
                                  Leg {leg.index + 1} ·{' '}
                                  <span className="font-mono text-slate-600 tabular-nums">
                                    {leg.localizedDistance} ({leg.localizedDuration})
                                  </span>
                                </span>
                                {isOpen ? (
                                  <ChevronUp className="h-4 w-4 text-slate-400" />
                                ) : (
                                  <ChevronDown className="h-4 w-4 text-slate-400" />
                                )}
                              </button>
                              {isOpen && leg.instructions.length > 0 && (
                                <ol className="bg-slate-50 border-t border-slate-100 px-3 py-2 space-y-1.5 max-h-48 overflow-y-auto">
                                  {leg.instructions.map((step, sIdx) => (
                                    <li
                                      key={sIdx}
                                      className="flex items-start justify-between gap-2 text-[11px] text-slate-700"
                                    >
                                      <span>
                                        <span className="font-mono text-slate-400 mr-1.5">
                                          {sIdx + 1}.
                                        </span>
                                        {step.text}
                                      </span>
                                      {step.distanceText && (
                                        <span className="font-mono text-slate-500 tabular-nums shrink-0">
                                          {step.distanceText}
                                        </span>
                                      )}
                                    </li>
                                  ))}
                                </ol>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {panelMode === 'saved' && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Saved Kitchen, Suppliers & Delivery Stops
                </h2>
                <p className="text-xs text-slate-500">
                  Only live Google Maps locations you explicitly save are stored in your workspace.
                </p>
              </div>

              {savedLocations.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center space-y-2">
                  <p className="text-xs font-medium text-slate-700">
                    No saved locations yet.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Use Find Places to locate your kitchen, baking suppliers, or delivery customers
                    and save them here.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPanelMode('places')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Find & Save First Place</span>
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {savedLocations.map((loc) => (
                    <div key={loc.id} className="p-3 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">{loc.label}</span>
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                              {roleLabel(loc.role)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5">{loc.formattedAddress}</p>
                          {loc.notes && (
                            <p className="text-[11px] text-slate-500 mt-0.5 italic">{loc.notes}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSavedLocation(loc.id)}
                          aria-label={`Delete ${loc.label}`}
                          className="text-slate-400 hover:text-red-600 p-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPlace(null);
                            setActiveSavedInfoId(loc.id);
                            panAndFocus({ lat: loc.lat, lng: loc.lng }, 15);
                          }}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Focus Map
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            addStopToRoute(
                              stopFromSaved(loc),
                              loc.role === 'kitchen' ? 'origin' : 'intermediate'
                            )
                          }
                          className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                        >
                          {loc.role === 'kitchen' ? 'Set Route Origin' : '+ Add to Route'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Interactive Map Canvas */}
        <div className="lg:col-span-7 space-y-3">
          {/* Map Controls Toolbar */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['roadmap', 'satellite', 'hybrid', 'terrain'] as const).map((typeId) => (
                <button
                  key={typeId}
                  type="button"
                  onClick={() => setMapType(typeId)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                    mapType === typeId
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {typeId}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {kitchenLocation && (
                <button
                  type="button"
                  onClick={() => {
                    panAndFocus({ lat: kitchenLocation.lat, lng: kitchenLocation.lng }, 14);
                    setActiveSavedInfoId(kitchenLocation.id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>Kitchen Base</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleUseMyLocation}
                disabled={locatingGps}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <LocateFixed className="h-3.5 w-3.5" />
                <span>{locatingGps ? 'Locating...' : 'My Location'}</span>
              </button>
            </div>
          </div>

          {gpsNotice && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
              <span>{gpsNotice}</span>
              {userGpsLocation && (
                <button
                  type="button"
                  onClick={() => {
                    setUserGpsLocation(null);
                    setGpsNotice(null);
                  }}
                  className="text-xs font-semibold text-slate-700 underline ml-2 cursor-pointer"
                >
                  Clear GPS pin
                </button>
              )}
            </div>
          )}

          {/* Explicit CSS Height Container (CF2) */}
          <div className="relative h-[420px] sm:h-[520px] lg:h-[620px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            <GoogleMap
              defaultCenter={initialMapCenter}
              defaultZoom={12}
              mapId="DEMO_MAP_ID"
              mapTypeId={mapType}
              gestureHandling="greedy"
              streetViewControl={true}
              fullscreenControl={true}
              mapTypeControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              onCameraChanged={(ev) => {
                setCameraCenter(ev.detail.center);
              }}
              className="h-full w-full"
            >
              {/* Saved Locations Markers */}
              {savedLocations.map((loc) => (
                <InteractiveMarker
                  key={`saved-marker-${loc.id}`}
                  position={{ lat: loc.lat, lng: loc.lng }}
                  title={`${loc.label} (${roleLabel(loc.role)})`}
                  pinColors={rolePinColors(loc.role)}
                  glyphText={loc.role === 'kitchen' ? 'K' : loc.role === 'supplier' ? 'S' : 'D'}
                  zIndex={loc.role === 'kitchen' ? 30 : 20}
                  isSelected={activeSavedInfoId === loc.id}
                  onSelect={() => {
                    setSelectedPlace(null);
                    setActiveSavedInfoId(loc.id);
                  }}
                  onCloseInfo={() => setActiveSavedInfoId(null)}
                  infoContent={
                    <div className="space-y-1.5 p-0.5 text-xs text-slate-800">
                      <p className="font-bold text-slate-900">{loc.label}</p>
                      <p className="text-[11px] font-semibold text-emerald-700">
                        {roleLabel(loc.role)}
                      </p>
                      <p className="text-[11px] text-slate-600">{loc.formattedAddress}</p>
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => addStopToRoute(stopFromSaved(loc), 'origin')}
                          className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                        >
                          Origin
                        </button>
                        <button
                          type="button"
                          onClick={() => addStopToRoute(stopFromSaved(loc), 'intermediate')}
                          className="rounded bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                        >
                          + Stop
                        </button>
                        <button
                          type="button"
                          onClick={() => addStopToRoute(stopFromSaved(loc), 'destination')}
                          className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                        >
                          End
                        </button>
                      </div>
                    </div>
                  }
                />
              ))}

              {/* User GPS Marker (Explicit Consent) */}
              {userGpsLocation && (
                <InteractiveMarker
                  position={userGpsLocation}
                  title="Your Device Location"
                  pinColors={{ background: '#0284c7', borderColor: '#0369a1', glyphColor: '#ffffff' }}
                  glyphText="ME"
                  zIndex={25}
                  isSelected={false}
                  onSelect={() => panAndFocus(userGpsLocation, 15)}
                />
              )}

              {/* Live Place Search Result Markers */}
              {searchResults.map((place, index) => {
                const isSelected = selectedPlace?.id === place.id;
                return (
                  <InteractiveMarker
                    key={`search-${place.id}`}
                    position={place.location}
                    title={place.displayName}
                    pinColors={
                      isSelected
                        ? { background: '#047857', borderColor: '#064e3b', glyphColor: '#ffffff' }
                        : { background: '#334155', borderColor: '#0f172a', glyphColor: '#ffffff' }
                    }
                    glyphText={String(index + 1)}
                    zIndex={isSelected ? 40 : 15}
                    isSelected={isSelected}
                    onSelect={() => {
                      setActiveSavedInfoId(null);
                      setSelectedPlace(place);
                      setSaveLabel(place.displayName);
                    }}
                    onCloseInfo={() => setSelectedPlace(null)}
                    infoContent={
                      <div className="space-y-1.5 p-0.5 text-xs text-slate-800">
                        <p className="font-bold text-slate-900">{place.displayName}</p>
                        {place.rating != null && (
                          <p className="font-mono text-[11px] text-amber-700 font-semibold">
                            ★ {place.rating.toFixed(1)}
                            {place.userRatingCount != null ? ` (${place.userRatingCount})` : ''}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-600">{place.formattedAddress}</p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => addStopToRoute(stopFromPlace(place), 'intermediate')}
                            className="rounded bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                          >
                            + Add Stop
                          </button>
                          {place.googleMapsURI && (
                            <a
                              href={place.googleMapsURI}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Open Maps
                            </a>
                          )}
                        </div>
                      </div>
                    }
                  />
                );
              })}

              {/* Active Route Waypoint Markers */}
              {panelMode === 'routes' && routeOrigin && (
                <InteractiveMarker
                  position={routeOrigin.location}
                  title={`Origin: ${routeOrigin.label}`}
                  pinColors={{ background: '#059669', borderColor: '#065f46', glyphColor: '#ffffff' }}
                  glyphText="A"
                  zIndex={45}
                  isSelected={false}
                  onSelect={() => panAndFocus(routeOrigin.location, 14)}
                />
              )}
              {panelMode === 'routes' &&
                routeIntermediates.map((stop, idx) => (
                  <InteractiveMarker
                    key={`route-stop-${stop.key}`}
                    position={stop.location}
                    title={`Stop ${idx + 1}: ${stop.label}`}
                    pinColors={{ background: '#d97706', borderColor: '#92400e', glyphColor: '#ffffff' }}
                    glyphText={String(idx + 1)}
                    zIndex={44}
                    isSelected={false}
                    onSelect={() => panAndFocus(stop.location, 14)}
                  />
                ))}
              {panelMode === 'routes' && routeDestination && (
                <InteractiveMarker
                  position={routeDestination.location}
                  title={`Destination: ${routeDestination.label}`}
                  pinColors={{ background: '#dc2626', borderColor: '#991b1b', glyphColor: '#ffffff' }}
                  glyphText="B"
                  zIndex={45}
                  isSelected={false}
                  onSelect={() => panAndFocus(routeDestination.location, 14)}
                />
              )}
            </GoogleMap>
          </div>

          {/* Map Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-700 inline-block" />
                Kitchen Base / Selected
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-800 inline-block" />
                Suppliers / Results
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-600 inline-block" />
                Delivery / Route Stops
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-slate-400">
              <Clock className="h-3 w-3" />
              Drag Pegman icon onto roads for Street View
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SupplyMapsView(props: SupplyMapsViewProps) {
  const { center, region } = useMemo(
    () => getDefaultCameraForCurrency(props.currency),
    [props.currency]
  );

  if (!MAPS_API_KEY) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-2">
        <h2 className="font-display text-base font-semibold text-amber-950">
          Google Maps API Key Required
        </h2>
        <p className="text-xs text-amber-900">
          Configure <span className="font-mono font-semibold">VITE_GOOGLE_MAPS_API_KEY</span> in
          your environment or AI Studio Secrets to enable interactive maps, place search, and
          route planning.
        </p>
      </div>
    );
  }

  return (
    <APIProvider apiKey={MAPS_API_KEY} language="en" region={region}>
      <SupplyMapsWorkspace {...props} defaultCenter={center} regionCode={region} />
    </APIProvider>
  );
}
