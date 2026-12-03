"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BatteryCharging,
  Compass,
  MapPin,
  Navigation,
  ShieldAlert,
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
  buildIndiaMapStyle,
  INDIA_DEFAULT_CENTER,
  INDIA_DEFAULT_ZOOM,
  isUsingCustomMapStyleUrl,
  OSM_ATTRIBUTION,
  OSM_TILE_POLICY_NOTICE,
  VOLTPATH_3D_BUILDINGS_LAYER_ID,
} from "@/lib/mapStyle";
import type { ThreeVehicleLayerController } from "@/lib/threeVehicleLayer";
import type {
  ChargingStation,
  ChargingStopRecommendation,
  MapViewMode,
  RouteOption,
  RouteStrategy,
} from "@/types/navigation";
import type { VehicleCategory } from "@/types/vehicle";

export interface VehiclePose {
  lon: number;
  lat: number;
  bearingDeg: number;
}

export interface IndiaMapCanvasProps {
  viewMode: MapViewMode;
  routes: RouteOption[];
  selectedStrategy: RouteStrategy;
  stations: ChargingStation[];
  recommendedStops: ChargingStopRecommendation[];
  vehiclePose: VehiclePose | null;
  vehicleCategory: VehicleCategory;
  vehicleAssetUrl: string | null;
  followVehicle: boolean;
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
  routes,
  selectedStrategy,
  stations,
  recommendedStops,
  vehiclePose,
  vehicleCategory,
  vehicleAssetUrl,
  followVehicle,
  onSelectStation,
  onMapReady,
}: IndiaMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const maplibreRef = useRef<typeof import("maplibre-gl") | null>(null);
  const vehicleLayerRef = useRef<ThreeVehicleLayerController | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const popupsRef = useRef<Popup[]>([]);
  const mapLoadedRef = useRef(false);
  const fittedSignatureRef = useRef<string>("");

  const latestViewModeRef = useRef(viewMode);
  const latestRoutesRef = useRef(routes);
  const latestSelectedStrategyRef = useRef(selectedStrategy);
  const latestVehiclePoseRef = useRef(vehiclePose);
  const latestVehicleCategoryRef = useRef(vehicleCategory);
  const latestVehicleAssetUrlRef = useRef(vehicleAssetUrl);
  const latestOnSelectStationRef = useRef(onSelectStation);
  const latestOnMapReadyRef = useRef(onMapReady);

  latestViewModeRef.current = viewMode;
  latestRoutesRef.current = routes;
  latestSelectedStrategyRef.current = selectedStrategy;
  latestVehiclePoseRef.current = vehiclePose;
  latestVehicleCategoryRef.current = vehicleCategory;
  latestVehicleAssetUrlRef.current = vehicleAssetUrl;
  latestOnSelectStationRef.current = onSelectStation;
  latestOnMapReadyRef.current = onMapReady;

  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [inspectedStation, setInspectedStation] =
    useState<ChargingStation | null>(null);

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

  const usingCustomStyle = isUsingCustomMapStyleUrl();
  const routeAttribution = activeRoute?.attribution?.trim() || null;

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

        const typedModule = rawMapLibre as MapLibreModule;
        const maplibregl = typedModule.default ?? typedModule;
        maplibreRef.current = maplibregl;

        const initialMode = latestViewModeRef.current;
        const initialPose = latestVehiclePoseRef.current;
        const style = buildIndiaMapStyle(initialMode);

        const map = new maplibregl.Map({
          container: containerRef.current,
          style,
          center: INDIA_DEFAULT_CENTER,
          zoom: INDIA_DEFAULT_ZOOM,
          pitch: initialMode === "3d" ? 60 : 0,
          bearing:
            initialMode === "3d" ? (initialPose?.bearingDeg ?? -17) : 0,
          attributionControl: false,
        });

        mapRef.current = map;

        map.addControl(
          new maplibregl.AttributionControl({ compact: false }),
          "bottom-right"
        );
        map.addControl(
          new maplibregl.NavigationControl({ visualizePitch: true }),
          "top-right"
        );

        map.on("load", () => {
          if (cancelled || mapRef.current !== map) {
            return;
          }

          mapLoadedRef.current = true;

          const currentRoutes = latestRoutesRef.current;
          const currentStrategy = latestSelectedStrategyRef.current;

          map.addSource(ALT_ROUTES_SOURCE_ID, {
            type: "geojson",
            data: buildRoutesGeoJson(currentRoutes, currentStrategy, false),
          });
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

          map.addSource(ACTIVE_ROUTE_SOURCE_ID, {
            type: "geojson",
            data: buildRoutesGeoJson(currentRoutes, currentStrategy, true),
          });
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

          if (map.getLayer(VOLTPATH_3D_BUILDINGS_LAYER_ID)) {
            map.setLayoutProperty(
              VOLTPATH_3D_BUILDINGS_LAYER_ID,
              "visibility",
              latestViewModeRef.current === "3d" ? "visible" : "none"
            );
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
      for (const popup of popupsRef.current) {
        popup.remove();
      }
      popupsRef.current = [];
      for (const marker of markersRef.current) {
        marker.remove();
      }
      markersRef.current = [];
      vehicleLayerRef.current = null;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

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

  // Sync 2D / 3D pitch, bearing, and 3D buildings layer visibility.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current || !mapReady) {
      return;
    }

    if (map.getLayer(VOLTPATH_3D_BUILDINGS_LAYER_ID)) {
      map.setLayoutProperty(
        VOLTPATH_3D_BUILDINGS_LAYER_ID,
        "visibility",
        viewMode === "3d" ? "visible" : "none"
      );
    }

    map.easeTo({
      pitch: viewMode === "3d" ? 60 : 0,
      bearing:
        viewMode === "3d"
          ? (latestVehiclePoseRef.current?.bearingDeg ?? -17)
          : 0,
      duration: 500,
    });
  }, [viewMode, mapReady]);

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
      className="relative h-[460px] w-full overflow-hidden rounded-2xl border border-slate-800/90 bg-[#050816] sm:h-[540px]"
    >
      <div
        ref={containerRef}
        data-testid="maplibre-container"
        className="h-full w-full"
        aria-label="Interactive India EV navigation map"
      />

      {/* Top-left live map mode & vehicle orientation badge */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/40 bg-[#050816]/85 px-3 py-1 text-xs font-semibold text-cyan-200 backdrop-blur">
          <Compass className="h-3.5 w-3.5 text-cyan-300" />
          <span>{viewMode === "3d" ? "3D Perspective (60° Pitch)" : "2D Overhead Map"}</span>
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

      {/* Persistent non-overlapping OSM & provider attribution overlay */}
      <div
        data-testid="map-attribution-bar"
        className="pointer-events-auto absolute bottom-2 left-2 z-10 max-w-[calc(100%-1rem)] rounded-lg border border-slate-800/90 bg-[#050816]/90 px-2.5 py-1.5 text-[11px] text-slate-300 backdrop-blur"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span className="font-medium text-slate-100">{OSM_ATTRIBUTION}</span>
          {routeAttribution && (
            <span className="text-slate-400">• {routeAttribution}</span>
          )}
          {mergedStations.length > 0 && (
            <span className="text-slate-400">• Open Charge Map (CC BY 4.0)</span>
          )}
        </div>
        {!usingCustomStyle && (
          <p className="mt-0.5 text-[10px] text-slate-400">
            {OSM_TILE_POLICY_NOTICE}
          </p>
        )}
      </div>
    </div>
  );
}
