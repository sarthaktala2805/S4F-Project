import type { Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import type { MapStyleMode, MapViewMode } from "@/types/navigation";

export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";

export const OPENFREEMAP_LIBERTY_STYLE_URL =
  "https://tiles.openfreemap.org/styles/liberty";

export const OPENFREEMAP_ATTRIBUTION =
  "OpenFreeMap • © OpenMapTiles • © OpenStreetMap contributors";

export const OSM_TILE_POLICY_NOTICE =
  "Standard vector map uses OpenFreeMap (OSM/OpenMapTiles) with automatic OSM raster fallback (or NEXT_PUBLIC_MAPLIBRE_STYLE_URL if configured); OSM POI coverage varies by region and missing POIs are not fabricated.";

export const INDIA_DEFAULT_CENTER: [number, number] = [78.9629, 20.5937];
export const INDIA_DEFAULT_ZOOM = 4.6;

export const VOLTPATH_3D_LANDMARKS_SOURCE_ID = "voltpath-3d-landmarks";
export const VOLTPATH_3D_BUILDINGS_LAYER_ID = "voltpath-3d-buildings";

export interface IndiaCorridorPreset {
  id: string;
  label: string;
  subtitle: string;
  origin: {
    name: string;
    lat: number;
    lon: number;
  };
  destination: {
    name: string;
    lat: number;
    lon: number;
  };
}

export const INDIA_CORRIDOR_PRESETS: ReadonlyArray<IndiaCorridorPreset> = [
  {
    id: "bengaluru-mysuru",
    label: "Bengaluru → Mysuru",
    subtitle: "NH 275 EV Expressway (~145 km)",
    origin: {
      name: "Bengaluru, Karnataka",
      lat: 12.9716,
      lon: 77.5946,
    },
    destination: {
      name: "Mysuru, Karnataka",
      lat: 12.2958,
      lon: 76.6394,
    },
  },
  {
    id: "mumbai-pune",
    label: "Mumbai → Pune",
    subtitle: "Mumbai-Pune Expressway (~150 km)",
    origin: {
      name: "Mumbai, Maharashtra",
      lat: 19.076,
      lon: 72.8777,
    },
    destination: {
      name: "Pune, Maharashtra",
      lat: 18.5204,
      lon: 73.8567,
    },
  },
  {
    id: "delhi-jaipur",
    label: "Delhi → Jaipur",
    subtitle: "NH 48 Golden Triangle (~270 km)",
    origin: {
      name: "New Delhi, Delhi",
      lat: 28.6139,
      lon: 77.209,
    },
    destination: {
      name: "Jaipur, Rajasthan",
      lat: 26.9124,
      lon: 75.7873,
    },
  },
  {
    id: "bengaluru-chennai",
    label: "Bengaluru → Chennai",
    subtitle: "NH 48 Intercity Corridor (~345 km)",
    origin: {
      name: "Bengaluru, Karnataka",
      lat: 12.9716,
      lon: 77.5946,
    },
    destination: {
      name: "Chennai, Tamil Nadu",
      lat: 13.0827,
      lon: 80.2707,
    },
  },
];

interface LandmarkBlockSpec {
  id: string;
  name: string;
  city: string;
  lon: number;
  lat: number;
  widthDeg: number;
  depthDeg: number;
  height: number;
  baseHeight: number;
}

const INDIA_3D_LANDMARK_SPECS: ReadonlyArray<LandmarkBlockSpec> = [
  // Delhi NCR — Connaught Place & Aerocity corridor
  {
    id: "delhi-cp-1",
    name: "Connaught Place EV Hub Tower",
    city: "Delhi NCR",
    lon: 77.2195,
    lat: 28.6315,
    widthDeg: 0.0022,
    depthDeg: 0.0018,
    height: 95,
    baseHeight: 0,
  },
  {
    id: "delhi-cp-2",
    name: "Barakhamba Transit Complex",
    city: "Delhi NCR",
    lon: 77.2248,
    lat: 28.6292,
    widthDeg: 0.0018,
    depthDeg: 0.0021,
    height: 125,
    baseHeight: 0,
  },
  // Mumbai — Bandra Kurla Complex (BKC)
  {
    id: "mumbai-bkc-1",
    name: "BKC Financial Core Block A",
    city: "Mumbai",
    lon: 72.8679,
    lat: 19.0653,
    widthDeg: 0.0024,
    depthDeg: 0.0019,
    height: 140,
    baseHeight: 0,
  },
  {
    id: "mumbai-bkc-2",
    name: "BKC Mobility Plaza",
    city: "Mumbai",
    lon: 72.8712,
    lat: 19.0678,
    widthDeg: 0.0019,
    depthDeg: 0.0017,
    height: 110,
    baseHeight: 0,
  },
  // Bengaluru — MG Road / Indiranagar
  {
    id: "blr-mg-1",
    name: "MG Road Utility Tower",
    city: "Bengaluru",
    lon: 77.6066,
    lat: 12.9756,
    widthDeg: 0.002,
    depthDeg: 0.0016,
    height: 105,
    baseHeight: 0,
  },
  {
    id: "blr-indiranagar-1",
    name: "Indiranagar 100ft EV Hub",
    city: "Bengaluru",
    lon: 77.6408,
    lat: 12.9784,
    widthDeg: 0.0021,
    depthDeg: 0.0017,
    height: 75,
    baseHeight: 0,
  },
  // Chennai — Guindy / IT Corridor
  {
    id: "chennai-guindy-1",
    name: "Guindy Industrial Tech Park",
    city: "Chennai",
    lon: 80.2206,
    lat: 13.0067,
    widthDeg: 0.0023,
    depthDeg: 0.0018,
    height: 100,
    baseHeight: 0,
  },
  {
    id: "chennai-omr-1",
    name: "Taramani EV Research Campus",
    city: "Chennai",
    lon: 80.2433,
    lat: 12.9896,
    widthDeg: 0.0022,
    depthDeg: 0.002,
    height: 120,
    baseHeight: 0,
  },
  // Hyderabad — HITEC City
  {
    id: "hyd-hitec-1",
    name: "HITEC Cyber Towers Block",
    city: "Hyderabad",
    lon: 78.3808,
    lat: 17.4504,
    widthDeg: 0.0024,
    depthDeg: 0.002,
    height: 130,
    baseHeight: 0,
  },
  {
    id: "hyd-hitec-2",
    name: "Madhapur Charging & Tech Hub",
    city: "Hyderabad",
    lon: 78.3852,
    lat: 17.4468,
    widthDeg: 0.0019,
    depthDeg: 0.0018,
    height: 90,
    baseHeight: 0,
  },
  // Pune — Hinjewadi
  {
    id: "pune-hinjewadi-1",
    name: "Hinjewadi Phase 1 IT Campus",
    city: "Pune",
    lon: 73.7389,
    lat: 18.5913,
    widthDeg: 0.0025,
    depthDeg: 0.002,
    height: 95,
    baseHeight: 0,
  },
  {
    id: "pune-hinjewadi-2",
    name: "Hinjewadi EV Corridor Hub",
    city: "Pune",
    lon: 73.7435,
    lat: 18.5891,
    widthDeg: 0.002,
    depthDeg: 0.0017,
    height: 80,
    baseHeight: 0,
  },
];

function buildLandmarkGeoJson() {
  return {
    type: "FeatureCollection" as const,
    features: INDIA_3D_LANDMARK_SPECS.map((block) => {
      const halfW = block.widthDeg / 2;
      const halfD = block.depthDeg / 2;
      const minLon = block.lon - halfW;
      const maxLon = block.lon + halfW;
      const minLat = block.lat - halfD;
      const maxLat = block.lat + halfD;

      return {
        type: "Feature" as const,
        id: block.id,
        properties: {
          name: block.name,
          city: block.city,
          height: block.height,
          base_height: block.baseHeight,
        },
        geometry: {
          type: "Polygon" as const,
          coordinates: [
            [
              [minLon, minLat],
              [maxLon, minLat],
              [maxLon, maxLat],
              [minLon, maxLat],
              [minLon, minLat],
            ],
          ],
        },
      };
    }),
  };
}

export function isUsingCustomMapStyleUrl(): boolean {
  const customUrl = process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL;
  return typeof customUrl === "string" && customUrl.trim().length > 0;
}

export interface MapStyleOption {
  id: MapStyleMode;
  label: string;
  available: boolean;
  attribution: string;
  unavailableReason: string | null;
}

export function getAvailableMapStyles(): MapStyleOption[] {
  const satelliteUrl = process.env.NEXT_PUBLIC_SATELLITE_TILE_URL?.trim();
  const terrainUrl =
    process.env.NEXT_PUBLIC_TERRAIN_STYLE_URL?.trim() ||
    process.env.NEXT_PUBLIC_TERRAIN_TILE_URL?.trim();

  return [
    {
      id: "standard",
      label: "Standard",
      available: true,
      attribution: isUsingCustomMapStyleUrl()
        ? `Custom Vector Style • ${OSM_ATTRIBUTION}`
        : OPENFREEMAP_ATTRIBUTION,
      unavailableReason: null,
    },
    {
      id: "satellite",
      label: "Satellite",
      available: Boolean(satelliteUrl),
      attribution:
        process.env.NEXT_PUBLIC_SATELLITE_ATTRIBUTION?.trim() ||
        "Configured Satellite Imagery",
      unavailableReason: satelliteUrl
        ? null
        : "Satellite requires NEXT_PUBLIC_SATELLITE_TILE_URL (no unverified imagery used).",
    },
    {
      id: "terrain",
      label: "Terrain",
      available: Boolean(terrainUrl),
      attribution:
        process.env.NEXT_PUBLIC_TERRAIN_ATTRIBUTION?.trim() ||
        `Configured Terrain • ${OSM_ATTRIBUTION}`,
      unavailableReason: terrainUrl
        ? null
        : "Terrain requires NEXT_PUBLIC_TERRAIN_STYLE_URL or NEXT_PUBLIC_TERRAIN_TILE_URL.",
    },
  ];
}

export function getMapStyleAttribution(
  styleMode: MapStyleMode,
  usingFallbackRaster: boolean
): string {
  if (usingFallbackRaster) {
    return OSM_ATTRIBUTION;
  }
  const option = getAvailableMapStyles().find((item) => item.id === styleMode);
  return option?.attribution ?? OPENFREEMAP_ATTRIBUTION;
}

export function resolveIndiaMapStyle(
  viewMode: MapViewMode,
  styleMode: MapStyleMode = "standard"
): StyleSpecification | string {
  if (styleMode === "satellite") {
    const satelliteUrl = process.env.NEXT_PUBLIC_SATELLITE_TILE_URL?.trim();
    if (satelliteUrl) {
      const satAttr =
        process.env.NEXT_PUBLIC_SATELLITE_ATTRIBUTION?.trim() ||
        "Configured Satellite Imagery";
      return {
        version: 8,
        name: "VoltPath Satellite",
        sources: {
          satellite: {
            type: "raster",
            tiles: [satelliteUrl],
            tileSize: 256,
            attribution: satAttr,
            maxzoom: 19,
          },
        },
        layers: [
          {
            id: "satellite-base",
            type: "raster",
            source: "satellite",
          },
        ],
      };
    }
  }

  if (styleMode === "terrain") {
    const terrainStyleUrl = process.env.NEXT_PUBLIC_TERRAIN_STYLE_URL?.trim();
    if (terrainStyleUrl) {
      return terrainStyleUrl;
    }
    const terrainTileUrl = process.env.NEXT_PUBLIC_TERRAIN_TILE_URL?.trim();
    if (terrainTileUrl) {
      const terrainAttr =
        process.env.NEXT_PUBLIC_TERRAIN_ATTRIBUTION?.trim() ||
        `Configured Terrain • ${OSM_ATTRIBUTION}`;
      return {
        version: 8,
        name: "VoltPath Terrain",
        sources: {
          terrain: {
            type: "raster",
            tiles: [terrainTileUrl],
            tileSize: 256,
            attribution: terrainAttr,
            maxzoom: 17,
          },
        },
        layers: [
          {
            id: "terrain-base",
            type: "raster",
            source: "terrain",
          },
        ],
      };
    }
  }

  const customStyleUrl = process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL?.trim();
  if (customStyleUrl) {
    return customStyleUrl;
  }

  return OPENFREEMAP_LIBERTY_STYLE_URL;
}

export function applyVector3DBuildingsAndZoomRules(
  map: MapLibreMap,
  viewMode: MapViewMode
): void {
  try {
    const targetVisibility = viewMode === "3d" ? "visible" : "none";
    const style = typeof map.getStyle === "function" ? map.getStyle() : null;
    const layers = style?.layers ?? [];
    for (const layer of layers) {
      if (layer.type === "fill-extrusion" && map.getLayer(layer.id)) {
        map.setLayoutProperty(layer.id, "visibility", targetVisibility);
      }
    }
    if (map.getLayer(VOLTPATH_3D_BUILDINGS_LAYER_ID)) {
      map.setLayoutProperty(
        VOLTPATH_3D_BUILDINGS_LAYER_ID,
        "visibility",
        targetVisibility
      );
    }
  } catch {
    // Ignore transient style-loading errors during transitions
  }
}

export function buildIndiaMapStyle(
  viewMode: MapViewMode
): StyleSpecification | string {
  const customStyleUrl = process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL?.trim();
  if (customStyleUrl) {
    return customStyleUrl;
  }

  return {
    version: 8,
    name: "VoltPath India OpenStreetMap",
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        attribution: OSM_ATTRIBUTION,
        maxzoom: 19,
      },
      [VOLTPATH_3D_LANDMARKS_SOURCE_ID]: {
        type: "geojson",
        data: buildLandmarkGeoJson(),
      },
    },
    layers: [
      {
        id: "osm-base",
        type: "raster",
        source: "osm",
      },
      {
        id: VOLTPATH_3D_BUILDINGS_LAYER_ID,
        type: "fill-extrusion",
        source: VOLTPATH_3D_LANDMARKS_SOURCE_ID,
        layout: {
          visibility: viewMode === "3d" ? "visible" : "none",
        },
        paint: {
          "fill-extrusion-color": "#1e293b",
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-base": ["get", "base_height"],
          "fill-extrusion-opacity": 0.72,
        },
      },
    ],
  };
}

