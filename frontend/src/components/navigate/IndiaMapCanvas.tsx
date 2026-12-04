"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BatteryCharging,
  Compass,
  Layers,
  LocateFixed,
  MapPin,
  Navigation,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import "maplibre-gl/dist/maplibre-gl.css";
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  Marker,
  Popup,
} from "maplibre-gl";
import {
  applyVector3DBuildingsAndZoomRules,
  buildIndiaMapStyle,
  getAvailableMapStyles,
  getMapStyleAttribution,
  INDIA_DEFAULT_CENTER,
  INDIA_DEFAULT_ZOOM,
  OSM_ATTRIBUTION,
  resolveIndiaMapStyle,
  VOLTPATH_3D_BUILDINGS_LAYER_ID,
} from "@/lib/mapStyle";
import type { ThreeVehicleLayerController } from "@/lib/threeVehicleLayer";
import {
  POI_CATEGORY_META,
  type ChargingStation,
  type ChargingStopRecommendation,
  type MapPickMode,
  type MapStyleMode,
  type MapViewMode,
  type POIItem,
  type RouteOption,
  type RouteStrategy,
  type SelectedLocationPoint,
} from "@/types/navigation";
import type { VehicleCategory } from "@/types/vehicle";

export interface VehiclePose {
  lon: number;
  lat: number;
  bearingDeg: number;
}

export interface IndiaMapCanvasProps {
  viewMode: MapViewMode;
  styleMode?: MapStyleMode;
  onStyleModeChange?: (mode: MapStyleMode) => void;
  onViewModeChange?: (mode: MapViewMode) => void;
  routes: RouteOption[];
  selectedStrategy: RouteStrategy;
  stations: ChargingStation[];
  recommendedStops: ChargingStopRecommendation[];
  vehiclePose: VehiclePose | null;
  vehicleCategory: VehicleCategory;
  vehicleAssetUrl: string | null;
  followVehicle: boolean;
  mapPickMode?: MapPickMode;
  onMapPickModeChange?: (mode: MapPickMode) => void;
  onMapPickCoordinate?: (lat: number, lon: number) => void;
  originPoint?: SelectedLocationPoint | null;
  destinationPoint?: SelectedLocationPoint | null;
  onClearRoute?: () => void;
  pois?: POIItem[];
  showEvChargers?: boolean;
  show3dBuildings?: boolean;
  flyToTarget?: { lat: number; lon: number; zoom?: number; nonce: number } | null;
  onViewportChange?: (bbox: string, zoom: number) => void;
  onSelectPoiAsOrigin?: (poi: POIItem) => void;
  onSelectPoiAsDestination?: (poi: POIItem) => void;
  onSelectStation?: (station: ChargingStation) => void;
  onMapReady?: () => void;
}

type MapLibreModule = typeof import("maplibre-gl") & {
  default?: typeof import("maplibre-gl");
};

const ALT_ROUTES_SOURCE_ID = "voltpath-routes-alt";
const ALT_ROUTES_LAYER_ID = "voltpath-routes-alt-line";
const ACTIVE_ROUTE_SOURCE_ID = "voltpath-routes-active";
const ACTIVE_ROUTE_GLOW_LAYER_ID = "voltpath-routes-active-glow";
const ACTIVE_ROUTE_LINE_LAYER_ID = "voltpath-routes-active-line";
const POIS_SOURCE_ID = "voltpath-pois";
const POIS_CLUSTER_LAYER_ID = "voltpath-poi-clusters";
const POIS_CLUSTER_COUNT_LAYER_ID = "voltpath-poi-cluster-count";
const POIS_POINT_LAYER_ID = "voltpath-poi-points";
const POIS_LABEL_LAYER_ID = "voltpath-poi-labels";

const POI_COLOR_MAP: Record<string, string> = Object.fromEntries(
  POI_CATEGORY_META.map((m) => [m.id, m.color])
);

function buildPoisGeoJson(pois: POIItem[]) {
  return {
    type: "FeatureCollection" as const,
    features: pois
      .filter((p) => Number.isFinite(p.lon) && Number.isFinite(p.lat))
      .map((p) => ({
        type: "Feature" as const,
        properties: {
          id: p.id,
          name: p.name,
          category: p.category,
          color: POI_COLOR_MAP[p.category] ?? "#38bdf8",
          address: p.address ?? "",
          operator: p.operator ?? "",
          phone: p.phone ?? "",
          website: p.website ?? "",
          opening_hours: p.opening_hours ?? "",
          lat: p.lat,
          lon: p.lon,
        },
        geometry: {
          type: "Point" as const,
          coordinates: [p.lon, p.lat],
        },
      })),
  };
}

function isWebGLSupported(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl2 = canvas.getContext("webgl2");
    if (gl2) {
      return true;
    }
    const gl =
      canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    return Boolean(gl);
  } catch {
    return false;
  }
}

function buildRoutesGeoJson(
  routes: RouteOption[],
  selectedStrategy: RouteStrategy,
  includeActive: boolean
) {
  const filtered = routes.filter((route) =>
    includeActive
      ? route.strategy === selectedStrategy
      : route.strategy !== selectedStrategy
  );

  return {
    type: "FeatureCollection" as const,
    features: filtered
      .filter((route) => Array.isArray(route.geometry?.coordinates) && route.geometry.coordinates.length >= 2)
      .map((route) => ({
        type: "Feature" as const,
        properties: {
          strategy: route.strategy,
          is_recommended: route.is_recommended,
        },
        geometry: {
          type: "LineString" as const,
          coordinates: route.geometry.coordinates,
        },
      })),
  };
}

function buildStationPopupElement(
  station: ChargingStation,
  isRecommendedStop: boolean
): HTMLElement {
  const root = document.createElement("div");
  root.className = "min-w-[210px] max-w-[260px] space-y-1.5 text-xs text-slate-900";

  const header = document.createElement("div");
  header.className = "font-semibold text-slate-950";
  header.textContent = isRecommendedStop
    ? `Recommended Stop: ${station.name}`
    : station.name;
  root.appendChild(header);

  const staticMeta = document.createElement("div");
  staticMeta.className = "text-[11px] text-slate-700";
  staticMeta.textContent = [
    station.operator || "Operator Unknown",
    station.city,
    station.state,
  ]
    .filter(Boolean)
    .join(" • ");
  root.appendChild(staticMeta);

  const connectorsLine = document.createElement("div");
  connectorsLine.className = "text-[11px] font-medium text-slate-800";
  const connectorLabels =
    station.connectors.length > 0
      ? station.connectors
          .map((c) =>
            c.power_kw ? `${c.connector_type} (${c.power_kw} kW)` : c.connector_type
          )
          .join(", ")
      : "Connector metadata unavailable";
  connectorsLine.textContent = `Static Connectors: ${connectorLabels}`;
  root.appendChild(connectorsLine);

  const liveBadge = document.createElement("div");
  liveBadge.className = station.is_live_verified
    ? "rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800"
    : "rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900";
  liveBadge.textContent = station.is_live_verified
    ? `Verified Live: ${station.availability_status}`
    : `Live Status Unverified / Unknown (${station.availability_status})`;
  root.appendChild(liveBadge);

  return root;
}

