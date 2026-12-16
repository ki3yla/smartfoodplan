import { useCallback, useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';

export function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const upper = msg.toUpperCase();
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? String((err as { status?: unknown }).status).toUpperCase()
      : '';
  return (
    upper.includes('429') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('OVER_QUERY_LIMIT') ||
    upper.includes('QUOTAEXCEEDEDERROR') ||
    upper.includes('OVERQUOTAMAPERROR') ||
    status === '429' ||
    status === 'RESOURCE_EXHAUSTED' ||
    status === 'OVER_QUERY_LIMIT'
  );
}

export function triggerQuotaWarningIfNeeded(err: unknown): boolean {
  if (isQuotaExceededError(err)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}

export function useAdvancedMarkerRef() {
  const [marker, setMarker] = useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const refCallback = useCallback((m: google.maps.marker.AdvancedMarkerElement | null) => {
    setMarker(m);
  }, []);
  return [refCallback, marker] as const;
}

export type UseAutocompleteSuggestionsReturn = {
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  resetSession: () => void;
};

function serializeLatLngVal(
  pt: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined
): string {
  if (!pt) return '';
  const lat = typeof pt.lat === 'function' ? pt.lat() : pt.lat;
  const lng = typeof pt.lng === 'function' ? pt.lng() : pt.lng;
  return `${lat},${lng}`;
}

function serializeAutocompleteOptions(
  opts: Partial<google.maps.places.AutocompleteRequest>
): string {
  let biasKey = '';
  const b = opts.locationBias;
  if (b) {
    if (typeof b === 'string') {
      biasKey = b;
    } else if ('radius' in b && b.center) {
      biasKey = `c:${serializeLatLngVal(b.center)}:${b.radius}`;
    } else if ('lat' in b) {
      biasKey = `p:${serializeLatLngVal(b)}`;
    }
  }
  return [
    opts.language ?? '',
    opts.region ?? '',
    opts.includedPrimaryTypes?.join(',') ?? '',
    opts.includedRegionCodes?.join(',') ?? '',
    serializeLatLngVal(opts.origin),
    biasKey,
  ].join('|');
}

export function useAutocompleteSuggestions(
  inputString: string,
  requestOptions: Partial<google.maps.places.AutocompleteRequest> = {}
): UseAutocompleteSuggestionsReturn {
  const placesLib = useMapsLibrary('places');

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const requestOptionsRef = useRef(requestOptions);

  useEffect(() => {
    requestOptionsRef.current = requestOptions;
  });

  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();
  const optionsKey = serializeAutocompleteOptions(requestOptions);

  useEffect(() => {
    if (!placesLib) return;

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${optionsKey}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request: google.maps.places.AutocompleteRequest = {
        ...requestOptionsRef.current,
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      };

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          triggerQuotaWarningIfNeeded(err);
          setError(err instanceof Error ? err : new Error(String(err)));
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, optionsKey, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return {
    suggestions,
    isLoading,
    error,
    retry,
    resetSession,
  };
}

export interface ComputedRouteLegSummary {
  index: number;
  distanceMeters: number;
  durationMillis: number;
  localizedDistance: string;
  localizedDuration: string;
  instructions: Array<{ text: string; distanceText: string }>;
}

export interface ComputedRouteSummary {
  distanceMeters: number;
  durationMillis: number;
  localizedDistance: string;
  localizedDuration: string;
  optimizedOrder: number[];
  legs: ComputedRouteLegSummary[];
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function serializeEndpoint(value: string | google.maps.LatLngLiteral): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value.lat === 'number' && typeof value.lng === 'number') {
    return `${value.lat.toFixed(6)},${value.lng.toFixed(6)}`;
  }
  return '';
}

export interface ComputeRouteInput {
  origin: string | google.maps.LatLngLiteral;
  destination: string | google.maps.LatLngLiteral;
  intermediates?: Array<string | google.maps.LatLngLiteral>;
  travelMode: 'DRIVING' | 'WALKING' | 'BICYCLING' | 'TRANSIT';
  avoidTolls?: boolean;
  avoidHighways?: boolean;
  optimizeWaypoints?: boolean;
}

export function useRouteCalculator() {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const requestIdRef = useRef(0);
  const lastArgsRef = useRef<ComputeRouteInput | null>(null);

  const [summary, setSummary] = useState<ComputedRouteSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clearRoute = useCallback(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    lastFetchedKeyRef.current = null;
    inFlightRef.current = null;
    setSummary(null);
    setError(null);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  const computeRoute = useCallback(
    async (input: ComputeRouteInput, force = false) => {
      lastArgsRef.current = input;
      const originKey = serializeEndpoint(input.origin);
      const destKey = serializeEndpoint(input.destination);
      const validIntermediates = (input.intermediates || []).filter(
        (wp) => serializeEndpoint(wp) !== ''
      );
      const interKey = validIntermediates.map(serializeEndpoint).join('|');

      if (!originKey || !destKey) {
        setError('Origin and destination are required.');
        return;
      }
      if (!routesLib || !map) {
        setError('Google Maps Routes library is still loading. Please try again in a moment.');
        return;
      }

      const requestKey = `${originKey}->${interKey}->${destKey}:${input.travelMode}:tolls=${Boolean(
        input.avoidTolls
      )}:hw=${Boolean(input.avoidHighways)}:opt=${Boolean(input.optimizeWaypoints)}`;

      if (!force && lastFetchedKeyRef.current === requestKey) {
        polylinesRef.current.forEach((p) => {
          if (p.getMap() !== map) p.setMap(map);
        });
        return;
      }

      const requestId = ++requestIdRef.current;
      let activePromise: ComputeRoutesPromise;

      if (!force && inFlightRef.current?.key === requestKey) {
        activePromise = inFlightRef.current.promise;
      } else {
        polylinesRef.current.forEach((p) => p.setMap(null));
        polylinesRef.current = [];
        lastFetchedKeyRef.current = null;

        const canOptimize =
          Boolean(input.optimizeWaypoints) &&
          validIntermediates.length > 1 &&
          input.travelMode !== 'TRANSIT';

        const fields = [
          'path',
          'distanceMeters',
          'durationMillis',
          'viewport',
          'legs',
          'localizedValues',
        ];
        if (canOptimize) {
          fields.push('optimizedIntermediateWaypointIndices');
        }

        const request: google.maps.routes.ComputeRoutesRequest = {
          origin: input.origin,
          destination: input.destination,
          ...(validIntermediates.length > 0
            ? {
                intermediates: validIntermediates.map((loc) => ({
                  location: loc,
                })),
              }
            : {}),
          travelMode: input.travelMode,
          ...(input.travelMode === 'DRIVING'
            ? {
                routingPreference: 'TRAFFIC_AWARE',
                routeModifiers: {
                  avoidTolls: Boolean(input.avoidTolls),
                  avoidHighways: Boolean(input.avoidHighways),
                },
              }
            : {}),
          ...(canOptimize ? { optimizeWaypointOrder: true } : {}),
          fields,
          internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        };

        activePromise = routesLib.Route.computeRoutes(request);
        inFlightRef.current = { key: requestKey, promise: activePromise };
      }

      setIsLoading(true);
      setError(null);

      try {
        const { routes } = await activePromise;
        if (requestId !== requestIdRef.current) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        setIsLoading(false);

        if (!routes || routes.length === 0) {
          setSummary(null);
          setError('No drivable or valid route was found between these locations.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#047857',
            strokeOpacity: 0.92,
            strokeWeight: 6,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, 60);
        }

        const legsSummary: ComputedRouteLegSummary[] = (primaryRoute.legs || []).map((leg, idx) => ({
          index: idx,
          distanceMeters: leg.distanceMeters ?? 0,
          durationMillis: leg.durationMillis ?? 0,
          localizedDistance: leg.localizedValues?.distance || `${((leg.distanceMeters ?? 0) / 1000).toFixed(1)} km`,
          localizedDuration:
            leg.localizedValues?.duration || `${Math.round((leg.durationMillis ?? 0) / 60000)} mins`,
          instructions: (leg.steps || [])
            .map((step) => ({
              text: step.instructions || '',
              distanceText: step.localizedValues?.distance || '',
            }))
            .filter((s) => s.text.length > 0),
        }));

        setSummary({
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          localizedDistance:
            primaryRoute.localizedValues?.distance ||
            `${((primaryRoute.distanceMeters ?? 0) / 1000).toFixed(1)} km`,
          localizedDuration:
            primaryRoute.localizedValues?.duration ||
            `${Math.round((primaryRoute.durationMillis ?? 0) / 60000)} mins`,
          optimizedOrder: primaryRoute.optimizedIntermediateWaypointIndices || [],
          legs: legsSummary,
        });
      } catch (err: unknown) {
        if (requestId !== requestIdRef.current) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        setIsLoading(false);
        setSummary(null);
        triggerQuotaWarningIfNeeded(err);
        setError(err instanceof Error ? err.message : 'Unable to compute route right now.');
      }
    },
    [map, routesLib]
  );

  const retry = useCallback(() => {
    if (!lastArgsRef.current) return;
    lastFetchedKeyRef.current = null;
    void computeRoute(lastArgsRef.current, true);
  }, [computeRoute]);

  return {
    computeRoute,
    clearRoute,
    retry,
    summary,
    isLoading,
    isReady: Boolean(routesLib && map),
    error,
  };
}