const EARTH_RADIUS_KM = 6371.0;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(Math.max(value, min), max);
}

function normalizeBearingDegrees(deg: number): number {
  if (!Number.isFinite(deg)) {
    return 0;
  }
  return ((deg % 360) + 360) % 360;
}

/**
 * Computes great-circle distance in kilometers between two `[lon, lat]` coordinates.
 */
export function haversineDistanceKm(
  a: [number, number],
  b: [number, number]
): number {
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;

  if (lon1 === lon2 && lat1 === lat2) {
    return 0;
  }

  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLon = Math.sin(dLon / 2);

  const h = clamp(
    sinHalfLat * sinHalfLat +
      Math.cos(phi1) * Math.cos(phi2) * sinHalfLon * sinHalfLon,
    0,
    1
  );

  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Computes initial compass bearing in clockwise degrees `[0, 360)` from North (`0°` = North, `90°` = East).
 * Coordinates use GeoJSON `[lon, lat]` order.
 */
export function computeBearingDegrees(
  from: [number, number],
  to: [number, number]
): number {
  const [lon1, lat1] = from;
  const [lon2, lat2] = to;

  if (lon1 === lon2 && lat1 === lat2) {
    return 0;
  }

  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const dLambda = toRadians(lon2 - lon1);

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

  const thetaDeg = (Math.atan2(y, x) * 180) / Math.PI;
  return normalizeBearingDegrees(thetaDeg);
}

/**
 * Builds an array of cumulative distances in kilometers along a GeoJSON coordinate array `[lon, lat][]`.
 */
export function buildCumulativeDistancesKm(coordinates: number[][]): number[] {
  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    return [];
  }

  const cumulative: number[] = [0];
  for (let i = 1; i < coordinates.length; i += 1) {
    const prev = coordinates[i - 1];
    const curr = coordinates[i];
    const segmentKm = haversineDistanceKm(
      [prev[0] ?? 0, prev[1] ?? 0],
      [curr[0] ?? 0, curr[1] ?? 0]
    );
    cumulative.push(cumulative[i - 1] + segmentKm);
  }
  return cumulative;
}

