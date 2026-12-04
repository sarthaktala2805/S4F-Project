import type { StyleSpecification } from "maplibre-gl";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCumulativeDistancesKm,
  buildIndiaMapStyle,
  computeBearingDegrees,
  getAvailableMapStyles,
  getMapStyleAttribution,
  haversineDistanceKm,
  INDIA_CORRIDOR_PRESETS,
  INDIA_DEFAULT_CENTER,
  INDIA_DEFAULT_ZOOM,
  interpolateAlongRoute,
  OPENFREEMAP_ATTRIBUTION,
  OPENFREEMAP_LIBERTY_STYLE_URL,
  OSM_ATTRIBUTION,
  OSM_TILE_POLICY_NOTICE,
  projectLiveGpsOntoRoute,
  resolveIndiaMapStyle,
  VOLTPATH_3D_BUILDINGS_LAYER_ID,
} from "@/lib/mapStyle";
import {
  createThreeVehicleLayer,
  VOLTPATH_3D_VEHICLE_LAYER_ID,
} from "@/lib/threeVehicleLayer";
import {
  buildProceduralVehicleGroup,
  CATEGORY_3D_DISPLAY_NAMES,
  disposeThreeObject,
  get3DModelNotice,
  loadVehicle3DModel,
} from "@/lib/vehicle3dFactory";
import { ALL_VEHICLE_CATEGORIES, type VehicleCategory } from "@/types/vehicle";

const ORIGINAL_MAPLIBRE_STYLE_URL = process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL;

afterEach(() => {
  vi.restoreAllMocks();
  if (ORIGINAL_MAPLIBRE_STYLE_URL === undefined) {
    delete process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL;
  } else {
    process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL = ORIGINAL_MAPLIBRE_STYLE_URL;
  }
});

function countWheelMeshes(group: THREE.Group): number {
  let count = 0;
  group.traverse((obj) => {
    if (obj.name === "wheel" || obj.userData.part === "wheel") {
      count += 1;
    }
  });
  return count;
}

function getBoundingSize(group: THREE.Group): THREE.Vector3 {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  return box.getSize(new THREE.Vector3());
}

