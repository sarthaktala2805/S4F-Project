"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  BatteryCharging,
  BookmarkPlus,
  CheckCircle2,
  Compass,
  ExternalLink,
  Flag,
  Gauge,
  Layers,
  LocateFixed,
  MapPin,
  Mountain,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  Route,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import ReportIssueModal from "@/components/common/ReportIssueModal";
import IndiaMapCanvas, {
  type VehiclePose,
} from "@/components/navigate/IndiaMapCanvas";
import VehiclePhoto from "@/components/vehicles/VehiclePhoto";
import { useAuth } from "@/context/AuthContext";
import { createSavedRoute } from "@/lib/dashboardApi";
import type { SavedRouteItem } from "@/types/dashboard";
import {
  INDIA_CORRIDOR_PRESETS,
  interpolateAlongRoute,
  OSM_ATTRIBUTION,
  projectLiveGpsOntoRoute,
  type LiveGpsRouteProjection,
} from "@/lib/mapStyle";
import {
  fetchChargingStations,
  fetchPoisInBbox,
  geocodeIndiaLocation,
  planEvRoutes,
  reverseGeocodeIndiaLocation,
} from "@/lib/navigationApi";
import { get3DModelNotice } from "@/lib/vehicle3dFactory";
import { ApiError, fetchVehicles } from "@/lib/vehiclesApi";
import {
  POI_CATEGORY_META,
  type ChargingStation,
  type Coordinate,
  type GeocodeResult,
  type MapPickMode,
  type MapStyleMode,
  type MapViewMode,
  type NavigationMode,
  type POICategory,
  type POIItem,
  type RouteOption,
  type RoutePlanResponse,
  type RouteStrategy,
  type RoutingProviderName,
  type SelectedLocationPoint,
} from "@/types/navigation";
import { ROAD_CONDITION_OPTIONS, type RoadCondition } from "@/types/predict";
import { VEHICLE_CATEGORY_LABELS, type VehicleSummary } from "@/types/vehicle";

export interface NavigateViewProps {
  initialVehicleId?: number | null;
}

const STRATEGY_ORDER: ReadonlyArray<RouteStrategy> = [
  "shortest",
  "fastest",
  "energy_efficient",
  "balanced",
];

const STRATEGY_LABELS: Record<RouteStrategy, string> = {
  shortest: "Shortest",
  fastest: "Fastest",
  energy_efficient: "Energy-Efficient",
  balanced: "Balanced",
};

const PREVIEW_SPEED_OPTIONS = [1, 2, 5, 10] as const;
type PreviewSpeedMultiplier = (typeof PREVIEW_SPEED_OPTIONS)[number];

const DEFAULT_CORRIDOR = INDIA_CORRIDOR_PRESETS[0];

function getSafeExternalUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return null;
}