function findNonZeroSegmentBearing(
  coordinates: number[][],
  preferredIndex: number
): number {
  for (let i = preferredIndex; i < coordinates.length - 1; i += 1) {
    const a: [number, number] = [coordinates[i][0] ?? 0, coordinates[i][1] ?? 0];
    const b: [number, number] = [
      coordinates[i + 1][0] ?? 0,
      coordinates[i + 1][1] ?? 0,
    ];
    if (a[0] !== b[0] || a[1] !== b[1]) {
      return computeBearingDegrees(a, b);
    }
  }
  for (let i = Math.min(preferredIndex - 1, coordinates.length - 2); i >= 0; i -= 1) {
    const a: [number, number] = [coordinates[i][0] ?? 0, coordinates[i][1] ?? 0];
    const b: [number, number] = [
      coordinates[i + 1][0] ?? 0,
      coordinates[i + 1][1] ?? 0,
    ];
    if (a[0] !== b[0] || a[1] !== b[1]) {
      return computeBearingDegrees(a, b);
    }
  }
  return 0;
}

export interface RouteInterpolationPoint {
  lon: number;
  lat: number;
  bearingDeg: number;
  distanceCoveredKm: number;
  totalDistanceKm: number;
}

/**
 * Interpolates a vehicle position and compass bearing along a polyline for a progress ratio in `[0, 1]`.
 */