function build2DFallbackSvgPaths(
  routes: RouteOption[],
  selectedStrategy: RouteStrategy,
  stations: ChargingStation[],
  recommendedStopIds: Set<number>,
  vehiclePose: VehiclePose | null
) {
  const allCoords: Array<[number, number]> = [];
  for (const route of routes) {
    for (const pt of route.geometry?.coordinates ?? []) {
      if (Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
        allCoords.push([pt[0], pt[1]]);
      }
    }
  }
  for (const st of stations.slice(0, 40)) {
    if (Number.isFinite(st.longitude) && Number.isFinite(st.latitude)) {
      allCoords.push([st.longitude, st.latitude]);
    }
  }
  if (vehiclePose) {
    allCoords.push([vehiclePose.lon, vehiclePose.lat]);
  }

  if (allCoords.length === 0) {
    return null;
  }

  let minLon = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;

  for (const [lon, lat] of allCoords) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const width = 640;
  const height = 220;
  const pad = 24;
  const lonSpan = Math.max(0.05, maxLon - minLon);
  const latSpan = Math.max(0.05, maxLat - minLat);

  const project = (lon: number, lat: number): [number, number] => {
    const x = pad + ((lon - minLon) / lonSpan) * (width - pad * 2);
    const y = height - pad - ((lat - minLat) / latSpan) * (height - pad * 2);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  };

  const routePolylines = routes.map((route) => {
    const points = (route.geometry?.coordinates ?? [])
      .map((pt) => project(pt[0] ?? 0, pt[1] ?? 0).join(","))
      .join(" ");
    return {
      strategy: route.strategy,
      isActive: route.strategy === selectedStrategy,
      points,
    };
  });

  const stationPoints = stations.slice(0, 40).map((st) => {
    const [cx, cy] = project(st.longitude, st.latitude);
    return {
      id: st.id,
      name: st.name,
      cx,
      cy,
      recommended: recommendedStopIds.has(st.id),
    };
  });

  const vehiclePoint = vehiclePose
    ? project(vehiclePose.lon, vehiclePose.lat)
    : null;

  return { width, height, routePolylines, stationPoints, vehiclePoint };
}