describe("vehicle3dFactory: 8-category CC0 procedural 3D models & fallback disclosures", () => {
  it("builds distinct, non-empty Three.js 3D groups across all 8 vehicle categories", () => {
    const sizes = new Map<VehicleCategory, THREE.Vector3>();

    for (const option of ALL_VEHICLE_CATEGORIES) {
      const category = option.slug;
      const group = buildProceduralVehicleGroup(category);

      expect(group).toBeInstanceOf(THREE.Group);
      expect(group.children.length).toBeGreaterThanOrEqual(3);
      expect(group.userData.model3dCategory).toBe(category);
      expect(group.userData.license).toBe("CC0-1.0");
      expect(group.userData.isGlbAsset).toBe(false);

      const size = getBoundingSize(group);
      expect(size.x).toBeGreaterThan(0.3);
      expect(size.y).toBeGreaterThan(1.2);
      expect(size.z).toBeGreaterThan(0.8);
      sizes.set(category, size);

      disposeThreeObject(group);
      expect(group.children.length).toBe(0);
    }

    expect(sizes.size).toBe(8);

    const busSize = sizes.get("bus")!;
    const truckSize = sizes.get("truck")!;
    const carSize = sizes.get("car")!;
    const twoWheelerSize = sizes.get("two_wheeler")!;

    // Bus and truck are significantly longer than car and two-wheeler along forward +Y axis.
    expect(busSize.y).toBeGreaterThan(carSize.y);
    expect(truckSize.y).toBeGreaterThan(carSize.y);
    expect(carSize.y).toBeGreaterThan(twoWheelerSize.y);
    expect(carSize.x).toBeGreaterThan(twoWheelerSize.x);
  });

  it("assigns category-accurate wheel counts including 3 wheels for three_wheeler", () => {
    const twoWheeler = buildProceduralVehicleGroup("two_wheeler");
    const threeWheeler = buildProceduralVehicleGroup("three_wheeler");
    const car = buildProceduralVehicleGroup("car");
    const bus = buildProceduralVehicleGroup("bus");
    const truck = buildProceduralVehicleGroup("truck");
    const van = buildProceduralVehicleGroup("van");
    const pickup = buildProceduralVehicleGroup("pickup");
    const commercial = buildProceduralVehicleGroup("commercial");

    expect(countWheelMeshes(twoWheeler)).toBe(2);
    expect(countWheelMeshes(threeWheeler)).toBe(3);
    expect(countWheelMeshes(car)).toBe(4);
    expect(countWheelMeshes(bus)).toBe(4);
    expect(countWheelMeshes(truck)).toBe(6);
    expect(countWheelMeshes(van)).toBe(4);
    expect(countWheelMeshes(pickup)).toBe(4);
    expect(countWheelMeshes(commercial)).toBe(4);

    for (const grp of [
      twoWheeler,
      threeWheeler,
      car,
      bus,
      truck,
      van,
      pickup,
      commercial,
    ]) {
      disposeThreeObject(grp);
    }
  });

  it("emits the exact generic fallback notice across all 8 categories and exact label when GLB is set", () => {
    const defaultNotice = get3DModelNotice(null);
    expect(defaultNotice.isGenericFallback).toBe(true);
    expect(defaultNotice.label).toBe(
      "3D Preview: Generic Car Model — exact vehicle 3D model unavailable"
    );

    for (const option of ALL_VEHICLE_CATEGORIES) {
      const category = option.slug;
      const expectedCategoryName = CATEGORY_3D_DISPLAY_NAMES[category];
      const expectedLabel = `3D Preview: Generic ${expectedCategoryName} Model — exact vehicle 3D model unavailable`;

      const fallbackTrueNotice = get3DModelNotice({
        make: "VoltPathTest",
        model: "ModelX",
        model_3d_category: category,
        model_3d_asset_url: "https://cdn.example.org/models/exact.glb",
        is_generic_3d_fallback: true,
      });
      expect(fallbackTrueNotice.isGenericFallback).toBe(true);
      expect(fallbackTrueNotice.category).toBe(category);
      expect(fallbackTrueNotice.label).toBe(expectedLabel);
      expect(fallbackTrueNotice.licenseNotice).toContain("CC0");

      const nullAssetNotice = get3DModelNotice({
        make: "VoltPathTest",
        model: "ModelY",
        model_3d_category: category,
        model_3d_asset_url: null,
        is_generic_3d_fallback: false,
      });
      expect(nullAssetNotice.isGenericFallback).toBe(true);
      expect(nullAssetNotice.label).toBe(expectedLabel);
    }

    const exactAssetNotice = get3DModelNotice({
      make: "Tata",
      model: "Nexon EV",
      model_3d_category: "car",
      model_3d_asset_url: "/models/tata-nexon.glb",
      is_generic_3d_fallback: false,
    });
    expect(exactAssetNotice.isGenericFallback).toBe(false);
    expect(exactAssetNotice.label).toBe("3D Model: Tata Nexon EV (Car)");
  });

  it("falls back safely to procedural geometry when model_3d_asset_url is absent or fails to load", async () => {
    const noUrlGroup = await loadVehicle3DModel("three_wheeler", null);
    expect(noUrlGroup.userData.model3dCategory).toBe("three_wheeler");
    expect(noUrlGroup.userData.isGlbAsset).toBe(false);
    expect(countWheelMeshes(noUrlGroup)).toBe(3);
    disposeThreeObject(noUrlGroup);

    const failedUrlGroup = await loadVehicle3DModel(
      "bus",
      "https://invalid.local/missing-bus.glb"
    );
    expect(failedUrlGroup.userData.model3dCategory).toBe("bus");
    expect(failedUrlGroup.userData.isGlbAsset).toBe(false);
    expect(failedUrlGroup.children.length).toBeGreaterThanOrEqual(3);
    disposeThreeObject(failedUrlGroup);
  });
});