function formatDateTimeLabel(iso: string | null | undefined): string {
  if (!iso) {
    return "Unknown";
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toISOString().slice(0, 10);
}

function getClientCompatibleConnectors(
  station: ChargingStation,
  vehicle: VehicleSummary | null
): string[] {
  if (station.compatible_connectors && station.compatible_connectors.length > 0) {
    return station.compatible_connectors;
  }
  if (!vehicle?.supported_connectors || vehicle.supported_connectors.length === 0) {
    return [];
  }
  const normalizedVehicle = new Set(
    vehicle.supported_connectors.map((c) => c.trim().toLowerCase())
  );
  return station.connectors
    .map((c) => c.connector_type)
    .filter((conn) => normalizedVehicle.has(conn.trim().toLowerCase()));
}

export default function NavigateView({
  initialVehicleId = null,
}: NavigateViewProps) {
  const { isAuthenticated, token } = useAuth();

  // Catalog & Station state
  const [vehicles, setVehicles] = useState<VehicleSummary[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(
    initialVehicleId
  );
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [stations, setStations] = useState<ChargingStation[]>([]);
  const [stationLiveNotice, setStationLiveNotice] = useState<string>(
    "Static station metadata is verified separately from live occupancy; unverified stations are labeled Unknown."
  );
  const [stationAttributions, setStationAttributions] = useState<string[]>([
    "Open Charge Map (CC BY 4.0)",
  ]);
  const [stationsError, setStationsError] = useState<string | null>(null);
  const [stationFilterMode, setStationFilterMode] = useState<"all" | "compatible">(
    "all"
  );
  const [stationQuery, setStationQuery] = useState("");
  const [selectedStation, setSelectedStation] =
    useState<ChargingStation | null>(null);

  // Origin / Destination & Geocoding state
  const [originQuery, setOriginQuery] = useState(DEFAULT_CORRIDOR.origin.name);
  const [originCoord, setOriginCoord] = useState<Coordinate>({
    lat: DEFAULT_CORRIDOR.origin.lat,
    lon: DEFAULT_CORRIDOR.origin.lon,
  });
  const [originSuggestions, setOriginSuggestions] = useState<GeocodeResult[]>([]);
  const [originGeocoding, setOriginGeocoding] = useState(false);

  const [destQuery, setDestQuery] = useState(DEFAULT_CORRIDOR.destination.name);
  const [destCoord, setDestCoord] = useState<Coordinate>({
    lat: DEFAULT_CORRIDOR.destination.lat,
    lon: DEFAULT_CORRIDOR.destination.lon,
  });
  const [destSuggestions, setDestSuggestions] = useState<GeocodeResult[]>([]);
  const [destGeocoding, setDestGeocoding] = useState(false);

  const [geocodeAttribution, setGeocodeAttribution] = useState<string | null>(
    null
  );
  const [geocodeCached, setGeocodeCached] = useState<boolean>(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);

  // Route planner controls
  const [provider, setProvider] = useState<RoutingProviderName>("osrm");
  const [startingSoc, setStartingSoc] = useState<number>(80);
  const [roadCondition, setRoadCondition] = useState<RoadCondition>("highway");
  const [ambientTempC, setAmbientTempC] = useState<number>(30);
  const [payloadKg, setPayloadKg] = useState<number>(75);
  const [acEnabled, setAcEnabled] = useState<boolean>(true);

  // Route response & strategy selection
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [routePlan, setRoutePlan] = useState<RoutePlanResponse | null>(null);
  const [selectedStrategy, setSelectedStrategy] =
    useState<RouteStrategy>("energy_efficient");

  // Map 2D/3D, Style, Pick Mode, Preview & Live GPS state
  const [viewMode, setViewMode] = useState<MapViewMode>("3d");
  const [styleMode, setStyleMode] = useState<MapStyleMode>("standard");
  const [mapPickMode, setMapPickMode] = useState<MapPickMode>("none");
  const [followVehicle, setFollowVehicle] = useState<boolean>(false);

  // Map Discovery, Layers & 14-Category POI state
  const [mapSearchQuery, setMapSearchQuery] = useState("");
  const [mapSearching, setMapSearching] = useState(false);
  const [mapSearchResults, setMapSearchResults] = useState<GeocodeResult[]>([]);
  const [mapSearchError, setMapSearchError] = useState<string | null>(null);
  const [selectedMapPlace, setSelectedMapPlace] = useState<GeocodeResult | null>(null);
  const [flyToTarget, setFlyToTarget] = useState<{
    lat: number;
    lon: number;
    zoom?: number;
    nonce: number;
  } | null>(null);
  const [showEvChargers, setShowEvChargers] = useState<boolean>(true);
  const [show3dBuildings, setShow3dBuildings] = useState<boolean>(true);
  const [activePoiCategories, setActivePoiCategories] = useState<POICategory[]>([
    "hospital",
    "fuel",
    "railway",
    "bus",
    "parking",
  ]);
  const [pois, setPois] = useState<POIItem[]>([]);
  const [poisLoading, setPoisLoading] = useState(false);
  const [poisNotice, setPoisNotice] = useState<string | null>(
    "Zoom in to z11.5+ (or search a city/town) to load live OpenStreetMap POIs."
  );
  const [viewportState, setViewportState] = useState<{
    bbox: string;
    zoom: number;
  } | null>(null);
  const [navigationMode, setNavigationMode] =
    useState<NavigationMode>("preview");

  // Route preview playback state
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [previewSpeed, setPreviewSpeed] =
    useState<PreviewSpeedMultiplier>(1);
  const [previewProgress, setPreviewProgress] = useState<number>(0);

  // Live GPS navigation state
  const [isLiveGpsActive, setIsLiveGpsActive] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsPose, setGpsPose] = useState<VehiclePose | null>(null);
  const [liveProjection, setLiveProjection] =
    useState<LiveGpsRouteProjection | null>(null);
  const [gpsSpeedKmh, setGpsSpeedKmh] = useState<number | null>(null);
  const [gpsTickCount, setGpsTickCount] = useState<number>(0);

  // Saved route & station correction report modal state
  const [savingRoute, setSavingRoute] = useState<boolean>(false);
  const [saveRouteError, setSaveRouteError] = useState<string | null>(null);
  const [savedRouteRecord, setSavedRouteRecord] =
    useState<SavedRouteItem | null>(null);
  const [saveRouteNeedsAuth, setSaveRouteNeedsAuth] = useState<boolean>(false);
  const [stationReportOpen, setStationReportOpen] = useState<boolean>(false);

  const watchIdRef = useRef<number | null>(null);
  const previousGpsCoordRef = useRef<[number, number] | null>(null);
  const activeRouteCoordsRef = useRef<number[][]>([]);

  const selectedVehicle = useMemo(
    () =>
      vehicles.find((vehicle) => vehicle.id === selectedVehicleId) ??
      vehicles[0] ??
      null,
    [vehicles, selectedVehicleId]
  );

  const vehicle3DNotice = useMemo(
    () => get3DModelNotice(selectedVehicle),
    [selectedVehicle]
  );

  const routes = useMemo(() => {
    if (!routePlan?.routes) {
      return [];
    }
    return [...routePlan.routes].sort(
      (a, b) =>
        STRATEGY_ORDER.indexOf(a.strategy) - STRATEGY_ORDER.indexOf(b.strategy)
    );
  }, [routePlan]);

  const activeRoute: RouteOption | null = useMemo(
    () =>
      routes.find((route) => route.strategy === selectedStrategy) ??
      routes[0] ??
      null,
    [routes, selectedStrategy]
  );

  activeRouteCoordsRef.current = activeRoute?.geometry?.coordinates ?? [];

  const recommendedStops = useMemo(
    () => activeRoute?.charging_stops ?? [],
    [activeRoute]
  );

  // Initial catalog + India charging stations load
  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;

    async function loadInitialData() {
      setCatalogLoading(true);
      setCatalogError(null);
      setStationsError(null);

      const [vehiclesResult, stationsResult] = await Promise.allSettled([
        fetchVehicles({ limit: 100 }, controller.signal),
        fetchChargingStations({ limit: 100 }, controller.signal),
      ]);

      if (!mounted || controller.signal.aborted) {
        return;
      }

      if (vehiclesResult.status === "fulfilled") {
        const items = vehiclesResult.value.items;
        setVehicles(items);
        if (items.length > 0) {
          const preferred =
            (initialVehicleId
              ? items.find((item) => item.id === initialVehicleId)
              : null) ??
            items.find((item) => item.market_country === "India") ??
            items[0];
          setSelectedVehicleId(preferred.id);
        }
      } else {
        const reason = vehiclesResult.reason;
        if (!(reason instanceof Error && reason.name === "AbortError")) {
          setCatalogError(
            reason instanceof ApiError
              ? reason.detail
              : "Unable to load VoltPath EV catalog."
          );
        }
      }

      if (stationsResult.status === "fulfilled") {
        const stPayload = stationsResult.value;
        setStations(stPayload.items);
        if (stPayload.live_data_policy_notice) {
          setStationLiveNotice(stPayload.live_data_policy_notice);
        }
        if (stPayload.attributions?.length) {
          setStationAttributions(stPayload.attributions);
        }
        if (stPayload.items.length > 0) {
          setSelectedStation((prev) => prev ?? stPayload.items[0]);
        }
      } else {
        const reason = stationsResult.reason;
        if (!(reason instanceof Error && reason.name === "AbortError")) {
          setStationsError(
            reason instanceof ApiError
              ? reason.detail
              : "Unable to load India charging stations."
          );
        }
      }

      setCatalogLoading(false);
    }

    void loadInitialData();

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [initialVehicleId]);

  const clearActiveWatch = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== "undefined" &&
      navigator.geolocation &&
      typeof navigator.geolocation.clearWatch === "function"
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    watchIdRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearActiveWatch();
    };
  }, [clearActiveWatch]);

  // Route Preview requestAnimationFrame loop
  useEffect(() => {
    if (
      !isPlaying ||
      navigationMode !== "preview" ||
      !activeRoute?.geometry?.coordinates ||
      activeRoute.geometry.coordinates.length < 2
    ) {
      return;
    }

    let frameId = 0;
    let lastTimestamp = performance.now();

    const step = (now: number) => {
      const elapsedSec = Math.min(0.1, Math.max(0, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      const deltaProgress = (elapsedSec * previewSpeed) / 60;

      setPreviewProgress((prev) => {
        const next = prev + deltaProgress;
        if (next >= 1) {
          setIsPlaying(false);
          return 1;
        }
        return next;
      });

      frameId = window.requestAnimationFrame(step);
    };

    frameId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [isPlaying, navigationMode, previewSpeed, activeRoute]);

  const handleGeocodeSearch = useCallback(
    async (target: "origin" | "destination") => {
      const query = target === "origin" ? originQuery : destQuery;
      setGeocodeError(null);

      if (query.trim().length < 2) {
        setGeocodeError("Enter at least 2 characters to search India locations.");
        return;
      }

      if (target === "origin") {
        setOriginGeocoding(true);
      } else {
        setDestGeocoding(true);
      }

      try {
        const response = await geocodeIndiaLocation(query, {
          limit: 5,
          countrycodes: "in",
        });
        setGeocodeAttribution(response.attribution);
        setGeocodeCached(response.cached);

        if (target === "origin") {
          setOriginSuggestions(response.results);
          if (response.results.length > 0) {
            const top = response.results[0];
            setOriginCoord({ lat: top.lat, lon: top.lon });
            setOriginQuery(top.display_name);
          }
        } else {
          setDestSuggestions(response.results);
          if (response.results.length > 0) {
            const top = response.results[0];
            setDestCoord({ lat: top.lat, lon: top.lon });
            setDestQuery(top.display_name);
          }
        }

        if (response.results.length === 0) {
          setGeocodeError(
            `No India geocoding matches found for "${query.trim()}".`
          );
        }
      } catch (err) {
        setGeocodeError(
          err instanceof ApiError
            ? err.detail
            : "India location search failed. Please retry."
        );
      } finally {
        if (target === "origin") {
          setOriginGeocoding(false);
        } else {
          setDestGeocoding(false);
        }
      }
    },
    [originQuery, destQuery]
  );

  const handleSelectCorridorPreset = useCallback(
    (presetId: string) => {
      const preset = INDIA_CORRIDOR_PRESETS.find((p) => p.id === presetId);
      if (!preset) {
        return;
      }
      setOriginQuery(preset.origin.name);
      setOriginCoord({ lat: preset.origin.lat, lon: preset.origin.lon });
      setOriginSuggestions([]);
      setDestQuery(preset.destination.name);
      setDestCoord({
        lat: preset.destination.lat,
        lon: preset.destination.lon,
      });
      setDestSuggestions([]);
      setGeocodeError(null);
    },
    []
  );

  const handleSwapLocations = useCallback(() => {
    setOriginQuery(destQuery);
    setDestQuery(originQuery);
    setOriginCoord(destCoord);
    setDestCoord(originCoord);
    setOriginSuggestions([]);
    setDestSuggestions([]);
  }, [originQuery, destQuery, originCoord, destCoord]);

  const planRoutesForCoordinates = useCallback(
    async (origin: Coordinate, destination: Coordinate) => {
      if (!selectedVehicle) {
        setPlanError("Select an electric vehicle before planning routes.");
        return;
      }

      setPlanning(true);
      setPlanError(null);
      setIsPlaying(false);
      setPreviewProgress(0);
      setSaveRouteError(null);
      setSavedRouteRecord(null);
      setSaveRouteNeedsAuth(false);

      try {
        const response = await planEvRoutes({
          origin,
          destination,
          vehicle_id: selectedVehicle.id,
          provider,
          strategies: [...STRATEGY_ORDER],
          starting_soc_percent: startingSoc,
          road_condition: roadCondition,
          ambient_temp_c: ambientTempC,
          payload_kg: payloadKg,
          ac_hvac_enabled: acEnabled,
          include_charging_stops: true,
        });

        setRoutePlan(response);
        setSelectedStrategy(response.recommended_strategy);

        const recommendedRoute =
          response.routes.find(
            (r) => r.strategy === response.recommended_strategy
          ) ?? response.routes[0];
        if (recommendedRoute?.charging_stops?.length) {
          setSelectedStation(recommendedRoute.charging_stops[0].station);
        }
      } catch (err) {
        setPlanError(
          err instanceof ApiError
            ? err.detail
            : "Route planning failed. Check backend connectivity."
        );
      } finally {
        setPlanning(false);
      }
    },
    [
      selectedVehicle,
      provider,
      startingSoc,
      roadCondition,
      ambientTempC,
      payloadKg,
      acEnabled,
    ]
  );

  const handlePlanRoutes = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await planRoutesForCoordinates(originCoord, destCoord);
  };

  const handleMapPickCoordinate = useCallback(
    async (lat: number, lon: number) => {
      const target = mapPickMode;
      if (target === "none") {
        return;
      }
      const fallbackLabel = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
      const pickedCoord: Coordinate = { lat, lon };
      setMapPickMode("none");

      if (target === "origin") {
        setOriginCoord(pickedCoord);
        setOriginQuery(fallbackLabel);
        setOriginSuggestions([]);
      } else {
        setDestCoord(pickedCoord);
        setDestQuery(fallbackLabel);
        setDestSuggestions([]);
      }

      const nextOrigin = target === "origin" ? pickedCoord : originCoord;
      const nextDest = target === "destination" ? pickedCoord : destCoord;

      void reverseGeocodeIndiaLocation(lat, lon)
        .then((res) => {
          const resolvedName = res.results[0]?.display_name;
          if (res.attribution) {
            setGeocodeAttribution(res.attribution);
          }
          if (resolvedName) {
            if (target === "origin") {
              setOriginQuery(resolvedName);
            } else {
              setDestQuery(resolvedName);
            }
          }
        })
        .catch(() => {
          // Keep formatted coordinates when reverse geocoding is unavailable
        });

      await planRoutesForCoordinates(nextOrigin, nextDest);
    },
    [mapPickMode, originCoord, destCoord, planRoutesForCoordinates]
  );

  const handleClearRoute = useCallback(() => {
    setRoutePlan(null);
    setPlanError(null);
    setIsPlaying(false);
    setPreviewProgress(0);
    setMapPickMode("none");
    setSavedRouteRecord(null);
    setSaveRouteError(null);
  }, []);

  const originPoint: SelectedLocationPoint = useMemo(
    () => ({
      lat: originCoord.lat,
      lon: originCoord.lon,
      label: originQuery || `${originCoord.lat.toFixed(4)}, ${originCoord.lon.toFixed(4)}`,
    }),
    [originCoord, originQuery]
  );

  const destinationPoint: SelectedLocationPoint = useMemo(
    () => ({
      lat: destCoord.lat,
      lon: destCoord.lon,
      label: destQuery || `${destCoord.lat.toFixed(4)}, ${destCoord.lon.toFixed(4)}`,
    }),
    [destCoord, destQuery]
  );

  const handleMapDiscoverySearch = useCallback(
    async (queryOverride?: string) => {
      const q = (queryOverride ?? mapSearchQuery).trim();
      if (q.length < 2) {
        setMapSearchError("Enter at least 2 characters to search India places or POIs.");
        return;
      }
      setMapSearching(true);
      setMapSearchError(null);
      try {
        const res = await geocodeIndiaLocation(q, { limit: 6, countrycodes: "in" });
        setMapSearchResults(res.results);
        if (res.attribution) {
          setGeocodeAttribution(res.attribution);
        }
        if (res.results.length === 0) {
          setMapSearchError(`No OpenStreetMap matches found for "${q}".`);
        }
      } catch (err) {
        setMapSearchError(
          err instanceof ApiError
            ? err.detail
            : "Map search failed. Check Nominatim connectivity."
        );
      } finally {
        setMapSearching(false);
      }
    },
    [mapSearchQuery]
  );

  const jumpToCoordinates = useCallback(
    (lat: number, lon: number, label: string, zoom = 14.5) => {
      setSelectedMapPlace({
        place_id: `jump-${lat}-${lon}`,
        display_name: label,
        lat,
        lon,
        location_type: "place",
        city: null,
        state: null,
        country: "India",
      });
      setFlyToTarget((prev) => ({
        lat,
        lon,
        zoom,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
    },
    []
  );

  useEffect(() => {
    if (!viewportState) {
      return;
    }
    if (activePoiCategories.length === 0) {
      setPois([]);
      setPoisNotice("Select one or more POI categories above to display markers.");
      return;
    }
    if (viewportState.zoom < 11.5) {
      setPois([]);
      setPoisNotice("Zoom in to z11.5+ (or search a city/town) to load live OpenStreetMap POIs.");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setPoisLoading(true);
      void fetchPoisInBbox(viewportState.bbox, activePoiCategories, 120, controller.signal)
        .then((res) => {
          setPois(res.items);
          setPoisNotice(
            res.notice ??
              `${res.total} OpenStreetMap POIs loaded${res.cached ? " (cached)" : ""}.`
          );
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === "AbortError") {
            return;
          }
          setPoisNotice("Overpass POI service temporarily unavailable; map tiles remain active.");
        })
        .finally(() => setPoisLoading(false));
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [viewportState, activePoiCategories]);

  const handleSaveActiveRoute = useCallback(async () => {
    if (!activeRoute) {
      return;
    }
    setSaveRouteError(null);
    setSavedRouteRecord(null);

    if (!isAuthenticated || !token) {
      setSaveRouteNeedsAuth(true);
      return;
    }

    setSaveRouteNeedsAuth(false);
    setSavingRoute(true);
    try {
      const originLabel = (originQuery.trim() || "Origin").slice(0, 255);
      const destinationLabel = (destQuery.trim() || "Destination").slice(
        0,
        255
      );
      const routeName =
        `${originLabel} → ${destinationLabel} (${STRATEGY_LABELS[activeRoute.strategy]})`.slice(
          0,
          160
        );
      const saved = await createSavedRoute(token, {
        vehicle_id: selectedVehicle?.id ?? routePlan?.vehicle_id ?? null,
        name: routeName,
        origin_label: originLabel,
        destination_label: destinationLabel,
        origin_lat: originCoord.lat,
        origin_lon: originCoord.lon,
        destination_lat: destCoord.lat,
        destination_lon: destCoord.lon,
        route_geojson: activeRoute.geometry,
        strategy: activeRoute.strategy,
        provider: activeRoute.provider,
        distance_km: activeRoute.distance_km,
        duration_min: activeRoute.duration_min,
        predicted_kwh: activeRoute.predicted_kwh,
        calculation_method: activeRoute.calculation_method,
        starting_soc_percent: activeRoute.starting_soc_percent,
        estimated_end_soc_percent: activeRoute.remaining_soc_percent,
        notes: activeRoute.strategy_note ?? null,
      });
      setSavedRouteRecord(saved);
    } catch (err) {
      setSaveRouteError(
        err instanceof ApiError
          ? err.detail
          : "Unable to save route to your VoltPath Dashboard."
      );
    } finally {
      setSavingRoute(false);
    }
  }, [
    activeRoute,
    isAuthenticated,
    token,
    originQuery,
    destQuery,
    selectedVehicle,
    routePlan,
    originCoord.lat,
    originCoord.lon,
    destCoord.lat,
    destCoord.lon,
  ]);

  const handlePlayPausePreview = useCallback(() => {
    if (navigationMode !== "preview") {
      clearActiveWatch();
      setIsLiveGpsActive(false);
      setNavigationMode("preview");
    }
    setGpsError(null);
    setIsPlaying((prev) => {
      if (!prev && previewProgress >= 1) {
        setPreviewProgress(0);
      }
      return !prev;
    });
  }, [navigationMode, clearActiveWatch, previewProgress]);

  const handleResetPreview = useCallback(() => {
    setIsPlaying(false);
    setPreviewProgress(0);
    setNavigationMode("preview");
  }, []);

  const handleReturnToPreview = useCallback(() => {
    clearActiveWatch();
    setIsLiveGpsActive(false);
    setGpsError(null);
    setNavigationMode("preview");
  }, [clearActiveWatch]);

  const handleToggleLiveGps = useCallback(() => {
    if (isLiveGpsActive) {
      clearActiveWatch();
      setIsLiveGpsActive(false);
      setNavigationMode("preview");
      return;
    }

    setIsPlaying(false);
    setGpsError(null);
    setNavigationMode("live_gps");
    previousGpsCoordRef.current = null;

    if (typeof window !== "undefined" && !window.isSecureContext) {
      setIsLiveGpsActive(false);
      setGpsError(
        "Live GPS Navigation requires a secure context (HTTPS or localhost). Return to Route Preview or switch to a secure URL."
      );
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.geolocation ||
      typeof navigator.geolocation.watchPosition !== "function"
    ) {
      setIsLiveGpsActive(false);
      setGpsError(
        "Browser Geolocation API is unavailable in this environment. Return to Route Preview."
      );
      return;
    }

    setIsLiveGpsActive(true);
    setFollowVehicle(true);

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        const coords = activeRouteCoordsRef.current;

        const projection = projectLiveGpsOntoRoute(
          lat,
          lon,
          coords,
          position.coords.heading,
          previousGpsCoordRef.current
        );
        previousGpsCoordRef.current = [lon, lat];

        setGpsPose({
          lon,
          lat,
          bearingDeg: projection.bearingDeg,
        });
        setLiveProjection(projection);
        setGpsSpeedKmh(
          typeof position.coords.speed === "number" &&
            Number.isFinite(position.coords.speed) &&
            position.coords.speed >= 0
            ? position.coords.speed * 3.6
            : null
        );
        setGpsTickCount((count) => count + 1);
      },
      (error) => {
        clearActiveWatch();
        setIsLiveGpsActive(false);

        let message = "Live GPS tracking failed.";
        if (error.code === 1) {
          message =
            "Location permission denied (PERMISSION_DENIED). Allow location access or return to Route Preview.";
        } else if (error.code === 2) {
          message =
            "GPS position unavailable (POSITION_UNAVAILABLE). Check device GPS or return to Route Preview.";
        } else if (error.code === 3) {
          message =
            "GPS location request timed out (TIMEOUT). Retry or return to Route Preview.";
        } else if (error.message) {
          message = error.message;
        }
        setGpsError(message);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 15000,
      }
    );

    watchIdRef.current = watchId;
  }, [isLiveGpsActive, clearActiveWatch]);

  // Compute live vehicle pose & client-side telemetry without any network calls.
  const telemetry = useMemo(() => {
    const coords = activeRoute?.geometry?.coordinates ?? [];

    if (navigationMode === "live_gps" && gpsPose) {
      const ratio = liveProjection?.progressRatio ?? 0;
      const totalKm = activeRoute?.distance_km ?? 0;
      const distanceCoveredKm = totalKm * ratio;
      const remainingDistanceKm = Math.max(0, totalKm - distanceCoveredKm);
      const energyUsedKwh = (activeRoute?.predicted_kwh ?? 0) * ratio;
      const projectedSocPercent =
        activeRoute && activeRoute.battery_consumed_percent !== null
          ? Math.max(
              0,
              Math.min(
                100,
                activeRoute.starting_soc_percent -
                  activeRoute.battery_consumed_percent * ratio
              )
            )
          : startingSoc;

      return {
        pose: gpsPose,
        distanceCoveredKm,
        remainingDistanceKm,
        energyUsedKwh,
        projectedSocPercent,
        bearingDeg: gpsPose.bearingDeg,
        speedKmh: gpsSpeedKmh ?? 0,
        progressRatio: ratio,
        offRouteKm: liveProjection?.distanceFromRouteKm ?? 0,
      };
    }

    if (coords.length >= 2 && activeRoute) {
      const interp = interpolateAlongRoute(coords, previewProgress);
      const distanceCoveredKm = activeRoute.distance_km * previewProgress;
      const remainingDistanceKm = Math.max(
        0,
        activeRoute.distance_km - distanceCoveredKm
      );
      const energyUsedKwh = activeRoute.predicted_kwh * previewProgress;
      const projectedSocPercent =
        activeRoute.battery_consumed_percent !== null
          ? Math.max(
              0,
              Math.min(
                100,
                activeRoute.starting_soc_percent -
                  activeRoute.battery_consumed_percent * previewProgress
              )
            )
          : null;

      return {
        pose: {
          lon: interp.lon,
          lat: interp.lat,
          bearingDeg: interp.bearingDeg,
        },
        distanceCoveredKm,
        remainingDistanceKm,
        energyUsedKwh,
        projectedSocPercent,
        bearingDeg: interp.bearingDeg,
        speedKmh: isPlaying ? activeRoute.average_speed_kmh : 0,
        progressRatio: previewProgress,
        offRouteKm: 0,
      };
    }

    return {
      pose: {
        lon: originCoord.lon,
        lat: originCoord.lat,
        bearingDeg: 0,
      },
      distanceCoveredKm: 0,
      remainingDistanceKm: activeRoute?.distance_km ?? 0,
      energyUsedKwh: 0,
      projectedSocPercent: startingSoc,
      bearingDeg: 0,
      speedKmh: 0,
      progressRatio: 0,
      offRouteKm: 0,
    };
  }, [
    activeRoute,
    navigationMode,
    gpsPose,
    liveProjection,
    gpsSpeedKmh,
    previewProgress,
    isPlaying,
    startingSoc,
    originCoord.lon,
    originCoord.lat,
  ]);

  const filteredStations = useMemo(() => {
    const q = stationQuery.trim().toLowerCase();
    return stations.filter((station) => {
      if (stationFilterMode === "compatible") {
        const compat = getClientCompatibleConnectors(station, selectedVehicle);
        if (compat.length === 0) {
          return false;
        }
      }
      if (!q) {
        return true;
      }
      const haystack = [
        station.name,
        station.operator,
        station.city,
        station.state,
        station.address,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [stations, stationFilterMode, stationQuery, selectedVehicle]);

  return (
    <div className="mx-auto max-w-7xl space-y-3 px-2 py-3 sm:space-y-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Header & 3D Vehicle Model Notice */}
      <header className="rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-slate-900/90 via-[#081028] to-[#050816] p-3 sm:rounded-3xl sm:p-6">
        <div className="flex flex-col gap-2.5 sm:gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1 sm:space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 transition-colors hover:text-cyan-200"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>VoltPath Home</span>
              </Link>
              <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-300 sm:px-3 sm:text-[11px]">
                Modules 4–7 • 2D/3D India Navigation
              </span>
            </div>

            <h1 className="text-lg font-extrabold tracking-tight text-white sm:text-3xl">
              VoltPath Smart EV Navigation (India)
            </h1>
            <p className="hidden max-w-3xl text-sm text-slate-300 sm:block">
              Decoupled backend route strategy comparison, static-vs-live honest
              India charging station discovery, and interactive MapLibre 2D/3D +
              Three.js vehicle navigation.
            </p>
          </div>

          {/* 3D Vehicle Model Disclosure Banner */}
          <div
            data-testid="vehicle-3d-notice-banner"
            className={`max-w-md rounded-xl border p-2.5 text-xs sm:rounded-2xl sm:p-4 ${
              vehicle3DNotice.isGenericFallback
                ? "border-amber-500/40 bg-amber-500/10 text-amber-100"
                : "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
            }`}
          >
            <div className="flex items-start gap-2 sm:gap-2.5">
              <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300 sm:h-4 sm:w-4" />
              <div className="space-y-0.5 sm:space-y-1">
                <p className="font-semibold text-slate-50">
                  {vehicle3DNotice.label}
                </p>
                <p className="hidden text-[11px] text-slate-300 sm:block">
                  Category: {vehicle3DNotice.categoryLabel} •{" "}
                  {vehicle3DNotice.licenseNotice}
                </p>
              </div>
            </div>
          </div>
        </div>
      </header>

      {(catalogError || stationsError) && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200"
        >
          {catalogError && <p>{catalogError}</p>}
          {stationsError && <p>{stationsError}</p>}
        </div>
      )}

      {/* Main Split Workspace: Map first on mobile, Planner Sidebar first on desktop */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-[400px_1fr]">
        {/* Left Column: EV Selector, India Search, Routing Parameters & Strategy Cards */}
        <aside className="order-2 space-y-5 lg:order-1">
          {/* EV Selection */}
          <section className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-200">
                <Zap className="h-4 w-4 text-cyan-300" />
                <span>1. Select EV Profile</span>
              </h2>
              {selectedVehicle && (
                <Link
                  href={`/estimate?vehicleId=${selectedVehicle.id}`}
                  className="text-xs font-medium text-cyan-300 hover:text-cyan-200"
                >
                  Open Estimator →
                </Link>
              )}
            </div>

            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-slate-300">
                Electric Vehicle (All 8 Categories)
              </span>
              <select
                aria-label="Select Electric Vehicle"
                disabled={catalogLoading || vehicles.length === 0}
                value={selectedVehicle?.id ?? ""}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  if (Number.isInteger(id) && id > 0) {
                    setSelectedVehicleId(id);
                  }
                }}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                {vehicles.length === 0 ? (
                  <option value="">
                    {catalogLoading ? "Loading EV catalog..." : "No EVs available"}
                  </option>
                ) : (
                  vehicles.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      [{VEHICLE_CATEGORY_LABELS[ev.category] ?? ev.category}]{" "}
                      {ev.make} {ev.model}
                      {ev.variant ? ` (${ev.variant})` : ""}
                    </option>
                  ))
                )}
              </select>
            </label>

            {selectedVehicle && (
              <div className="space-y-3">
                <VehiclePhoto
                  make={selectedVehicle.make}
                  model={selectedVehicle.model}
                  imageUrl={selectedVehicle.image_url}
                  imageSourceUrl={selectedVehicle.image_source_url}
                  imageAttribution={selectedVehicle.image_attribution}
                  imageLicense={selectedVehicle.image_license}
                  compact
                />
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-[11px]">
                  <div>
                    <p className="text-slate-400">Usable / Gross</p>
                    <p className="font-semibold text-slate-100">
                      {selectedVehicle.usable_battery_kwh ??
                        selectedVehicle.battery_capacity_kwh ??
                        "Unknown"}{" "}
                      kWh
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Claimed Range</p>
                    <p className="font-semibold text-slate-100">
                      {selectedVehicle.claimed_range_km
                        ? `${selectedVehicle.claimed_range_km} km`
                        : "Unknown"}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Connectors</p>
                    <p className="truncate font-semibold text-cyan-200">
                      {selectedVehicle.supported_connectors?.join(", ") || "Unknown"}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* India Location Search & Route Planner Form */}
          <form
            onSubmit={handlePlanRoutes}
            className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-200">
                <Route className="h-4 w-4 text-cyan-300" />
                <span>2. India Route Planner</span>
              </h2>
              <button
                type="button"
                onClick={handleSwapLocations}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200"
              >
                <ArrowUpDown className="h-3 w-3" />
                <span>Swap</span>
              </button>
            </div>

            {/* 1-Click India Corridor Presets */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-slate-400">
                Quick India EV Corridors
              </p>
              <div className="flex flex-wrap gap-1.5">
                {INDIA_CORRIDOR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectCorridorPreset(preset.id)}
                    className="rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-cyan-200"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Origin India Geocoder */}
            <div className="space-y-1.5">
              <label
                htmlFor="origin-location-input"
                className="block text-xs font-medium text-slate-300"
              >
                Origin (India)
              </label>
              <div className="flex gap-2">
                <input
                  id="origin-location-input"
                  aria-label="Origin location"
                  type="text"
                  value={originQuery}
                  onChange={(e) => setOriginQuery(e.target.value)}
                  placeholder="e.g., Bengaluru, Karnataka"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={originGeocoding}
                  onClick={() => void handleGeocodeSearch("origin")}
                  aria-label="Search Origin"
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>{originGeocoding ? "..." : "Find"}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-mono text-slate-400">
                  Coords: {originCoord.lat.toFixed(4)}, {originCoord.lon.toFixed(4)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setMapPickMode((prev) => (prev === "origin" ? "none" : "origin"))
                  }
                  className={`rounded-lg border px-2 py-0.5 font-medium transition-colors ${
                    mapPickMode === "origin"
                      ? "border-emerald-400 bg-emerald-500 text-slate-950"
                      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                  }`}
                >
                  {mapPickMode === "origin" ? "Click Map for Start…" : "Select Start on Map"}
                </button>
              </div>
              {originSuggestions.length > 0 && (
                <ul
                  aria-label="Origin search results"
                  className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 p-1.5 text-xs"
                >
                  {originSuggestions.map((item) => (
                    <li key={item.place_id}>
                      <button
                        type="button"
                        onClick={() => {
                          setOriginQuery(item.display_name);
                          setOriginCoord({ lat: item.lat, lon: item.lon });
                          setOriginSuggestions([]);
                        }}
                        className="w-full rounded-lg px-2 py-1.5 text-left text-slate-200 hover:bg-slate-800 hover:text-cyan-200"
                      >
                        {item.display_name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Destination India Geocoder */}
            <div className="space-y-1.5">
              <label
                htmlFor="destination-location-input"
                className="block text-xs font-medium text-slate-300"
              >
                Destination (India)
              </label>
              <div className="flex gap-2">
                <input
                  id="destination-location-input"
                  aria-label="Destination location"
                  type="text"
                  value={destQuery}
                  onChange={(e) => setDestQuery(e.target.value)}
                  placeholder="e.g., Mysuru, Karnataka"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={destGeocoding}
                  onClick={() => void handleGeocodeSearch("destination")}
                  aria-label="Search Destination"
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>{destGeocoding ? "..." : "Find"}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-mono text-slate-400">
                  Coords: {destCoord.lat.toFixed(4)}, {destCoord.lon.toFixed(4)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setMapPickMode((prev) =>
                      prev === "destination" ? "none" : "destination"
                    )
                  }
                  className={`rounded-lg border px-2 py-0.5 font-medium transition-colors ${
                    mapPickMode === "destination"
                      ? "border-rose-400 bg-rose-500 text-white"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                  }`}
                >
                  {mapPickMode === "destination"
                    ? "Click Map for Dest…"
                    : "Select Destination on Map"}
                </button>
              </div>
              {destSuggestions.length > 0 && (
                <ul
                  aria-label="Destination search results"
                  className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 p-1.5 text-xs"
                >
                  {destSuggestions.map((item) => (
                    <li key={item.place_id}>
                      <button
                        type="button"
                        onClick={() => {
                          setDestQuery(item.display_name);
                          setDestCoord({ lat: item.lat, lon: item.lon });
                          setDestSuggestions([]);
                        }}
                        className="w-full rounded-lg px-2 py-1.5 text-left text-slate-200 hover:bg-slate-800 hover:text-cyan-200"
                      >
                        {item.display_name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {geocodeAttribution && (
              <p className="text-[11px] text-slate-400">
                Geocoding: {geocodeAttribution}
                {geocodeCached ? " (cached)" : ""}
              </p>
            )}

            {geocodeError && (
              <div
                role="alert"
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200"
              >
                {geocodeError}
              </div>
            )}

            {/* Trip & Provider Options */}
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-slate-300">Start SoC (%)</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={startingSoc}
                  onChange={(e) =>
                    setStartingSoc(
                      Math.min(100, Math.max(1, Number(e.target.value) || 1))
                    )
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-slate-300">
                  Routing Provider
                </span>
                <select
                  aria-label="Routing Provider"
                  value={provider}
                  onChange={(e) =>
                    setProvider(e.target.value as RoutingProviderName)
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="osrm">OSRM (Dev / OSM)</option>
                  <option value="openrouteservice">
                    OpenRouteService (Elevation)
                  </option>
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-slate-300">
                  Road Condition
                </span>
                <select
                  aria-label="Road Condition"
                  value={roadCondition}
                  onChange={(e) =>
                    setRoadCondition(e.target.value as RoadCondition)
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                >
                  {ROAD_CONDITION_OPTIONS.map((opt) => (
                    <option key={opt.slug} value={opt.slug}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-slate-300">
                  Ambient Temp (°C)
                </span>
                <input
                  type="number"
                  min={-20}
                  max={55}
                  value={ambientTempC}
                  onChange={(e) =>
                    setAmbientTempC(Number(e.target.value) || 0)
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={acEnabled}
                  onChange={(e) => setAcEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-cyan-400"
                />
                <span>AC / HVAC Enabled</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-300">
                <span>Payload (kg)</span>
                <input
                  type="number"
                  min={0}
                  max={25000}
                  value={payloadKg}
                  onChange={(e) =>
                    setPayloadKg(Math.max(0, Number(e.target.value) || 0))
                  }
                  className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                />
              </label>
            </div>

            {planError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"
              >
                {planError}
              </div>
            )}

            <button
              type="submit"
              disabled={planning || !selectedVehicle}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Navigation className="h-4 w-4" />
              <span>{planning ? "Planning India EV Routes..." : "Plan EV Routes"}</span>
            </button>
          </form>

          {/* Route Strategy Comparison Cards */}
          {routes.length > 0 && (
            <section
              aria-label="Route Strategy Comparison"
              className="space-y-3 rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
                  3. Compare 4 Strategies
                </h2>
                {routePlan && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      routePlan.cached
                        ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : "border border-slate-700 bg-slate-950 text-slate-300"
                    }`}
                  >
                    {routePlan.cached ? "Cached Route" : "Live Provider Plan"}
                  </span>
                )}
              </div>

              <div className="space-y-2.5">
                {routes.map((route) => {
                  const isSelected = route.strategy === activeRoute?.strategy;
                  return (
                    <button
                      key={route.strategy}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedStrategy(route.strategy);
                        setIsPlaying(false);
                        setPreviewProgress(0);
                        setSaveRouteError(null);
                        setSavedRouteRecord(null);
                        setSaveRouteNeedsAuth(false);
                      }}
                      className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                        isSelected
                          ? "border-cyan-400 bg-cyan-500/10"
                          : "border-slate-800 bg-slate-950/70 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-50">
                          {STRATEGY_LABELS[route.strategy]}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {route.is_recommended && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <Sparkles className="h-3 w-3" />
                              <span>Recommended</span>
                            </span>
                          )}
                          {route.low_battery_warning && (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                              Low SoC Warning
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <p className="text-[10px] text-slate-400">Distance / Time</p>
                          <p className="font-semibold text-slate-100">
                            {route.distance_km.toFixed(1)} km •{" "}
                            {Math.round(route.duration_min)} min
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-400">Energy</p>
                          <p className="font-semibold text-cyan-200">
                            {route.predicted_kwh.toFixed(2)} kWh
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {route.provenance_label}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-400">Remaining SoC</p>
                          <p
                            className={`font-semibold ${
                              route.insufficient_battery
                                ? "text-rose-300"
                                : route.low_battery_warning
                                  ? "text-amber-300"
                                  : "text-emerald-300"
                            }`}
                          >
                            {route.remaining_soc_percent !== null
                              ? `${route.remaining_soc_percent.toFixed(1)}%`
                              : "Unknown"}
                          </p>
                        </div>
                      </div>

                      <div className="mt-2 flex items-start gap-1.5 text-[11px] text-slate-400">
                        <Mountain className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                        <span>
                          {route.elevation_available
                            ? `Elevation: +${Math.round(route.elevation_gain_m ?? 0)} m / -${Math.round(route.elevation_loss_m ?? 0)} m`
                            : route.elevation_disclosure ??
                              "Elevation unavailable from OSRM public profile."}
                        </span>
                      </div>

                      {route.strategy_note && (
                        <p className="mt-1 text-[11px] text-slate-400">
                          {route.strategy_note}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>

              {activeRoute && (
                <div className="space-y-2 border-t border-slate-800/80 pt-3">
                  <button
                    type="button"
                    disabled={savingRoute}
                    onClick={() => void handleSaveActiveRoute()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-bold text-cyan-200 transition-colors hover:bg-cyan-500/20 disabled:opacity-50"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {savingRoute
                        ? "Saving Route..."
                        : "Save Route to Dashboard"}
                    </span>
                  </button>

                  {(!isAuthenticated || saveRouteNeedsAuth) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px] text-slate-300">
                      <span>
                        {saveRouteNeedsAuth
                          ? "Sign in to save this planned route to your VoltPath Dashboard."
                          : "Sign in to save routes to your Dashboard."}
                      </span>
                      <Link
                        href="/auth?next=/navigate"
                        className="font-semibold text-cyan-300 underline underline-offset-2 hover:text-cyan-200"
                      >
                        Sign In
                      </Link>
                    </div>
                  )}

                  {saveRouteError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200"
                    >
                      {saveRouteError}
                    </div>
                  )}

                  {savedRouteRecord && (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
                    >
                      <span>Route saved to your VoltPath Dashboard.</span>
                      <Link
                        href="/dashboard"
                        className="font-bold text-emerald-100 underline underline-offset-2 hover:text-white"
                      >
                        View in Dashboard →
                      </Link>
                    </div>
                  )}
                </div>
              )}

              {routePlan?.api_policy_notice && (
                <p className="text-[11px] text-slate-400">
                  {routePlan.api_policy_notice}
                </p>
              )}
            </section>
          )}
        </aside>

        {/* Right Column: Interactive Map, 2D/3D + Playback + Live GPS Controls, Telemetry & Chargers */}
        <div className="order-1 space-y-4 sm:space-y-5 lg:order-2">
          {/* Map Toolbar + MapLibre Canvas (Map appears first on mobile) */}
          <section className="flex flex-col gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/50 p-1.5 sm:gap-4 sm:p-4">
            <div className="order-2 space-y-4 p-2 sm:p-0 lg:order-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* 2D / 3D Map Toggle */}
              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Map view dimension"
                  className="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-1"
                >
                  <button
                    type="button"
                    aria-pressed={viewMode === "2d"}
                    onClick={() => setViewMode("2d")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      viewMode === "2d"
                        ? "bg-cyan-400 text-slate-950"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    2D Map
                  </button>
                  <button
                    type="button"
                    aria-pressed={viewMode === "3d"}
                    onClick={() => setViewMode("3d")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      viewMode === "3d"
                        ? "bg-cyan-400 text-slate-950"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    3D Map
                  </button>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={followVehicle}
                    onChange={(e) => setFollowVehicle(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-cyan-400"
                  />
                  <span>Follow 3D Vehicle</span>
                </label>
              </div>

              {/* Live GPS Navigation Button */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={isLiveGpsActive}
                  onClick={handleToggleLiveGps}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                    isLiveGpsActive
                      ? "border border-emerald-400 bg-emerald-500/20 text-emerald-200"
                      : "border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
                  }`}
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                  <span>
                    {isLiveGpsActive
                      ? "Stop Live GPS"
                      : "Start Live GPS Navigation"}
                  </span>
                </button>
              </div>
            </div>

            {/* Route Preview Playback Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/75 p-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!activeRoute || navigationMode === "live_gps"}
                  onClick={handlePlayPausePreview}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      <span>Pause Preview</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>Play Preview</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!activeRoute}
                  onClick={handleResetPreview}
                  aria-label="Reset Preview"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>

              <div className="flex min-w-[200px] flex-1 items-center gap-3">
                <input
                  type="range"
                  aria-label="Route preview progress"
                  min={0}
                  max={100}
                  step={0.5}
                  disabled={!activeRoute || navigationMode === "live_gps"}
                  value={Math.round(telemetry.progressRatio * 100 * 2) / 2}
                  onChange={(e) => {
                    const ratio = Math.min(
                      1,
                      Math.max(0, Number(e.target.value) / 100)
                    );
                    setIsPlaying(false);
                    setPreviewProgress(ratio);
                  }}
                  className="h-1.5 w-full cursor-pointer accent-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
                />
                <span className="w-12 text-right font-mono text-xs text-cyan-200">
                  {Math.round(telemetry.progressRatio * 100)}%
                </span>
              </div>

              <div
                role="group"
                aria-label="Preview playback speed"
                className="flex items-center gap-1"
              >
                {PREVIEW_SPEED_OPTIONS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    aria-pressed={previewSpeed === spd}
                    onClick={() => setPreviewSpeed(spd)}
                    className={`rounded-lg px-2 py-1 text-xs font-semibold ${
                      previewSpeed === spd
                        ? "bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/60"
                        : "bg-slate-900 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            {isLiveGpsActive && (
              <div
                data-testid="live-gps-status-banner"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                  <span>
                    Live GPS Mode Active (local client projection — zero routing
                    or geocoding API polling per GPS tick • {gpsTickCount}{" "}
                    updates)
                  </span>
                </div>
                {telemetry.offRouteKm > 0.5 && (
                  <span className="font-semibold text-amber-200">
                    Off-route by {telemetry.offRouteKm.toFixed(2)} km (manual
                    re-plan)
                  </span>
                )}
              </div>
            )}

            {gpsError && (
              <div
                role="alert"
                data-testid="gps-error-alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  <span>{gpsError}</span>
                </div>
                <button
                  type="button"
                  onClick={handleReturnToPreview}
                  className="rounded-lg border border-rose-400/50 bg-rose-500/20 px-3 py-1.5 font-semibold text-rose-100 hover:bg-rose-500/30"
                >
                  Return to Route Preview
                </button>
              </div>
            )}

            {/* Map Search & Discovery + 14 Toggleable POI Categories */}
            <div className="space-y-2.5 rounded-2xl border border-slate-800/90 bg-slate-950/80 p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex min-w-[220px] flex-1 gap-2">
                  <input
                    type="text"
                    aria-label="Search cities, towns, villages, landmarks, or businesses"
                    value={mapSearchQuery}
                    onChange={(e) => setMapSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleMapDiscoverySearch();
                      }
                    }}
                    placeholder="Search Ahmedabad, Jamnagar, villages, hospitals, petrol pumps..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={mapSearching}
                    onClick={() => void handleMapDiscoverySearch()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>{mapSearching ? "Searching…" : "Explore"}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {[
                    { label: "Ahmedabad", lat: 23.0225, lon: 72.5714, zoom: 14.5 },
                    { label: "Jamnagar", lat: 22.4707, lon: 70.0577, zoom: 14.5 },
                    { label: "Anand (Town)", lat: 22.5645, lon: 72.9289, zoom: 14.2 },
                    { label: "Luvarsar", lat: 22.4167, lon: 70.0167, zoom: 14.2 },
                    { label: "Dholavira (Rural)", lat: 23.8861, lon: 70.2128, zoom: 13.5 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        jumpToCoordinates(preset.lat, preset.lon, preset.label, preset.zoom)
                      }
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-medium text-slate-200 hover:border-cyan-400 hover:text-cyan-200"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {mapSearchError && (
                <p role="alert" className="text-[11px] text-rose-300">
                  {mapSearchError}
                </p>
              )}

              {mapSearchResults.length > 0 && (
                <ul
                  aria-label="Map discovery search results"
                  className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/90 p-1.5 text-xs"
                >
                  {mapSearchResults.map((item) => (
                    <li key={item.place_id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMapPlace(item);
                          setMapSearchResults([]);
                          setFlyToTarget((prev) => ({
                            lat: item.lat,
                            lon: item.lon,
                            zoom: 14.5,
                            nonce: (prev?.nonce ?? 0) + 1,
                          }));
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800 hover:text-cyan-200"
                      >
                        <span className="truncate">{item.display_name}</span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">
                          {item.lat.toFixed(3)}, {item.lon.toFixed(3)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {selectedMapPlace && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs">
                  <div>
                    <p className="font-semibold text-cyan-100">
                      {selectedMapPlace.display_name}
                    </p>
                    <p className="font-mono text-[10px] text-cyan-200/80">
                      {selectedMapPlace.lat.toFixed(5)}, {selectedMapPlace.lon.toFixed(5)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOriginCoord({
                          lat: selectedMapPlace.lat,
                          lon: selectedMapPlace.lon,
                        });
                        setOriginQuery(selectedMapPlace.display_name);
                      }}
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
                    >
                      Set Start
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextDest = {
                          lat: selectedMapPlace.lat,
                          lon: selectedMapPlace.lon,
                        };
                        setDestCoord(nextDest);
                        setDestQuery(selectedMapPlace.display_name);
                        void planRoutesForCoordinates(originCoord, nextDest);
                      }}
                      className="rounded-lg border border-cyan-500/40 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/30"
                    >
                      Directions
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedMapPlace(null)}
                      className="text-slate-400 hover:text-white"
                      aria-label="Dismiss selected place"
                    >
                      ×
                    </button>
                  </div>
                </div>
              )}

              {/* Toggleable Map Layers & 14 POI Categories */}
              <div className="space-y-1.5 border-t border-slate-800/80 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold uppercase tracking-wider text-slate-400">
                    Map Layers &amp; POI Filters (14 Categories)
                  </span>
                  <span className="text-slate-400">
                    {poisLoading ? "Loading OpenStreetMap POIs…" : poisNotice}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <button
                    type="button"
                    aria-pressed={showEvChargers}
                    onClick={() => setShowEvChargers((prev) => !prev)}
                    className={`rounded-full border px-2.5 py-0.5 font-medium transition-colors ${
                      showEvChargers
                        ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                        : "border-slate-700 bg-slate-900 text-slate-400"
                    }`}
                  >
                    ⚡ EV Chargers
                  </button>
                  <button
                    type="button"
                    aria-pressed={show3dBuildings}
                    onClick={() => setShow3dBuildings((prev) => !prev)}
                    className={`rounded-full border px-2.5 py-0.5 font-medium transition-colors ${
                      show3dBuildings
                        ? "border-indigo-400 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-900 text-slate-400"
                    }`}
                  >
                    3D Buildings
                  </button>
                  {POI_CATEGORY_META.map((cat) => {
                    const active = activePoiCategories.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setActivePoiCategories((prev) =>
                            prev.includes(cat.id)
                              ? prev.filter((item) => item !== cat.id)
                              : [...prev, cat.id]
                          )
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium transition-colors ${
                          active
                            ? "border-slate-500 bg-slate-800 text-slate-100"
                            : "border-slate-800 bg-slate-950 text-slate-500 hover:text-slate-300"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span>{cat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            </div>

            {/* MapLibre + Three.js Canvas */}
            <div className="order-1 lg:order-2">
            <IndiaMapCanvas
              viewMode={viewMode}
              styleMode={styleMode}
              onStyleModeChange={setStyleMode}
              onViewModeChange={setViewMode}
              routes={routes}
              selectedStrategy={activeRoute?.strategy ?? selectedStrategy}
              stations={filteredStations}
              recommendedStops={recommendedStops}
              vehiclePose={telemetry.pose}
              vehicleCategory={
                selectedVehicle?.model_3d_category ??
                selectedVehicle?.category ??
                "car"
              }
              vehicleAssetUrl={selectedVehicle?.model_3d_asset_url ?? null}
              followVehicle={followVehicle}
              mapPickMode={mapPickMode}
              onMapPickModeChange={setMapPickMode}
              onMapPickCoordinate={(lat, lon) => void handleMapPickCoordinate(lat, lon)}
              originPoint={originPoint}
              destinationPoint={destinationPoint}
              onClearRoute={handleClearRoute}
              pois={pois}
              showEvChargers={showEvChargers}
              show3dBuildings={show3dBuildings}
              flyToTarget={flyToTarget}
              onViewportChange={(bbox, zoom) => setViewportState({ bbox, zoom })}
              onSelectPoiAsOrigin={(poi) => {
                setOriginCoord({ lat: poi.lat, lon: poi.lon });
                setOriginQuery(poi.name);
              }}
              onSelectPoiAsDestination={(poi) => {
                const nextDest = { lat: poi.lat, lon: poi.lon };
                setDestCoord(nextDest);
                setDestQuery(poi.name);
                void planRoutesForCoordinates(originCoord, nextDest);
              }}
              onSelectStation={(station) => setSelectedStation(station)}
            />
            </div>

            {/* Live Telemetry HUD */}
            <div className="order-3">
            <div
              data-testid="live-telemetry-hud"
              aria-label="Live Navigation Telemetry"
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
            >
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                <p className="text-[11px] text-slate-400">Distance Covered</p>
                <p
                  data-testid="telemetry-distance-covered"
                  className="mt-1 text-base font-bold text-slate-50"
                >
                  {telemetry.distanceCoveredKm.toFixed(1)} km
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                <p className="text-[11px] text-slate-400">Remaining Distance</p>
                <p
                  data-testid="telemetry-remaining-distance"
                  className="mt-1 text-base font-bold text-slate-50"
                >
                  {telemetry.remainingDistanceKm.toFixed(1)} km
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                <p className="text-[11px] text-slate-400">Energy Used (Est.)</p>
                <p
                  data-testid="telemetry-energy-used"
                  className="mt-1 text-base font-bold text-cyan-300"
                >
                  {telemetry.energyUsedKwh.toFixed(2)} kWh
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                <p className="text-[11px] text-slate-400">
                  Projected Remaining SoC
                </p>
                <p
                  data-testid="telemetry-remaining-soc"
                  className="mt-1 text-base font-bold text-emerald-300"
                >
                  {telemetry.projectedSocPercent !== null
                    ? `${telemetry.projectedSocPercent.toFixed(1)}%`
                    : "Unknown"}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                <p className="text-[11px] text-slate-400">Bearing</p>
                <p
                  data-testid="telemetry-bearing"
                  className="mt-1 flex items-center gap-1 text-base font-bold text-slate-100"
                >
                  <Compass className="h-4 w-4 text-cyan-300" />
                  <span>{Math.round(telemetry.bearingDeg)}°</span>
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                <p className="text-[11px] text-slate-400">Speed</p>
                <p
                  data-testid="telemetry-speed"
                  className="mt-1 flex items-center gap-1 text-base font-bold text-slate-100"
                >
                  <Gauge className="h-4 w-4 text-cyan-300" />
                  <span>{telemetry.speedKmh.toFixed(0)} km/h</span>
                </p>
              </div>
            </div>
            </div>
          </section>

          {/* Corridor Stop Recommendations (when SoC drops below safety buffer) */}
          {activeRoute &&
            (activeRoute.charging_stop_needed ||
              recommendedStops.length > 0) && (
              <section
                data-testid="recommended-charging-stops"
                className="rounded-2xl border border-emerald-500/30 bg-emerald-950/15 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-emerald-300">
                    <BatteryCharging className="h-4 w-4" />
                    <span>Corridor Charging Stop Recommendations</span>
                  </h2>
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200">
                    {activeRoute.charging_stop_needed
                      ? "Stop Recommended (Safety Buffer)"
                      : "Corridor Options"}
                  </span>
                </div>

                {activeRoute.charging_warnings.length > 0 && (
                  <div className="space-y-1 text-xs text-amber-200">
                    {activeRoute.charging_warnings.map((warn, idx) => (
                      <p key={idx}>{warn}</p>
                    ))}
                  </div>
                )}

                {recommendedStops.length > 0 ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    {recommendedStops.map((stop) => (
                      <button
                        key={stop.station.id}
                        type="button"
                        onClick={() => setSelectedStation(stop.station)}
                        className="rounded-xl border border-emerald-500/30 bg-slate-950/80 p-3.5 text-left text-xs transition-colors hover:border-cyan-400"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-50">
                              {stop.station.name}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {stop.station.operator ?? "Operator Unknown"} •{" "}
                              {[stop.station.city, stop.station.state]
                                .filter(Boolean)
                                .join(", ")}
                            </p>
                          </div>
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                            {stop.station.is_live_verified
                              ? `Live: ${stop.station.availability_status}`
                              : "Live Unverified / Unknown"}
                          </span>
                        </div>

                        <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11px]">
                          <div>
                            <p className="text-slate-400">Progress / Detour</p>
                            <p className="font-semibold text-slate-100">
                              {stop.route_progress_km.toFixed(1)} km (+
                              {stop.detour_km.toFixed(1)} km)
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-400">Arrival → Target</p>
                            <p className="font-semibold text-emerald-300">
                              {stop.projected_arrival_soc_percent.toFixed(1)}% →{" "}
                              {stop.recommended_charge_to_soc_percent.toFixed(0)}
                              %
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-400">Est. Charge Time</p>
                            <p className="font-semibold text-cyan-200">
                              {stop.estimated_charge_time_min !== null
                                ? `${Math.round(stop.estimated_charge_time_min)} min`
                                : "Unknown kW"}
                            </p>
                          </div>
                        </div>

                        <p className="mt-2 text-[11px] text-slate-300">
                          {stop.recommendation_reason}
                        </p>
                        {stop.charge_time_disclosure && (
                          <p className="mt-1 text-[10px] text-slate-400">
                            {stop.charge_time_disclosure}
                          </p>
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-amber-200">
                    No compatible corridor chargers were matched along this
                    corridor radius. Verify connector filters or widen search.
                  </p>
                )}
              </section>
            )}

          {/* India Charging Stations Directory & Strict Static-vs-Live Inspector */}
          <section className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-200">
                  <BatteryCharging className="h-4 w-4 text-cyan-300" />
                  <span>India Charging Station Finder</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {stationLiveNotice}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={stationFilterMode === "all"}
                  onClick={() => setStationFilterMode("all")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    stationFilterMode === "all"
                      ? "bg-cyan-400 text-slate-950"
                      : "border border-slate-700 bg-slate-950 text-slate-300"
                  }`}
                >
                  All India ({stations.length})
                </button>
                <button
                  type="button"
                  aria-pressed={stationFilterMode === "compatible"}
                  onClick={() => setStationFilterMode("compatible")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    stationFilterMode === "compatible"
                      ? "bg-cyan-400 text-slate-950"
                      : "border border-slate-700 bg-slate-950 text-slate-300"
                  }`}
                >
                  EV Compatible Only
                </button>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-[1fr_1.15fr]">
              {/* Station List */}
              <div className="space-y-2.5">
                <input
                  type="search"
                  aria-label="Filter India charging stations"
                  value={stationQuery}
                  onChange={(e) => setStationQuery(e.target.value)}
                  placeholder="Filter by station, city, state, or operator..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />

                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {filteredStations.length === 0 ? (
                    <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
                      No India charging stations match the current filter.
                    </p>
                  ) : (
                    filteredStations.slice(0, 50).map((station) => {
                      const isSelected = selectedStation?.id === station.id;
                      const compat = getClientCompatibleConnectors(
                        station,
                        selectedVehicle
                      );
                      return (
                        <button
                          key={station.id}
                          type="button"
                          onClick={() => setSelectedStation(station)}
                          className={`w-full rounded-xl border p-3 text-left text-xs transition-colors ${
                            isSelected
                              ? "border-cyan-400 bg-cyan-500/10"
                              : "border-slate-800 bg-slate-950/70 hover:border-slate-700"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-slate-100">
                                {station.name}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {station.operator ?? "Operator Unknown"} •{" "}
                                {[station.city, station.state]
                                  .filter(Boolean)
                                  .join(", ") || "India"}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                station.is_live_verified
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-amber-500/15 text-amber-200"
                              }`}
                            >
                              {station.is_live_verified
                                ? station.availability_status
                                : "Unverified / Unknown"}
                            </span>
                          </div>
                          {compat.length > 0 && (
                            <p className="mt-1.5 text-[11px] text-emerald-300">
                              Compatible: {compat.join(", ")}
                            </p>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Selected Station Inspector: Strict Static vs Live Separation */}
              <div
                data-testid="station-detail-inspector"
                className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4"
              >
                {selectedStation ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-base font-bold text-slate-50">
                          {selectedStation.name}
                        </p>
                        <p className="text-xs text-slate-400">
                          {selectedStation.operator ?? "Operator Unknown"} •{" "}
                          {selectedStation.access_type ?? "Access Unspecified"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const nextDest = {
                              lat: selectedStation.latitude,
                              lon: selectedStation.longitude,
                            };
                            setDestCoord(nextDest);
                            setDestQuery(
                              [selectedStation.name, selectedStation.city]
                                .filter(Boolean)
                                .join(", ")
                            );
                            void planRoutesForCoordinates(originCoord, nextDest);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25"
                        >
                          <Navigation className="h-3 w-3" aria-hidden="true" />
                          <span>Directions</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setStationReportOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-cyan-200"
                        >
                          <Flag className="h-3 w-3" aria-hidden="true" />
                          <span>Report Station Issue</span>
                        </button>
                      </div>
                    </div>

                    {/* Block A: Static Station Metadata */}
                    <div
                      data-testid="station-static-metadata"
                      className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-cyan-300">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Static Station Metadata</span>
                        </span>
                        <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-300">
                          Provenance: {selectedStation.static_provenance_status}
                        </span>
                      </div>

                      <p className="flex items-start gap-1.5 text-slate-200">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>
                          {[
                            selectedStation.address,
                            selectedStation.city,
                            selectedStation.state,
                            selectedStation.country,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </span>
                      </p>

                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-slate-400">
                          Connectors &amp; Rated Power
                        </p>
                        {selectedStation.connectors.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {selectedStation.connectors.map((conn) => (
                              <span
                                key={conn.id}
                                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-200"
                              >
                                {conn.connector_type} •{" "}
                                {conn.power_kw !== null
                                  ? `${conn.power_kw} kW`
                                  : "Power Unknown"}
                                {conn.count ? ` ×${conn.count}` : ""}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-400">
                            No connector metadata available
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
                        <span>
                          Last Verified:{" "}
                          {formatDateTimeLabel(selectedStation.last_verified_at)}
                        </span>
                        {getSafeExternalUrl(selectedStation.source_url) ? (
                          <a
                            href={getSafeExternalUrl(selectedStation.source_url)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
                          >
                            <span>Source Record</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span>Source URL: Unavailable</span>
                        )}
                      </div>
                    </div>

                    {/* Block B: Verified Live Availability */}
                    <div
                      data-testid="station-live-availability"
                      className={`space-y-2 rounded-xl border p-3.5 text-xs ${
                        selectedStation.is_live_verified
                          ? "border-emerald-500/40 bg-emerald-500/10"
                          : "border-amber-500/40 bg-amber-500/10"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-100">
                          <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
                          <span>Verified Live Availability</span>
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                            selectedStation.is_live_verified
                              ? "bg-emerald-500/20 text-emerald-200"
                              : "bg-amber-500/20 text-amber-200"
                          }`}
                        >
                          {selectedStation.availability_status}
                        </span>
                      </div>

                      <p className="font-semibold text-slate-100">
                        {selectedStation.is_live_verified
                          ? `Verified Live Feed (${formatDateTimeLabel(selectedStation.last_live_check_at)})`
                          : "Live Status Unverified / Unknown"}
                      </p>
                      <p className="text-[11px] leading-relaxed text-slate-200">
                        {selectedStation.is_live_verified
                          ? selectedStation.live_status_disclosure
                          : selectedStation.live_status_disclosure ||
                            "Unverified / Unknown (Static data only — real-time occupancy is never fabricated)."}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    Select any India charging station on the map or directory to
                    inspect static provenance metadata separately from verified
                    live availability.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-[11px] text-slate-400">
              <span>{OSM_ATTRIBUTION}</span>
              <span>Attributions: {stationAttributions.join(" • ")}</span>
            </div>
          </section>
        </div>
      </div>

      {selectedStation && (
        <ReportIssueModal
          isOpen={stationReportOpen}
          onClose={() => setStationReportOpen(false)}
          targetType="station"
          targetId={selectedStation.id}
          targetLabel={selectedStation.name}
          suggestedFieldNames={[
            "connectors",
            "power_kw",
            "address",
            "operator",
            "access_type",
            "availability_status",
          ]}
        />
      )}
    </div>
  );
}

export function NavigateRouteClient() {
  const searchParams = useSearchParams();
  const rawVehicleId = searchParams.get("vehicleId")?.trim() ?? "";
  const parsedVehicleId =
    /^\d+$/.test(rawVehicleId) && Number(rawVehicleId) > 0
      ? Number(rawVehicleId)
      : null;

  return <NavigateView initialVehicleId={parsedVehicleId} />;
}