export function interpolateAlongRoute(
  coordinates: number[][],
  ratio: number
): RouteInterpolationPoint {
  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    return {
      lon: INDIA_DEFAULT_CENTER[0],
      lat: INDIA_DEFAULT_CENTER[1],
      bearingDeg: 0,
      distanceCoveredKm: 0,
      totalDistanceKm: 0,
    };
  }

  if (coordinates.length === 1) {
    return {
      lon: coordinates[0][0] ?? INDIA_DEFAULT_CENTER[0],
      lat: coordinates[0][1] ?? INDIA_DEFAULT_CENTER[1],
      bearingDeg: 0,
      distanceCoveredKm: 0,
      totalDistanceKm: 0,
    };
  }

  const clampedRatio = clamp(ratio, 0, 1);
  const cumulative = buildCumulativeDistancesKm(coordinates);
  const totalDistanceKm = cumulative[cumulative.length - 1] ?? 0;

  if (totalDistanceKm <= 0) {
    return {
      lon: coordinates[0][0] ?? INDIA_DEFAULT_CENTER[0],
      lat: coordinates[0][1] ?? INDIA_DEFAULT_CENTER[1],
      bearingDeg: 0,
      distanceCoveredKm: 0,
      totalDistanceKm: 0,
    };
  }

  if (clampedRatio >= 1) {
    const last = coordinates[coordinates.length - 1];
    return {
      lon: last[0] ?? INDIA_DEFAULT_CENTER[0],
      lat: last[1] ?? INDIA_DEFAULT_CENTER[1],
      bearingDeg: findNonZeroSegmentBearing(coordinates, coordinates.length - 2),
      distanceCoveredKm: totalDistanceKm,
      totalDistanceKm,
    };
  }

  const targetDistanceKm = clampedRatio * totalDistanceKm;

  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const startDist = cumulative[i];
    const endDist = cumulative[i + 1];
    if (targetDistanceKm <= endDist || i === coordinates.length - 2) {
      const segDist = endDist - startDist;
      const p0: [number, number] = [coordinates[i][0] ?? 0, coordinates[i][1] ?? 0];
      const p1: [number, number] = [
        coordinates[i + 1][0] ?? 0,
        coordinates[i + 1][1] ?? 0,
      ];

      if (segDist <= 1e-12) {
        return {
          lon: p0[0],
          lat: p0[1],
          bearingDeg: findNonZeroSegmentBearing(coordinates, i),
          distanceCoveredKm: targetDistanceKm,
          totalDistanceKm,
        };
      }

      const localT = clamp((targetDistanceKm - startDist) / segDist, 0, 1);
      return {
        lon: p0[0] + localT * (p1[0] - p0[0]),
        lat: p0[1] + localT * (p1[1] - p0[1]),
        bearingDeg: computeBearingDegrees(p0, p1),
        distanceCoveredKm: targetDistanceKm,
        totalDistanceKm,
      };
    }
  }

  const last = coordinates[coordinates.length - 1];
  return {
    lon: last[0] ?? INDIA_DEFAULT_CENTER[0],
    lat: last[1] ?? INDIA_DEFAULT_CENTER[1],
    bearingDeg: findNonZeroSegmentBearing(coordinates, coordinates.length - 2),
    distanceCoveredKm: totalDistanceKm,
    totalDistanceKm,
  };
}