export default function IndiaMapCanvas({
  viewMode,
  styleMode = "standard",
  onStyleModeChange,
  onViewModeChange,
  routes,
  selectedStrategy,
  stations,
  recommendedStops,
  vehiclePose,
  vehicleCategory,
  vehicleAssetUrl,
  followVehicle,
  mapPickMode = "none",
  onMapPickModeChange,
  onMapPickCoordinate,
  originPoint = null,
  destinationPoint = null,
  onClearRoute,
  pois = [],
  showEvChargers = true,
  show3dBuildings = true,
  flyToTarget = null,
  onViewportChange,
  onSelectPoiAsOrigin,
  onSelectPoiAsDestination,
  onSelectStation,
  onMapReady,
}: IndiaMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const maplibreRef = useRef<typeof import("maplibre-gl") | null>(null);
  const threeLayerModRef = useRef<typeof import("@/lib/threeVehicleLayer") | null>(null);
  const vehicleLayerRef = useRef<ThreeVehicleLayerController | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const routeEndpointMarkersRef = useRef<Marker[]>([]);
  const currentLocationMarkerRef = useRef<Marker | null>(null);
  const pendingClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popupsRef = useRef<Popup[]>([]);
  const mapLoadedRef = useRef(false);
  const fallbackAppliedRef = useRef(false);
  const fittedSignatureRef = useRef<string>("");

  const latestViewModeRef = useRef(viewMode);
  const latestStyleModeRef = useRef(styleMode);
  const latestRoutesRef = useRef(routes);
  const latestSelectedStrategyRef = useRef(selectedStrategy);
  const latestVehiclePoseRef = useRef(vehiclePose);
  const latestVehicleCategoryRef = useRef(vehicleCategory);
  const latestVehicleAssetUrlRef = useRef(vehicleAssetUrl);
  const latestMapPickModeRef = useRef(mapPickMode);
  const latestOnMapPickCoordinateRef = useRef(onMapPickCoordinate);
  const latestOnViewportChangeRef = useRef(onViewportChange);
  const latestPoisRef = useRef(pois);
  const latestShow3dBuildingsRef = useRef(show3dBuildings);
  const latestOnSelectStationRef = useRef(onSelectStation);
  const latestOnMapReadyRef = useRef(onMapReady);

  latestViewModeRef.current = viewMode;
  latestStyleModeRef.current = styleMode;
  latestRoutesRef.current = routes;
  latestSelectedStrategyRef.current = selectedStrategy;
  latestVehiclePoseRef.current = vehiclePose;
  latestVehicleCategoryRef.current = vehicleCategory;
  latestVehicleAssetUrlRef.current = vehicleAssetUrl;
  latestMapPickModeRef.current = mapPickMode;
  latestOnMapPickCoordinateRef.current = onMapPickCoordinate;
  latestOnViewportChangeRef.current = onViewportChange;
  latestPoisRef.current = pois;
  latestShow3dBuildingsRef.current = show3dBuildings;
  latestOnSelectStationRef.current = onSelectStation;
  latestOnMapReadyRef.current = onMapReady;

  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [usingFallbackRaster, setUsingFallbackRaster] = useState(false);
  const [cameraPitch, setCameraPitch] = useState<number>(viewMode === "3d" ? 60 : 0);
  const [cameraBearing, setCameraBearing] = useState<number>(0);
  const [cameraZoom, setCameraZoom] = useState<number>(INDIA_DEFAULT_ZOOM);
  const [inspectedStation, setInspectedStation] =
    useState<ChargingStation | null>(null);
  const [inspectedPoi, setInspectedPoi] = useState<POIItem | null>(null);
  const [currentLocation, setCurrentLocation] = useState<{
    lat: number;
    lon: number;
    accuracyMeters?: number;
  } | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (pendingClickTimerRef.current) {
        clearTimeout(pendingClickTimerRef.current);
        pendingClickTimerRef.current = null;
      }
    };
  }, []);

  const handleLocateUser = useCallback(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocationNotice("Geolocation is not supported by this browser.");
      return;
    }
    setLocationLoading(true);
    setLocationNotice(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        const accuracyMeters = Number.isFinite(position.coords.accuracy)
          ? position.coords.accuracy
          : undefined;
        setCurrentLocation({ lat, lon, accuracyMeters });
        setLocationLoading(false);
        const map = mapRef.current;
        if (map) {
          map.flyTo({
            center: [lon, lat],
            zoom: Math.max(map.getZoom(), 14),
            duration: 750,
          });
        }
      },
      (error) => {
        setLocationLoading(false);
        if (error.code === 1) {
          setLocationNotice(
            "Location permission denied. Allow location access in browser settings to view your current position."
          );
        } else if (error.code === 2) {
          setLocationNotice("Current location is unavailable right now.");
        } else if (error.code === 3) {
          setLocationNotice("Location request timed out. Please try again.");
        } else {
          setLocationNotice("Unable to retrieve your current location.");
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      }
    );
  }, []);

  const activeRoute = useMemo(
    () =>
      routes.find((route) => route.strategy === selectedStrategy) ??
      routes[0] ??
      null,
    [routes, selectedStrategy]
  );

  const recommendedStopIds = useMemo(
    () => new Set(recommendedStops.map((stop) => stop.station.id)),
    [recommendedStops]
  );

  const mergedStations = useMemo(() => {
    const byId = new Map<number, ChargingStation>();
    for (const stop of recommendedStops) {
      byId.set(stop.station.id, stop.station);
    }
    for (const station of stations) {
      if (!byId.has(station.id)) {
        byId.set(station.id, station);
      }
    }
    return Array.from(byId.values());
  }, [recommendedStops, stations]);

  const styleOptions = useMemo(() => getAvailableMapStyles(), []);
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const activeStyleOption =
    styleOptions.find((item) => item.id === styleMode) ?? styleOptions[0];
  const activeStyleAttribution = getMapStyleAttribution(
    styleMode,
    usingFallbackRaster
  );
  const routeAttribution = activeRoute?.attribution?.trim() || null;

  function ensureCustomMapLayers(map: MapLibreMap) {
    const threeLayerMod = threeLayerModRef.current;
    const currentRoutes = latestRoutesRef.current;
    const currentStrategy = latestSelectedStrategyRef.current;

    if (!map.getSource(ALT_ROUTES_SOURCE_ID)) {
      map.addSource(ALT_ROUTES_SOURCE_ID, {
        type: "geojson",
        data: buildRoutesGeoJson(currentRoutes, currentStrategy, false),
      });
    }
    if (!map.getLayer(ALT_ROUTES_LAYER_ID)) {
      map.addLayer({
        id: ALT_ROUTES_LAYER_ID,
        type: "line",
        source: ALT_ROUTES_SOURCE_ID,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#64748b",
          "line-width": 4,
          "line-opacity": 0.65,
          "line-dasharray": [2, 1.5],
        },
      });
    }

    if (!map.getSource(ACTIVE_ROUTE_SOURCE_ID)) {
      map.addSource(ACTIVE_ROUTE_SOURCE_ID, {
        type: "geojson",
        data: buildRoutesGeoJson(currentRoutes, currentStrategy, true),
      });
    }
    if (!map.getLayer(ACTIVE_ROUTE_GLOW_LAYER_ID)) {
      map.addLayer({
        id: ACTIVE_ROUTE_GLOW_LAYER_ID,
        type: "line",
        source: ACTIVE_ROUTE_SOURCE_ID,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#06b6d4",
          "line-width": 10,
          "line-opacity": 0.25,
        },
      });
    }
    if (!map.getLayer(ACTIVE_ROUTE_LINE_LAYER_ID)) {
      map.addLayer({
        id: ACTIVE_ROUTE_LINE_LAYER_ID,
        type: "line",
        source: ACTIVE_ROUTE_SOURCE_ID,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#22d3ee",
          "line-width": 5,
          "line-opacity": 0.96,
        },
      });
    }

    if (!map.getSource(POIS_SOURCE_ID)) {
      map.addSource(POIS_SOURCE_ID, {
        type: "geojson",
        data: buildPoisGeoJson(latestPoisRef.current),
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 44,
      });
    }
    if (!map.getLayer(POIS_CLUSTER_LAYER_ID)) {
      map.addLayer({
        id: POIS_CLUSTER_LAYER_ID,
        type: "circle",
        source: POIS_SOURCE_ID,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": [
            "step",
            ["get", "point_count"],
            "#0891b2",
            15,
            "#0284c7",
            40,
            "#7c3aed",
          ],
          "circle-radius": ["step", ["get", "point_count"], 15, 15, 20, 40, 25],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#e0f2fe",
        },
      });
    }
    if (!map.getLayer(POIS_CLUSTER_COUNT_LAYER_ID)) {
      map.addLayer({
        id: POIS_CLUSTER_COUNT_LAYER_ID,
        type: "symbol",
        source: POIS_SOURCE_ID,
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-size": 11,
        },
        paint: {
          "text-color": "#ffffff",
        },
      });
    }
    if (!map.getLayer(POIS_POINT_LAYER_ID)) {
      map.addLayer({
        id: POIS_POINT_LAYER_ID,
        type: "circle",
        source: POIS_SOURCE_ID,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 4, 15, 7],
          "circle-stroke-width": 1.5,
          "circle-stroke-color": "#ffffff",
        },
      });
    }
    if (!map.getLayer(POIS_LABEL_LAYER_ID)) {
      map.addLayer({
        id: POIS_LABEL_LAYER_ID,
        type: "symbol",
        source: POIS_SOURCE_ID,
        minzoom: 14,
        filter: ["!", ["has", "point_count"]],
        layout: {
          "text-field": ["get", "name"],
          "text-size": 11,
          "text-offset": [0, 1.2],
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: {
          "text-color": "#0f172a",
          "text-halo-color": "#ffffff",
          "text-halo-width": 1.5,
        },
      });
    }

    if (
      threeLayerMod &&
      (!vehicleLayerRef.current ||
        !map.getLayer(threeLayerMod.VOLTPATH_3D_VEHICLE_LAYER_ID))
    ) {
      const poseNow = latestVehiclePoseRef.current;
      const threeLayer = threeLayerMod.createThreeVehicleLayer({
        id: threeLayerMod.VOLTPATH_3D_VEHICLE_LAYER_ID,
        initialLngLat: poseNow
          ? [poseNow.lon, poseNow.lat]
          : INDIA_DEFAULT_CENTER,
        initialBearingDeg: poseNow ? poseNow.bearingDeg : 0,
        category: latestVehicleCategoryRef.current,
        assetUrl: latestVehicleAssetUrlRef.current,
        visible: Boolean(poseNow),
      });
      vehicleLayerRef.current = threeLayer;
      map.addLayer(threeLayer);
    }

    applyVector3DBuildingsAndZoomRules(
      map,
      latestShow3dBuildingsRef.current ? latestViewModeRef.current : "2d"
    );
  }

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      const container = containerRef.current;
      if (!container) {
        return;
      }

      if (!isWebGLSupported()) {
        setWebglUnavailable(true);
        return;
      }

      try {
        const [rawMapLibre, threeLayerMod] = await Promise.all([
          import("maplibre-gl"),
          import("@/lib/threeVehicleLayer"),
        ]);

        if (cancelled || !containerRef.current) {
          return;
        }

        threeLayerModRef.current = threeLayerMod;
        const typedModule = rawMapLibre as MapLibreModule;
        const maplibregl = typedModule.default ?? typedModule;
        if (typeof maplibregl.setWorkerUrl === "function") {
          maplibregl.setWorkerUrl("/workers/maplibre-gl-worker.mjs");
        }
        maplibreRef.current = maplibregl;

        const initialMode = latestViewModeRef.current;
        const initialPose = latestVehiclePoseRef.current;
        const style = resolveIndiaMapStyle(initialMode, latestStyleModeRef.current);
        const startCenter: [number, number] = originPoint
          ? [originPoint.lon, originPoint.lat]
          : [77.5946, 12.9716];

        const map = new maplibregl.Map({
          container: containerRef.current,
          style,
          center: startCenter,
          zoom: 13.8,
          pitch: initialMode === "3d" ? 60 : 0,
          maxPitch: initialMode === "3d" ? 75 : 0,
          bearing:
            initialMode === "3d" ? (initialPose?.bearingDeg ?? 0) : 0,
          attributionControl: false,
        });

        mapRef.current = map;

        let resizeObserver: ResizeObserver | null = null;
        if (typeof ResizeObserver !== "undefined" && containerRef.current) {
          resizeObserver = new ResizeObserver(() => {
            if (!cancelled && mapRef.current === map && typeof map.resize === "function") {
              map.resize();
            }
          });
          resizeObserver.observe(containerRef.current);
        }
        (map as unknown as { __voltpathResizeObserver?: ResizeObserver }).__voltpathResizeObserver =
          resizeObserver ?? undefined;

        map.addControl(
          new maplibregl.NavigationControl({ visualizePitch: true }),
          "top-right"
        );

        map.on("pitch", () => {
          if (!cancelled && typeof map.getPitch === "function") {
            setCameraPitch(map.getPitch());
          }
        });
        map.on("rotate", () => {
          if (!cancelled && typeof map.getBearing === "function") {
            setCameraBearing(map.getBearing());
          }
        });
        map.on("zoom", () => {
          if (!cancelled && typeof map.getZoom === "function") {
            setCameraZoom(map.getZoom());
          }
        });
        map.on("moveend", () => {
          if (
            !cancelled &&
            typeof map.getBounds === "function" &&
            typeof map.getZoom === "function"
          ) {
            const b = map.getBounds();
            const bboxStr = `${b.getWest().toFixed(5)},${b.getSouth().toFixed(5)},${b.getEast().toFixed(5)},${b.getNorth().toFixed(5)}`;
            const z = map.getZoom();
            setCameraZoom(z);
            latestOnViewportChangeRef.current?.(bboxStr, z);
          }
        });

        map.on("dblclick", () => {
          if (pendingClickTimerRef.current) {
            clearTimeout(pendingClickTimerRef.current);
            pendingClickTimerRef.current = null;
          }
        });

        map.on("click", (event) => {
          if (typeof map.queryRenderedFeatures === "function") {
            const clusterHits = map.getLayer(POIS_CLUSTER_LAYER_ID)
              ? map.queryRenderedFeatures(event.point, {
                  layers: [POIS_CLUSTER_LAYER_ID],
                })
              : [];
            if (clusterHits.length > 0) {
              const clusterId = clusterHits[0].properties?.cluster_id;
              const src = map.getSource(POIS_SOURCE_ID) as
                | (GeoJSONSource & {
                    getClusterExpansionZoom?: (id: number) => Promise<number>;
                  })
                | undefined;
              const coords = (clusterHits[0].geometry as { coordinates?: [number, number] })
                ?.coordinates;
              if (src && typeof src.getClusterExpansionZoom === "function" && coords) {
                void src.getClusterExpansionZoom(clusterId).then((zoom) => {
                  map.easeTo({ center: coords, zoom, duration: 400 });
                });
              }
              return;
            }
            const poiHits = map.getLayer(POIS_POINT_LAYER_ID)
              ? map.queryRenderedFeatures(event.point, {
                  layers: [POIS_POINT_LAYER_ID],
                })
              : [];
            if (poiHits.length > 0) {
              const props = poiHits[0].properties ?? {};
              setInspectedStation(null);
              setInspectedPoi({
                id: String(props.id ?? ""),
                name: String(props.name ?? "Place"),
                category: (props.category ?? "park_attraction") as POIItem["category"],
                lat: Number(props.lat),
                lon: Number(props.lon),
                address: props.address ? String(props.address) : null,
                operator: props.operator ? String(props.operator) : null,
                phone: props.phone ? String(props.phone) : null,
                website: props.website ? String(props.website) : null,
                opening_hours: props.opening_hours ? String(props.opening_hours) : null,
                osm_type: null,
                osm_id: null,
              });
              return;
            }
          }

          if (latestOnMapPickCoordinateRef.current) {
            const { lat, lng } = event.lngLat;
            if (pendingClickTimerRef.current) {
              clearTimeout(pendingClickTimerRef.current);
            }
            pendingClickTimerRef.current = setTimeout(() => {
              pendingClickTimerRef.current = null;
              latestOnMapPickCoordinateRef.current?.(lat, lng);
            }, 220);
          }
        });

        map.on("error", () => {
          if (
            !cancelled &&
            !mapLoadedRef.current &&
            !fallbackAppliedRef.current
          ) {
            fallbackAppliedRef.current = true;
            setUsingFallbackRaster(true);
            map.setStyle(buildIndiaMapStyle(latestViewModeRef.current));
          }
        });

        map.on("style.load", () => {
          if (cancelled || mapRef.current !== map || !mapLoadedRef.current) {
            return;
          }
          ensureCustomMapLayers(map);
        });

        map.on("load", () => {
          if (cancelled || mapRef.current !== map) {
            return;
          }

          mapLoadedRef.current = true;
          if (typeof map.resize === "function") {
            map.resize();
          }
          ensureCustomMapLayers(map);
          setCameraPitch(
            typeof map.getPitch === "function"
              ? map.getPitch()
              : latestViewModeRef.current === "3d"
              ? 60
              : 0
          );
          setCameraBearing(
            typeof map.getBearing === "function" ? map.getBearing() : 0
          );
          if (
            typeof map.getBounds === "function" &&
            typeof map.getZoom === "function"
          ) {
            const b = map.getBounds();
            const bboxStr = `${b.getWest().toFixed(5)},${b.getSouth().toFixed(5)},${b.getEast().toFixed(5)},${b.getNorth().toFixed(5)}`;
            const z = map.getZoom();
            setCameraZoom(z);
            latestOnViewportChangeRef.current?.(bboxStr, z);
          }
          setMapReady(true);
          latestOnMapReadyRef.current?.();
        });
      } catch {
        if (!cancelled) {
          setWebglUnavailable(true);
        }
      }
    }

    void initMap();

    return () => {
      cancelled = true;
      mapLoadedRef.current = false;
      const activeMap = mapRef.current as
        | (MapLibreMap & { __voltpathResizeObserver?: ResizeObserver })
        | null;
      activeMap?.__voltpathResizeObserver?.disconnect();
      for (const popup of popupsRef.current) {
        popup.remove();
      }
      popupsRef.current = [];
      for (const marker of markersRef.current) {
        marker.remove();
      }
      markersRef.current = [];
      for (const marker of routeEndpointMarkersRef.current) {
        marker.remove();
      }
      routeEndpointMarkersRef.current = [];
      vehicleLayerRef.current = null;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Update map cursor when pick mode changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || typeof map.getCanvas !== "function") {
      return;
    }
    const canvas = map.getCanvas();
    if (canvas) {
      canvas.style.cursor = mapPickMode !== "none" ? "crosshair" : "";
    }
  }, [mapPickMode, mapReady]);

  // Switch map style cleanly when user changes Standard/Satellite/Terrain.
  const previousStyleModeRef = useRef<MapStyleMode>(styleMode);
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !mapLoadedRef.current ||
      !mapReady ||
      previousStyleModeRef.current === styleMode
    ) {
      previousStyleModeRef.current = styleMode;
      return;
    }
    previousStyleModeRef.current = styleMode;
    fallbackAppliedRef.current = false;
    setUsingFallbackRaster(false);
    map.setStyle(resolveIndiaMapStyle(latestViewModeRef.current, styleMode));
  }, [styleMode, mapReady]);

  // Sync routes & active strategy GeoJSON sources without recreating the map.
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !mapLoadedRef.current || !mapReady) {
      return;
    }

    const altSource = map.getSource(ALT_ROUTES_SOURCE_ID) as
      | GeoJSONSource
      | undefined;
    altSource?.setData(buildRoutesGeoJson(routes, selectedStrategy, false));

    const activeSource = map.getSource(ACTIVE_ROUTE_SOURCE_ID) as
      | GeoJSONSource
      | undefined;
    activeSource?.setData(buildRoutesGeoJson(routes, selectedStrategy, true));

    const signature = routes
      .map(
        (r) =>
          `${r.strategy}:${r.distance_km}:${r.geometry?.coordinates?.length ?? 0}`
      )
      .join("|");

    if (
      signature &&
      signature !== fittedSignatureRef.current &&
      activeRoute?.geometry?.coordinates?.length &&
      maplibregl
    ) {
      fittedSignatureRef.current = signature;
      const coords = activeRoute.geometry.coordinates;
      const first = coords[0];
      if (first && coords.length >= 2) {
        const bounds = new maplibregl.LngLatBounds(
          [first[0], first[1]],
          [first[0], first[1]]
        );
        for (const pt of coords) {
          if (Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
            bounds.extend([pt[0], pt[1]]);
          }
        }
        map.fitBounds(bounds, {
          padding: 64,
          maxZoom: 13,
          duration: 650,
        });
      }
    }
  }, [routes, selectedStrategy, activeRoute, mapReady]);

  // Sync 2D / 3D pitch, maxPitch, bearing, and 3D buildings layer visibility.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current || !mapReady) {
      return;
    }

    applyVector3DBuildingsAndZoomRules(map, viewMode);
    if (typeof map.setMaxPitch === "function") {
      map.setMaxPitch(viewMode === "3d" ? 75 : 0);
    }

    const currentPitch =
      typeof map.getPitch === "function" ? map.getPitch() : 0;
    const currentBearing =
      typeof map.getBearing === "function" ? map.getBearing() : 0;
    const nextPitch = viewMode === "3d" ? Math.max(currentPitch, 60) : 0;
    const nextBearing =
      viewMode === "3d"
        ? (latestVehiclePoseRef.current?.bearingDeg ?? currentBearing)
        : 0;

    setCameraPitch(nextPitch);
    setCameraBearing(nextBearing);

    map.easeTo({
      pitch: nextPitch,
      bearing: nextBearing,
      duration: 450,
    });
  }, [viewMode, mapReady]);

  // Sync Start (A) and Destination (B) markers on the map.
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl || !mapLoadedRef.current || !mapReady) {
      return;
    }

    for (const marker of routeEndpointMarkersRef.current) {
      marker.remove();
    }
    routeEndpointMarkersRef.current = [];

    const addEndpointMarker = (
      point: SelectedLocationPoint,
      kind: "origin" | "destination"
    ) => {
      if (!Number.isFinite(point.lon) || !Number.isFinite(point.lat)) {
        return;
      }
      const el = document.createElement("div");
      el.setAttribute(
        "aria-label",
        kind === "origin"
          ? `Starting point ${point.label}`
          : `Destination ${point.label}`
      );
      el.className =
        kind === "origin"
          ? "flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-xs font-bold text-slate-950 shadow-lg"
          : "flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-rose-500 text-xs font-bold text-white shadow-lg";
      el.textContent = kind === "origin" ? "A" : "B";

      const popupEl = document.createElement("div");
      popupEl.className = "text-xs text-slate-900";
      const titleEl = document.createElement("div");
      titleEl.className = "font-semibold";
      titleEl.textContent =
        kind === "origin" ? "Starting Point (A)" : "Destination (B)";
      const labelEl = document.createElement("div");
      labelEl.className = "text-[11px] text-slate-700";
      labelEl.textContent = point.label;
      popupEl.appendChild(titleEl);
      popupEl.appendChild(labelEl);

      const popup = new maplibregl.Popup({ offset: 18 }).setDOMContent(popupEl);
      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([point.lon, point.lat])
        .setPopup(popup)
        .addTo(map);
      routeEndpointMarkersRef.current.push(marker);
    };

    if (originPoint) {
      addEndpointMarker(originPoint, "origin");
    }
    if (destinationPoint) {
      addEndpointMarker(destinationPoint, "destination");
    }
  }, [originPoint, destinationPoint, mapReady]);

  // Sync user's browser Geolocation current-location marker (distinct from A/B route pins).
  useEffect(() => {
    currentLocationMarkerRef.current?.remove();
    currentLocationMarkerRef.current = null;

    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl || !currentLocation) {
      return;
    }

    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-testid", "current-location-marker");
    wrapper.setAttribute("aria-label", "Your current location");
    wrapper.className = "relative flex h-6 w-6 items-center justify-center";

    const pulseRing = document.createElement("span");
    pulseRing.className =
      "absolute inset-0 animate-ping rounded-full bg-sky-400/50";
    const coreDot = document.createElement("span");
    coreDot.className =
      "relative h-3.5 w-3.5 rounded-full border-2 border-white bg-sky-500 shadow-[0_0_12px_rgba(14,165,233,0.9)]";

    wrapper.appendChild(pulseRing);
    wrapper.appendChild(coreDot);

    const popupEl = document.createElement("div");
    popupEl.className = "text-xs text-slate-900";
    const titleEl = document.createElement("div");
    titleEl.className = "font-semibold";
    titleEl.textContent = "Current Location";
    const coordsEl = document.createElement("div");
    coordsEl.className = "text-[11px] text-slate-700";
    coordsEl.textContent =
      currentLocation.accuracyMeters != null
        ? `${currentLocation.lat.toFixed(5)}, ${currentLocation.lon.toFixed(5)} (±${Math.round(currentLocation.accuracyMeters)}m)`
        : `${currentLocation.lat.toFixed(5)}, ${currentLocation.lon.toFixed(5)}`;
    popupEl.appendChild(titleEl);
    popupEl.appendChild(coordsEl);

    const popup = new maplibregl.Popup({ offset: 14 }).setDOMContent(popupEl);
    const marker = new maplibregl.Marker({ element: wrapper })
      .setLngLat([currentLocation.lon, currentLocation.lat])
      .setPopup(popup)
      .addTo(map);
    currentLocationMarkerRef.current = marker;

    return () => {
      marker.remove();
      if (currentLocationMarkerRef.current === marker) {
        currentLocationMarkerRef.current = null;
      }
    };
  }, [currentLocation, mapReady]);

  // Sync clustered OpenStreetMap POIs GeoJSON source.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current || !mapReady) {
      return;
    }
    const poiSource = map.getSource(POIS_SOURCE_ID) as GeoJSONSource | undefined;
    poiSource?.setData(buildPoisGeoJson(pois));
  }, [pois, mapReady]);

  // Fly smoothly to searched or selected India location.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current || !mapReady || !flyToTarget) {
      return;
    }
    map.flyTo({
      center: [flyToTarget.lon, flyToTarget.lat],
      zoom: flyToTarget.zoom ?? 14.5,
      duration: 900,
    });
  }, [flyToTarget, mapReady]);

  // Sync 3D buildings toggle independently.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current || !mapReady) {
      return;
    }
    applyVector3DBuildingsAndZoomRules(
      map,
      show3dBuildings ? viewMode : "2d"
    );
  }, [show3dBuildings, viewMode, mapReady]);

  // Sync Three.js 3D vehicle category & optional GLB asset URL.
  useEffect(() => {
    const layer = vehicleLayerRef.current;
    if (!layer) {
      return;
    }
    layer.setVehicleCategory(vehicleCategory, vehicleAssetUrl);
  }, [vehicleCategory, vehicleAssetUrl, mapReady]);

  // Sync 3D vehicle pose & optional camera follow without re-creating the map.
  useEffect(() => {
    const layer = vehicleLayerRef.current;
    if (!layer) {
      return;
    }

    if (!vehiclePose) {
      layer.setVisible(false);
      return;
    }

    layer.setVisible(true);
    layer.setVehiclePose(
      vehiclePose.lon,
      vehiclePose.lat,
      vehiclePose.bearingDeg
    );

    const map = mapRef.current;
    if (followVehicle && map && mapLoadedRef.current) {
      map.jumpTo({
        center: [vehiclePose.lon, vehiclePose.lat],
        bearing: viewMode === "3d" ? vehiclePose.bearingDeg : 0,
        pitch: viewMode === "3d" ? 60 : 0,
        zoom: Math.max(map.getZoom(), 12.5),
      });
    }
  }, [vehiclePose, followVehicle, viewMode, mapReady]);

  // Sync charging station & recommended stop markers + click inspection popups.
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl || !mapLoadedRef.current || !mapReady) {
      return;
    }

    for (const popup of popupsRef.current) {
      popup.remove();
    }
    popupsRef.current = [];
    for (const marker of markersRef.current) {
      marker.remove();
    }
    markersRef.current = [];

    if (!showEvChargers) {
      return;
    }

    for (const station of mergedStations.slice(0, 120)) {
      if (
        !Number.isFinite(station.longitude) ||
        !Number.isFinite(station.latitude)
      ) {
        continue;
      }

      const isRecommended = recommendedStopIds.has(station.id);
      const markerEl = document.createElement("button");
      markerEl.type = "button";
      markerEl.setAttribute(
        "aria-label",
        isRecommended
          ? `Recommended charging stop ${station.name}`
          : `Charging station ${station.name}`
      );
      markerEl.className = isRecommended
        ? "flex h-6 w-6 items-center justify-center rounded-full border-2 border-emerald-200 bg-emerald-500 text-[10px] font-bold text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.8)] transition-transform hover:scale-110"
        : "flex h-4 w-4 items-center justify-center rounded-full border border-cyan-200/80 bg-cyan-500/90 shadow-md transition-transform hover:scale-125";
      markerEl.textContent = isRecommended ? "⚡" : "";

      const popup = new maplibregl.Popup({ offset: 16 }).setDOMContent(
        buildStationPopupElement(station, isRecommended)
      );
      popupsRef.current.push(popup);

      markerEl.addEventListener("click", (event) => {
        event.stopPropagation();
        setInspectedStation(station);
        latestOnSelectStationRef.current?.(station);
      });

      const marker = new maplibregl.Marker({ element: markerEl })
        .setLngLat([station.longitude, station.latitude])
        .setPopup(popup)
        .addTo(map);

      markersRef.current.push(marker);
    }
  }, [mergedStations, recommendedStopIds, mapReady]);

  if (webglUnavailable) {
    const svgModel = build2DFallbackSvgPaths(
      routes,
      selectedStrategy,
      mergedStations,
      recommendedStopIds,
      vehiclePose
    );
    const activeCoords = activeRoute?.geometry?.coordinates ?? [];
    const startPt = activeCoords[0];
    const endPt = activeCoords[activeCoords.length - 1];

    return (
      <div
        data-testid="india-map-canvas"
        data-view-mode={viewMode}
        className="flex flex-col justify-between rounded-2xl border border-amber-500/40 bg-slate-950/90 p-5 text-slate-100"
      >
        <div
          data-testid="map-webgl-fallback"
          role="status"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <p className="text-sm font-semibold text-amber-200">
                  2D Fallback Route &amp; Telemetry View (WebGL Unavailable)
                </p>
                <p className="mt-0.5 text-xs text-amber-100/85">
                  WebGL 2D/3D map rendering is unavailable in this browser.
                  Displaying active route telemetry, coordinates, and static India
                  charging station records cleanly.
                </p>
              </div>
            </div>
            <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300">
              Mode: {viewMode.toUpperCase()} (2D Fallback)
            </span>
          </div>

          {svgModel && (
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#050816] p-3">
              <svg
                viewBox={`0 0 ${svgModel.width} ${svgModel.height}`}
                className="h-44 w-full"
                role="img"
                aria-label="2D fallback route schematic"
              >
                {svgModel.routePolylines.map((poly) => (
                  <polyline
                    key={poly.strategy}
                    fill="none"
                    stroke={poly.isActive ? "#22d3ee" : "#475569"}
                    strokeWidth={poly.isActive ? 4 : 2}
                    strokeDasharray={poly.isActive ? undefined : "5 4"}
                    points={poly.points}
                  />
                ))}
                {svgModel.stationPoints.map((st) => (
                  <circle
                    key={st.id}
                    cx={st.cx}
                    cy={st.cy}
                    r={st.recommended ? 5.5 : 3}
                    fill={st.recommended ? "#10b981" : "#38bdf8"}
                  >
                    <title>{st.name}</title>
                  </circle>
                ))}
                {svgModel.vehiclePoint && (
                  <circle
                    cx={svgModel.vehiclePoint[0]}
                    cy={svgModel.vehiclePoint[1]}
                    r={6.5}
                    fill="#f8fafc"
                    stroke="#06b6d4"
                    strokeWidth={3}
                  />
                )}
              </svg>
            </div>
          )}

          {activeRoute ? (
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">Active Strategy</p>
                <p className="mt-1 text-sm font-semibold capitalize text-cyan-300">
                  {activeRoute.strategy.replace("_", " ")}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">Distance &amp; Duration</p>
                <p className="mt-1 text-sm font-semibold text-slate-100">
                  {activeRoute.distance_km.toFixed(1)} km •{" "}
                  {Math.round(activeRoute.duration_min)} min
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">Waypoints</p>
                <p className="mt-1 text-xs font-mono text-slate-200">
                  {startPt ? `${startPt[1].toFixed(3)}, ${startPt[0].toFixed(3)}` : "—"} →{" "}
                  {endPt ? `${endPt[1].toFixed(3)}, ${endPt[0].toFixed(3)}` : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">3D Vehicle Pose</p>
                <p className="mt-1 text-xs font-mono text-slate-200">
                  {vehiclePose
                    ? `${vehiclePose.lat.toFixed(4)}, ${vehiclePose.lon.toFixed(4)} (${Math.round(vehiclePose.bearingDeg)}°)`
                    : "Awaiting route"}
                </p>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs text-slate-300">
              Plan an India EV route to inspect distance, coordinates, and
              corridor charging stops in 2D fallback mode.
            </p>
          )}

          {mergedStations.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                India Charging Stations ({mergedStations.length})
              </p>
              <div className="grid max-h-40 gap-2 overflow-y-auto sm:grid-cols-2">
                {mergedStations.slice(0, 8).map((station) => {
                  const isRec = recommendedStopIds.has(station.id);
                  return (
                    <button
                      key={station.id}
                      type="button"
                      onClick={() => {
                        setInspectedStation(station);
                        onSelectStation?.(station);
                      }}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-left text-xs transition-colors hover:border-cyan-400/50"
                    >
                      <div>
                        <p className="font-semibold text-slate-100">
                          {station.name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {[station.city, station.state].filter(Boolean).join(", ") ||
                            "India"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isRec
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-amber-500/15 text-amber-200"
                        }`}
                      >
                        {station.is_live_verified
                          ? station.availability_status
                          : "Live Unverified"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-[11px] text-slate-400">
          <span>{OSM_ATTRIBUTION}</span>
          {routeAttribution && <span>{routeAttribution}</span>}
          {mergedStations.length > 0 && <span>Open Charge Map (CC BY 4.0)</span>}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="india-map-canvas"
      data-view-mode={viewMode}
      className="w-full overflow-hidden rounded-2xl border border-slate-800/90 bg-[#050816]"
    >
      {/* External Map Controls Bar (2D/3D, Pitch, Compass, My Location, Reset Route) */}
      <div
        data-testid="map-controls-bar"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#070c21]/95 px-3 py-2 text-[11px] text-slate-200"
      >
        <div
          data-testid="map-compass-pitch-controls"
          className="flex flex-wrap items-center gap-1.5"
        >
          {onViewModeChange && (
            <div
              role="group"
              aria-label="Map view dimension"
              className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-900/90 p-0.5"
            >
              <button
                type="button"
                aria-pressed={viewMode === "2d"}
                onClick={() => {
                  const map = mapRef.current;
                  if (map) {
                    if (typeof map.setMaxPitch === "function") {
                      map.setMaxPitch(0);
                    }
                    map.easeTo({ pitch: 0, duration: 300 });
                    setCameraPitch(0);
                  }
                  onViewModeChange("2d");
                }}
                className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                  viewMode === "2d"
                    ? "bg-cyan-400 text-slate-950"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                2D
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "3d"}
                onClick={() => {
                  const map = mapRef.current;
                  if (map) {
                    if (typeof map.setMaxPitch === "function") {
                      map.setMaxPitch(75);
                    }
                    map.easeTo({ pitch: 60, duration: 300 });
                    setCameraPitch(60);
                  }
                  onViewModeChange("3d");
                }}
                className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                  viewMode === "3d"
                    ? "bg-cyan-400 text-slate-950"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                3D
              </button>
            </div>
          )}

          <button
            type="button"
            title="Reset North-Up orientation"
            onClick={() => {
              const map = mapRef.current;
              if (map) {
                map.easeTo({ bearing: 0, duration: 350 });
                setCameraBearing(0);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2 py-1 font-medium text-cyan-200 hover:border-cyan-400"
          >
            <Compass
              className="h-3.5 w-3.5 text-cyan-300 transition-transform"
              style={{ transform: `rotate(${-cameraBearing}deg)` }}
            />
            <span>North ({Math.round(cameraBearing)}°)</span>
          </button>

          <button
            type="button"
            title="Flat 2D Reset (0° pitch, 0° bearing)"
            onClick={() => {
              const map = mapRef.current;
              if (map) {
                if (typeof map.setMaxPitch === "function") {
                  map.setMaxPitch(0);
                }
                map.easeTo({ pitch: 0, bearing: 0, duration: 350 });
                setCameraPitch(0);
                setCameraBearing(0);
              }
              onViewModeChange?.("2d");
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900/90 px-2 py-1 font-medium text-slate-200 hover:border-cyan-400"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Flat 2D</span>
          </button>

          <button
            type="button"
            title="Reset zoom to All India"
            onClick={() => {
              const map = mapRef.current;
              if (map) {
                map.flyTo({ center: INDIA_DEFAULT_CENTER, zoom: INDIA_DEFAULT_ZOOM, duration: 650 });
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900/90 px-2 py-1 font-medium text-slate-200 hover:border-cyan-400"
          >
            <span>India</span>
          </button>

          <label className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-2 py-1 text-[10px] text-slate-300">
            <span className="w-11 shrink-0">Pitch {Math.round(cameraPitch)}°</span>
            <input
              type="range"
              min={0}
              max={75}
              step={1}
              aria-label="Adjust map pitch"
              value={Math.round(cameraPitch)}
              onChange={(event) => {
                const nextPitch = Number(event.target.value);
                setCameraPitch(nextPitch);
                const map = mapRef.current;
                if (map) {
                  if (typeof map.setMaxPitch === "function") {
                    map.setMaxPitch(nextPitch > 0 ? 75 : 0);
                  }
                  if (typeof map.setPitch === "function") {
                    map.setPitch(nextPitch);
                  }
                }
                if (nextPitch > 0 && viewMode === "2d") {
                  onViewModeChange?.("3d");
                } else if (nextPitch === 0 && viewMode === "3d") {
                  onViewModeChange?.("2d");
                }
              }}
              className="h-1.5 w-20 accent-cyan-400"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onMapPickCoordinate && (
            <span
              data-testid="map-tap-hint"
              className="rounded-md bg-slate-900/80 px-2 py-1 text-[10px] text-slate-300"
            >
              {mapPickMode === "destination"
                ? "Tap map: Set Destination (B)"
                : "Tap map: Set Start (A)"}
            </span>
          )}

          <button
            type="button"
            data-testid="locate-me-btn"
            onClick={handleLocateUser}
            disabled={locationLoading}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-medium text-sky-200 transition-colors hover:border-sky-400 hover:bg-sky-500/25 disabled:opacity-60"
          >
            <LocateFixed className="h-3.5 w-3.5 text-sky-300" />
            <span>{locationLoading ? "Locating..." : "My Location"}</span>
          </button>

          {onClearRoute && (originPoint || destinationPoint || routes.length > 0) && (
            <button
              type="button"
              data-testid="reset-route-btn"
              onClick={onClearRoute}
              aria-label="Reset selected route"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1 font-medium text-slate-200 hover:border-rose-400/60 hover:text-rose-200"
            >
              <Trash2 className="h-3 w-3" />
              <span>Reset Route</span>
            </button>
          )}
        </div>
      </div>

      {locationNotice && (
        <div
          data-testid="location-notice"
          role="status"
          className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200"
        >
          <span>{locationNotice}</span>
          <button
            type="button"
            aria-label="Dismiss location notice"
            onClick={() => setLocationNotice(null)}
            className="rounded p-0.5 text-amber-300 hover:bg-amber-500/20"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="relative h-[64dvh] min-h-[420px] w-full sm:h-[620px]">
        <div
          ref={containerRef}
          data-testid="maplibre-container"
          className="h-full w-full"
          aria-label="Interactive India EV navigation map"
        />

      {/* Top-left compact map style selector & zoom indicator */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-5rem)] flex-wrap items-center gap-2">
        {onStyleModeChange && (
          <div className="pointer-events-auto relative">
            <button
              type="button"
              data-testid="map-style-trigger"
              aria-haspopup="menu"
              aria-expanded={styleMenuOpen}
              aria-label="Map style selector"
              onClick={() => setStyleMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-[#050816]/90 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur transition-colors hover:border-cyan-400/60 hover:text-cyan-200"
            >
              <Layers className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
              <span>{activeStyleOption?.label ?? "Standard"}</span>
            </button>
            {styleMenuOpen && (
              <div
                role="menu"
                aria-label="Map style options"
                data-testid="map-style-menu"
                className="absolute left-0 top-full z-30 mt-1.5 w-56 rounded-xl border border-slate-700/90 bg-[#070c21]/95 p-1.5 text-[11px] shadow-2xl backdrop-blur"
              >
                {styleOptions.map((opt) => {
                  const active = styleMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      disabled={!opt.available}
                      title={opt.unavailableReason ?? opt.attribution}
                      onClick={() => {
                        onStyleModeChange(opt.id);
                        setStyleMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                        active
                          ? "bg-cyan-500/20 font-semibold text-cyan-200"
                          : opt.available
                          ? "text-slate-200 hover:bg-slate-800 hover:text-white"
                          : "cursor-not-allowed text-slate-500"
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span className="text-[10px]">
                        {active ? "Active" : opt.available ? "Select" : "Not configured"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-[#050816]/85 px-2.5 py-1 text-[11px] font-mono text-slate-200 backdrop-blur">
          z{cameraZoom.toFixed(1)}
          {viewMode === "3d" && cameraZoom < 14 ? " (z14+ for 3D buildings)" : ""}
        </span>

        {vehiclePose && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-[#050816]/85 px-3 py-1 text-xs font-medium text-slate-200 backdrop-blur">
            <Navigation className="h-3.5 w-3.5 text-emerald-300" />
            <span>
              {vehiclePose.lat.toFixed(4)}, {vehiclePose.lon.toFixed(4)} •{" "}
              {Math.round(vehiclePose.bearingDeg)}°
            </span>
          </span>
        )}
      </div>

      {/* Selected OSM POI Place Details Panel */}
      {inspectedPoi && (
        <div
          data-testid="map-poi-popup"
          className="absolute right-3 top-14 z-20 w-72 rounded-xl border border-slate-700/90 bg-[#070c21]/95 p-3.5 text-xs shadow-2xl backdrop-blur"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-semibold text-slate-50">{inspectedPoi.name}</p>
              <p className="text-[11px] capitalize text-cyan-300">
                {POI_CATEGORY_META.find((m) => m.id === inspectedPoi.category)?.label ??
                  inspectedPoi.category}{" "}
                • OpenStreetMap
              </p>
            </div>
            <button
              type="button"
              aria-label="Close place details"
              onClick={() => setInspectedPoi(null)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2.5 space-y-1 border-t border-slate-800 pt-2 text-[11px] text-slate-300">
            <p className="font-mono text-slate-400">
              {inspectedPoi.lat.toFixed(5)}, {inspectedPoi.lon.toFixed(5)}
            </p>
            {inspectedPoi.address && <p>Address: {inspectedPoi.address}</p>}
            {inspectedPoi.operator && <p>Operator: {inspectedPoi.operator}</p>}
            {inspectedPoi.opening_hours && <p>Hours: {inspectedPoi.opening_hours}</p>}
            {inspectedPoi.phone && <p>Phone: {inspectedPoi.phone}</p>}
            {inspectedPoi.website && (
              <a
                href={inspectedPoi.website}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-cyan-300 underline"
              >
                Website
              </a>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-800 pt-2.5">
            {onSelectPoiAsOrigin && (
              <button
                type="button"
                onClick={() => {
                  onSelectPoiAsOrigin(inspectedPoi);
                  setInspectedPoi(null);
                }}
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                Set Start
              </button>
            )}
            {onSelectPoiAsDestination && (
              <button
                type="button"
                onClick={() => {
                  onSelectPoiAsDestination(inspectedPoi);
                  setInspectedPoi(null);
                }}
                className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
              >
                Directions
              </button>
            )}
          </div>
        </div>
      )}

      {/* Selected station quick popup card strictly separating static vs live status */}
      {inspectedStation && (
        <div
          data-testid="map-station-popup"
          className="absolute right-3 top-14 z-20 w-72 rounded-xl border border-slate-700/90 bg-[#070c21]/95 p-3.5 text-xs shadow-2xl backdrop-blur"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <BatteryCharging className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
              <div>
                <p className="font-semibold text-slate-50">
                  {inspectedStation.name}
                </p>
                <p className="text-[11px] text-slate-400">
                  {inspectedStation.operator ?? "Operator Unknown"}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close station popup"
              onClick={() => setInspectedStation(null)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2.5 space-y-1.5 border-t border-slate-800 pt-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Static Station Metadata
            </p>
            <p className="flex items-start gap-1 text-[11px] text-slate-300">
              <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
              <span>
                {[
                  inspectedStation.address,
                  inspectedStation.city,
                  inspectedStation.state,
                ]
                  .filter(Boolean)
                  .join(", ") || "India"}
              </span>
            </p>
            <p className="text-[11px] text-slate-300">
              Connectors:{" "}
              {inspectedStation.connectors.length > 0
                ? inspectedStation.connectors
                    .map((c) =>
                      c.power_kw
                        ? `${c.connector_type} (${c.power_kw} kW)`
                        : c.connector_type
                    )
                    .join(", ")
                : "Unavailable"}
            </p>
          </div>

          <div className="mt-2.5 space-y-1 border-t border-slate-800 pt-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Verified Live Availability
            </p>
            <div className="flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span className="font-semibold text-amber-200">
                {inspectedStation.is_live_verified
                  ? `Live Verified: ${inspectedStation.availability_status}`
                  : `Live Status Unverified / Unknown (${inspectedStation.availability_status})`}
              </span>
            </div>
          </div>
        </div>
      )}

      </div>

      {/* Compact provider attribution footer directly below the map */}
      <footer
        data-testid="map-attribution-bar"
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-800/90 bg-[#050816] px-3 py-1.5 text-[10px] leading-snug text-slate-400 sm:text-[11px]"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-slate-300">{activeStyleAttribution}</span>
          {routeAttribution && <span>• {routeAttribution}</span>}
          {mergedStations.length > 0 && <span>• Open Charge Map (CC BY 4.0)</span>}
          {usingFallbackRaster && <span>• OSM raster fallback</span>}
        </div>
      </footer>
    </div>
  );
}