describe("mapStyle: OSM attribution, 2D/3D fill-extrusion toggle, and style override", () => {
  it("exports required OSM attribution, tile policy notice, India defaults, and presets", () => {
    expect(OSM_ATTRIBUTION).toBe("© OpenStreetMap contributors");
    expect(OSM_TILE_POLICY_NOTICE).toContain("NEXT_PUBLIC_MAPLIBRE_STYLE_URL");
    expect(INDIA_DEFAULT_CENTER).toEqual([78.9629, 20.5937]);
    expect(INDIA_DEFAULT_ZOOM).toBeCloseTo(4.6, 4);
    expect(INDIA_CORRIDOR_PRESETS.length).toBeGreaterThanOrEqual(3);
    expect(
      INDIA_CORRIDOR_PRESETS.some((preset) =>
        preset.label.includes("Bengaluru")
      )
    ).toBe(true);
  });

  it("builds OSM MapLibre style with mandatory attribution and toggles 3D buildings layer cleanly", () => {
    delete process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL;

    const style2d = buildIndiaMapStyle("2d") as StyleSpecification;
    const style3d = buildIndiaMapStyle("3d") as StyleSpecification;

    expect(typeof style2d).toBe("object");
    expect(style2d.version).toBe(8);

    const osmSource = style2d.sources.osm as {
      type: string;
      tiles: string[];
      attribution?: string;
    };
    expect(osmSource.type).toBe("raster");
    expect(osmSource.tiles[0]).toContain("tile.openstreetmap.org");
    expect(osmSource.attribution).toBe("© OpenStreetMap contributors");

    const buildings2d = style2d.layers.find(
      (layer) => layer.id === VOLTPATH_3D_BUILDINGS_LAYER_ID
    );
    const buildings3d = style3d.layers.find(
      (layer) => layer.id === VOLTPATH_3D_BUILDINGS_LAYER_ID
    );

    expect(buildings2d?.type).toBe("fill-extrusion");
    expect(buildings2d?.layout?.visibility).toBe("none");
    expect(buildings3d?.type).toBe("fill-extrusion");
    expect(buildings3d?.layout?.visibility).toBe("visible");
  });

  it("returns NEXT_PUBLIC_MAPLIBRE_STYLE_URL directly when configured", () => {
    process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL =
      "https://tiles.voltpath.local/india-vector/style.json";

    expect(buildIndiaMapStyle("2d")).toBe(
      "https://tiles.voltpath.local/india-vector/style.json"
    );
    expect(buildIndiaMapStyle("3d")).toBe(
      "https://tiles.voltpath.local/india-vector/style.json"
    );
  });

  it("uses OpenFreeMap Liberty vector style by default and keeps unconfigured Satellite/Terrain disabled", () => {
    delete process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL;
    delete process.env.NEXT_PUBLIC_SATELLITE_TILE_URL;
    delete process.env.NEXT_PUBLIC_TERRAIN_STYLE_URL;
    delete process.env.NEXT_PUBLIC_TERRAIN_TILE_URL;

    expect(resolveIndiaMapStyle("3d", "standard")).toBe(
      OPENFREEMAP_LIBERTY_STYLE_URL
    );
    expect(getMapStyleAttribution("standard", false)).toBe(
      OPENFREEMAP_ATTRIBUTION
    );
    expect(getMapStyleAttribution("standard", true)).toBe(OSM_ATTRIBUTION);

    const options = getAvailableMapStyles();
    expect(options.find((o) => o.id === "standard")?.available).toBe(true);
    expect(options.find((o) => o.id === "satellite")?.available).toBe(false);
    expect(options.find((o) => o.id === "terrain")?.available).toBe(false);
  });
});