export interface LiveGpsRouteProjection {
  progressRatio: number;
  distanceCoveredKm: number;
  remainingDistanceKm: number;
  distanceFromRouteKm: number;
  bearingDeg: number;
}

/**
 * Projects a live browser Geolocation reading onto the active route polyline purely client-side,
 * computing progress, remaining distance, off-route distance, and compass bearing without any network calls.
 */
export function projectLiveGpsOntoRoute(
  gpsLat: number,
  gpsLon: number,
  coordinates: number[][],
  gpsHeadingDeg?: number | null,
  previousCoord?: [number, number] | null
): LiveGpsRouteProjection {
  const hasValidGpsHeading =
    typeof gpsHeadingDeg === "number" &&
    Number.isFinite(gpsHeadingDeg) &&
    gpsHeadingDeg >= 0;

  const resolveMovementBearing = (fallbackBearing: number): number => {
    if (hasValidGpsHeading) {
      return normalizeBearingDegrees(gpsHeadingDeg);
    }
    if (
      previousCoord &&
      haversineDistanceKm(previousCoord, [gpsLon, gpsLat]) > 0.002
    ) {
      return computeBearingDegrees(previousCoord, [gpsLon, gpsLat]);
    }
    return fallbackBearing;
  };

  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    return {
      progressRatio: 0,
      distanceCoveredKm: 0,
      remainingDistanceKm: 0,
      distanceFromRouteKm: 0,
      bearingDeg: resolveMovementBearing(0),
    };
  }

  if (coordinates.length === 1) {
    const only: [number, number] = [
      coordinates[0][0] ?? gpsLon,
      coordinates[0][1] ?? gpsLat,
    ];
    return {
      progressRatio: 0,
      distanceCoveredKm: 0,
      remainingDistanceKm: 0,
      distanceFromRouteKm: haversineDistanceKm([gpsLon, gpsLat], only),
      bearingDeg: resolveMovementBearing(0),
    };
  }

  const cumulative = buildCumulativeDistancesKm(coordinates);
  const totalDistanceKm = cumulative[cumulative.length - 1] ?? 0;

  let bestSegmentIndex = 0;
  let bestT = 0;
  let bestDistanceKm = Number.POSITIVE_INFINITY;

  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const lonA = coordinates[i][0] ?? 0;
    const latA = coordinates[i][1] ?? 0;
    const lonB = coordinates[i + 1][0] ?? 0;
    const latB = coordinates[i + 1][1] ?? 0;

    // Equirectangular local scaling keeps projection accurate across all India latitudes.
    const cosLat = Math.max(0.01, Math.cos(toRadians((latA + latB) / 2)));
    const ax = lonA * cosLat;
    const ay = latA;
    const bx = lonB * cosLat;
    const by = latB;
    const px = gpsLon * cosLat;
    const py = gpsLat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    const t =
      lenSq > 1e-18
        ? clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1)
        : 0;

    const projLon = lonA + t * (lonB - lonA);
    const projLat = latA + t * (latB - latA);
    const distKm = haversineDistanceKm([gpsLon, gpsLat], [projLon, projLat]);

    if (distKm < bestDistanceKm) {
      bestDistanceKm = distKm;
      bestSegmentIndex = i;
      bestT = t;
    }
  }

  const segmentLengthKm =
    (cumulative[bestSegmentIndex + 1] ?? 0) - (cumulative[bestSegmentIndex] ?? 0);
  const distanceCoveredKm =
    (cumulative[bestSegmentIndex] ?? 0) + bestT * segmentLengthKm;
  const remainingDistanceKm = Math.max(0, totalDistanceKm - distanceCoveredKm);
  const progressRatio =
    totalDistanceKm > 0 ? clamp(distanceCoveredKm / totalDistanceKm, 0, 1) : 0;

  const routeSegmentBearing = findNonZeroSegmentBearing(
    coordinates,
    bestSegmentIndex
  );

  return {
    progressRatio,
    distanceCoveredKm,
    remainingDistanceKm,
    distanceFromRouteKm: Number.isFinite(bestDistanceKm) ? bestDistanceKm : 0,
    bearingDeg: resolveMovementBearing(routeSegmentBearing),
  };
}