describe("mapStyle: client-side Haversine, compass bearing, interpolation & live GPS projection", () => {
  it("computes accurate cardinal compass bearings (North 0°, East 90°, South 180°, West 270°)", () => {
    const north = computeBearingDegrees([77.5946, 12.9716], [77.5946, 13.9716]);
    const south = computeBearingDegrees([77.5946, 13.9716], [77.5946, 12.9716]);
    const eastEquator = computeBearingDegrees([77.0, 0.0], [78.0, 0.0]);
    const westEquator = computeBearingDegrees([78.0, 0.0], [77.0, 0.0]);

    expect(north).toBeCloseTo(0, 4);
    expect(eastEquator).toBeCloseTo(90, 4);
    expect(south).toBeCloseTo(180, 4);
    expect(westEquator).toBeCloseTo(270, 4);
  });

  it("computes Haversine distances and interpolates polyline midpoint and endpoints accurately", () => {
    // Straight North-South segment followed by straight East segment
    const route: number[][] = [
      [77.0, 12.0],
      [77.0, 13.0],
      [77.0, 14.0],
    ];

    const segKm = haversineDistanceKm([77.0, 12.0], [77.0, 13.0]);
    expect(segKm).toBeGreaterThan(110);
    expect(segKm).toBeLessThan(112);

    const cumulative = buildCumulativeDistancesKm(route);
    expect(cumulative).toHaveLength(3);
    expect(cumulative[0]).toBe(0);
    expect(cumulative[2]).toBeCloseTo(segKm * 2, 5);

    const start = interpolateAlongRoute(route, -0.5);
    expect(start.lon).toBeCloseTo(77.0, 5);
    expect(start.lat).toBeCloseTo(12.0, 5);
    expect(start.distanceCoveredKm).toBe(0);

    const midpoint = interpolateAlongRoute(route, 0.5);
    expect(midpoint.lon).toBeCloseTo(77.0, 5);
    expect(midpoint.lat).toBeCloseTo(13.0, 4);
    expect(midpoint.bearingDeg).toBeCloseTo(0, 3);
    expect(midpoint.distanceCoveredKm).toBeCloseTo(segKm, 4);

    const end = interpolateAlongRoute(route, 1.5);
    expect(end.lon).toBeCloseTo(77.0, 5);
    expect(end.lat).toBeCloseTo(14.0, 5);
    expect(end.distanceCoveredKm).toBeCloseTo(end.totalDistanceKm, 5);
  });

  it("projects live GPS ticks onto route locally without making any fetch calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const route: number[][] = [
      [77.0, 12.0],
      [77.0, 13.0],
      [78.0, 13.0],
    ];

    // Live GPS sample halfway along leg 1 (Northbound) slightly offset East by 0.01 deg
    const projectionWithHeading = projectLiveGpsOntoRoute(
      12.5,
      77.01,
      route,
      12,
      [77.01, 12.48]
    );

    expect(projectionWithHeading.progressRatio).toBeGreaterThan(0.2);
    expect(projectionWithHeading.progressRatio).toBeLessThan(0.35);
    expect(projectionWithHeading.distanceCoveredKm).toBeGreaterThan(50);
    expect(projectionWithHeading.remainingDistanceKm).toBeGreaterThan(150);
    expect(projectionWithHeading.distanceFromRouteKm).toBeGreaterThan(0.5);
    expect(projectionWithHeading.distanceFromRouteKm).toBeLessThan(2.0);
    expect(projectionWithHeading.bearingDeg).toBeCloseTo(12, 4);

    // Without GPS heading, falls back to previousCoord movement bearing or route bearing
    const projectionWithoutHeading = projectLiveGpsOntoRoute(
      13.0,
      77.5,
      route,
      null,
      null
    );
    expect(projectionWithoutHeading.progressRatio).toBeGreaterThan(0.7);
    expect(projectionWithoutHeading.bearingDeg).toBeGreaterThan(85);
    expect(projectionWithoutHeading.bearingDeg).toBeLessThan(95);

    expect(fetchSpy).toHaveBeenCalledTimes(0);
  });
});

describe("threeVehicleLayer: MapLibre CustomLayerInterface controller", () => {
  it("exposes custom 3D layer metadata and updates pose/category/visibility cleanly", () => {
    const layer = createThreeVehicleLayer({
      initialLngLat: [77.5946, 12.9716],
      initialBearingDeg: 45,
      category: "three_wheeler",
    });

    expect(layer.id).toBe(VOLTPATH_3D_VEHICLE_LAYER_ID);
    expect(layer.type).toBe("custom");
    expect(layer.renderingMode).toBe("3d");

    layer.setVehiclePose(76.6394, 12.2958, 225);
    layer.setVehicleCategory("bus", null);
    layer.setVisible(false);
    layer.setAnimating(true);

    const state = layer.getState();
    expect(state.lon).toBeCloseTo(76.6394, 4);
    expect(state.lat).toBeCloseTo(12.2958, 4);
    expect(state.bearingDeg).toBe(225);
    expect(state.category).toBe("bus");
    expect(state.assetUrl).toBeNull();
    expect(state.visible).toBe(false);

    layer.onRemove();
  });
});
