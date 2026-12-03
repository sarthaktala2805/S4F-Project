---
phase: 4
plan: 05
wave: 5
depends_on: ["04"]
files_modified:
  - frontend/src/lib/mapStyle.ts
  - frontend/src/lib/vehicle3dFactory.ts
  - frontend/src/lib/threeVehicleLayer.ts
  - frontend/tests/vehicle3d-and-map.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "buildIndiaMapStyle produces a valid MapLibre StyleSpecification using OpenStreetMap sources with mandatory '© OpenStreetMap contributors' attribution, optional NEXT_PUBLIC_MAPLIBRE_STYLE_URL override, and 3D fill-extrusion building geometry layer toggled cleanly between 2D and 3D modes"
    - "Route/GPS math helpers compute accurate Haversine distances, polyline progress interpolation, compass bearing degrees, and local live-GPS route projection client-side without external API polling"
    - "vehicle3dFactory.ts builds distinct, clean CC0 procedural Three.js 3D meshes for all 8 model_3d_category types (car, two_wheeler, three_wheeler, bus, truck, van, pickup, commercial), supports optional GLB loading when model_3d_asset_url is set, and returns the exact required fallback notice '3D Preview: Generic [Category] Model — exact vehicle 3D model unavailable'"
    - "threeVehicleLayer.ts implements MapLibre CustomLayerInterface rendering the 3D vehicle aligned to route bearing with MercatorCoordinate projection and clean WebGL disposal"
  artifacts:
    - path: "frontend/src/lib/mapStyle.ts"
      provides: "OSM MapLibre style builder (2D & 3D extrusion), India presets, Haversine/bearing/route-interpolation helpers"
    - path: "frontend/src/lib/vehicle3dFactory.ts"
      provides: "CC0 procedural Three.js 3D builders for all 8 vehicle categories, optional GLB loader, and generic fallback notice formatter"
    - path: "frontend/src/lib/threeVehicleLayer.ts"
      provides: "MapLibre CustomLayerInterface WebGL Three.js 3D vehicle layer with bearing alignment and resource cleanup"
    - path: "frontend/tests/vehicle3d-and-map.test.tsx"
      provides: "Vitest unit tests covering all 8 3D categories, fallback labels, route bearing/interpolation math, and OSM style attribution"
  key_links:
    - from: "frontend/src/lib/threeVehicleLayer.ts"
      to: "frontend/src/lib/vehicle3dFactory.ts"
      via: "buildVehicle3DMesh(vehicle.model_3d_category, vehicle.model_3d_asset_url) inside MapLibre custom WebGL layer"
    - from: "frontend/src/lib/threeVehicleLayer.ts"
      to: "maplibre-gl MercatorCoordinate"
      via: "Converting [lon, lat] and compass bearing into WebGL projection matrix"
---

# Plan 4.05: Milestone 4C (Part 2) — OSM 2D/3D Map Style, Navigation Math & Three.js 8-Category 3D Vehicle Layer

## Objective
Create the MapLibre GL JS OpenStreetMap 2D/3D style specification with mandatory attribution and 3D extruded building support, pure client-side polyline interpolation and live-GPS bearing/distance math helpers, and the Three.js custom WebGL 3D vehicle layer supporting all 8 `model_3d_category` types with explicit generic fallback disclosures — verified via Vitest unit tests, `npm run build`, and `npm run typecheck`.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- frontend/src/types/vehicle.ts
- frontend/src/types/navigation.ts
- frontend/vitest.config.ts

## Tasks

<task type="auto">
  <name>Implement OSM 2D/3D MapLibre style specification, India corridor presets, and client-side route/GPS math helpers</name>
  <files>
    frontend/src/lib/mapStyle.ts
  </files>
  <action>
    Build `frontend/src/lib/mapStyle.ts` containing the OpenStreetMap MapLibre style generator (supporting 2D flat and 3D pitched/extruded views), India corridor quick presets, and deterministic route/GPS geometry math.

    Steps:
    1. Define constants in `frontend/src/lib/mapStyle.ts`:
       - `OSM_ATTRIBUTION = "© OpenStreetMap contributors"`
       - `OSM_TILE_POLICY_NOTICE = "Development OSM raster tiles active; configure NEXT_PUBLIC_MAPLIBRE_STYLE_URL with a self-hosted or commercial tile style for production."`
       - `INDIA_DEFAULT_CENTER: [number, number] = [78.9629, 20.5937]` and `INDIA_DEFAULT_ZOOM = 4.6`.
       - `INDIA_CORRIDOR_PRESETS` (3–4 helpful 1-click corridors e.g., `Bengaluru → Mysuru`, `Mumbai → Pune`, `Delhi → Jaipur`, `Bengaluru → Chennai`).
    2. Implement `buildIndiaMapStyle(viewMode: MapViewMode): StyleSpecification | string`:
       - If `process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL` is configured (non-empty), return it cleanly so production deployments can swap in self-hosted Protomaps/OpenFreeMap/TileServer GL vector styles.
       - Otherwise return an inline MapLibre `StyleSpecification` (`version: 8`) with:
         - `sources.osm`: `type: "raster"`, `tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"]`, `tileSize: 256`, `attribution: OSM_ATTRIBUTION`, `maxzoom: 19`.
         - `sources["voltpath-3d-landmarks"]`: GeoJSON FeatureCollection with representative extruded 3D urban hub/corridor landmark polygons (Delhi NCR, Mumbai BKC, Bengaluru MG Road/Indiranagar, Chennai Guindy, Hyderabad HITEC City, Pune Hinjewadi) carrying `height` & `base_height` properties.
         - `layers`:
           - `osm-base` (`type: "raster"`, `source: "osm"`)
           - `voltpath-3d-buildings` (`type: "fill-extrusion"`, `source: "voltpath-3d-landmarks"`, `layout.visibility: viewMode === "3d" ? "visible" : "none"`, `paint: { "fill-extrusion-color": "#1e293b", "fill-extrusion-height": ["get", "height"], "fill-extrusion-base": ["get", "base_height"], "fill-extrusion-opacity": 0.72 }`).
         - Note: keep style builder SSR-safe (zero direct `window`/`document` access at module import time!).
    3. Implement pure client-side geometry & telemetry math helpers:
       - `haversineDistanceKm(a: [number, number], b: [number, number]): number` (`[lon, lat]` order).
       - `computeBearingDegrees(from: [number, number], to: [number, number]): number` (clockwise compass degrees `0..360` where `0` = North, `90` = East).
       - `buildCumulativeDistancesKm(coordinates: number[][]): number[]`.
       - `interpolateAlongRoute(coordinates: number[][], ratio: number): { lon: number; lat: number; bearingDeg: number; distanceCoveredKm: number; totalDistanceKm: number }` (`ratio` clamped to `[0, 1]`).
       - `projectLiveGpsOntoRoute(gpsLat: number, gpsLon: number, coordinates: number[][], gpsHeadingDeg?: number | null, previousCoord?: [number, number] | null): { progressRatio: number; distanceCoveredKm: number; remainingDistanceKm: number; distanceFromRouteKm: number; bearingDeg: number }`:
         - Computes progress along route and bearing 100% locally on the client for `watchPosition` ticks!

    AVOID: Calling `window` or importing `maplibre-gl` runtime objects at top-level in `mapStyle.ts` (use `import type { StyleSpecification } from "maplibre-gl"` only so SSR & Vitest stay safe); AVOID omitting `© OpenStreetMap contributors` attribution.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "MAP_STYLE_BUILD_TSC_OK" } finally { Pop-Location }
  </verify>
  <done>
    `mapStyle.ts` compiles cleanly under strict TypeScript and exports OSM 2D/3D style builder and route/GPS geometry helpers.
  </done>
</task>

<task type="auto">
  <name>Build 8-category CC0 procedural Three.js vehicle factory, fallback label formatter, and MapLibre CustomLayerInterface</name>
  <files>
    frontend/src/lib/vehicle3dFactory.ts
    frontend/src/lib/threeVehicleLayer.ts
  </files>
  <action>
    Implement the Three.js 3D vehicle models for all 8 `model_3d_category` values with explicit generic fallback labels and mount them into MapLibre GL JS via `CustomLayerInterface`.

    Steps:
    1. Create `frontend/src/lib/vehicle3dFactory.ts`:
       - Define `CATEGORY_3D_DISPLAY_NAMES: Record<VehicleCategory, string>` mapping:
         - `car` -> `"Car"`
         - `two_wheeler` -> `"Two-Wheeler"`
         - `three_wheeler` -> `"Three-Wheeler"`
         - `bus` -> `"Bus"`
         - `truck` -> `"Truck"`
         - `van` -> `"Van"`
         - `pickup` -> `"Pickup"`
         - `commercial` -> `"Commercial"`
       - Implement `get3DModelNotice(vehicle: Pick<VehicleSummary, "make" | "model" | "model_3d_category" | "model_3d_asset_url" | "is_generic_3d_fallback"> | null)`:
         - When `vehicle` is null -> default generic `Car` fallback notice.
         - When `vehicle.is_generic_3d_fallback` is `true` OR `!vehicle.model_3d_asset_url`:
           Return `{ isGenericFallback: true, category: vehicle.model_3d_category, categoryLabel, label: "3D Preview: Generic ${categoryLabel} Model — exact vehicle 3D model unavailable", licenseNotice: "CC0 Procedural 3D Geometry (VoltPath)" }`.
         - Otherwise return exact model label with `isGenericFallback: false`.
       - Implement `buildProceduralVehicleGroup(category: VehicleCategory): THREE.Group`:
         - Build distinct, recognizable, low-poly CC0 Three.js `THREE.Group` models (with proper chassis, cabin/canopy, wheels, headlamp/cyan EV accent strip) for ALL 8 categories (`car`, `two_wheeler`, `three_wheeler` with 1 front + 2 rear wheels & auto-rickshaw canopy, `bus` elongated body + roof pod, `truck` cab + cargo trailer, `van`, `pickup` with open bed, `commercial` compact cab-over mini-truck).
         - Orient every model consistently with nose facing `+Y` (North at bearing `0°`) and up along `+Z` (MapLibre Mercator Z-up coordinate system!).
         - Tag `group.userData.model3dCategory = category`.
       - Implement optional `loadVehicle3DModel(category, assetUrl)`: resolves procedural mesh synchronously as instant fallback and, if `assetUrl` is provided, optionally loads `.glb` via `GLTFLoader` cleanly (catching load errors safely without crashing WebGL).
       - Implement `disposeThreeObject(root: THREE.Object3D)` to dispose geometries and materials cleanly on unmount/vehicle swap.
    2. Create `frontend/src/lib/threeVehicleLayer.ts`:
       - Implement `createThreeVehicleLayer(options)` returning a controller wrapping MapLibre `CustomLayerInterface` (`id: "voltpath-3d-vehicle"`, `type: "custom"`, `renderingMode: "3d"`):
         - `onAdd(map, gl)`: creates `THREE.Scene`, `THREE.Camera`, ambient + directional lights, `THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true })` (`autoClear = false`), and builds initial 3D vehicle mesh.
         - `render(gl, matrix)`: converts `[lon, lat]` via `MercatorCoordinate.fromLngLat([lon, lat], 0)`, scales appropriately so the vehicle stays crisp and clearly visible across zoom levels (with sensible meter-to-mercator scale clamped for zoomed-out vs street zoom), applies `bearingDeg` yaw rotation around Z-axis (`-bearingRad` matching MapLibre clockwise bearing from North), sets `camera.projectionMatrix` from MapLibre `matrix`, calls `renderer.resetState()` and `renderer.render(scene, camera)`, and triggers `map.triggerRepaint()` when animating.
         - Methods `setVehiclePose(lon: number, lat: number, bearingDeg: number)`, `setVehicleCategory(category: VehicleCategory, assetUrl?: string | null)`, `setVisible(visible: boolean)`, and `onRemove()` calling `disposeThreeObject`.

    AVOID: Creating a second `<canvas>` or calling `renderer.dispose()` on MapLibre's shared WebGL context (use `renderer.resetState()` and dispose only Three.js geometries/materials/meshes); AVOID accessing `window` or WebGL contexts at module import time.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "THREE_LAYER_BUILD_TSC_OK" } finally { Pop-Location }
  </verify>
  <done>
    `vehicle3dFactory.ts` and `threeVehicleLayer.ts` compile cleanly under strict TypeScript and support all 8 EV categories + MapLibre WebGL CustomLayerInterface.
  </done>
</task>

<task type="auto">
  <name>Write Vitest unit tests for all 8 3D categories, fallback labels, route/GPS math, and OSM style, and verify build/typecheck/tests</name>
  <files>
    frontend/tests/vehicle3d-and-map.test.tsx
  </files>
  <action>
    Write deterministic Vitest unit tests in `frontend/tests/vehicle3d-and-map.test.tsx` (matching `vitest.config.ts` `tests/**/*.test.tsx` glob) and run full frontend build + typecheck + test checks.

    Steps:
    1. Create `frontend/tests/vehicle3d-and-map.test.tsx`:
       - Verify `buildProceduralVehicleGroup(category)` produces non-empty `THREE.Group` meshes (`children.length >= 3`, distinct bounding box dimensions e.g. `bus` longer than `two_wheeler`, `three_wheeler` has 3 wheels) across ALL 8 `ALL_VEHICLE_CATEGORIES` (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`).
       - Verify `get3DModelNotice` produces the exact required label `"3D Preview: Generic [Category] Model — exact vehicle 3D model unavailable"` for every category when `is_generic_3d_fallback=true` or `model_3d_asset_url=null`, and switches to non-fallback label only when `is_generic_3d_fallback=false` and `model_3d_asset_url` is set.
       - Verify `buildIndiaMapStyle("2d")` and `buildIndiaMapStyle("3d")` (with unset `NEXT_PUBLIC_MAPLIBRE_STYLE_URL`) include `© OpenStreetMap contributors` attribution and toggle the `voltpath-3d-buildings` `fill-extrusion` layer visibility (`"none"` vs `"visible"`).
       - Verify `computeBearingDegrees`, `interpolateAlongRoute`, and `projectLiveGpsOntoRoute` compute accurate North (`0°`), East (`90°`), midpoint coordinates, and local distance/remaining km without any `fetch` calls.
    2. Run `npm run build` BEFORE `npm run typecheck`, then `npm run test` inside `frontend/`.

    AVOID: Naming the test `.test.ts` (Vitest config only matches `tests/**/*.test.tsx`); AVOID running `typecheck` before `build`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All Vitest unit tests in `vehicle3d-and-map.test.tsx` (and existing Phase 1–3 tests), `npm run build`, and `npm run typecheck` pass cleanly.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `buildIndiaMapStyle` supplies OSM map layers with `© OpenStreetMap contributors` attribution and 2D/3D `fill-extrusion` toggle
- [ ] All 8 `model_3d_category` models build clean Three.js geometry and emit the exact required `"3D Preview: Generic [Category] Model — exact vehicle 3D model unavailable"` label
- [ ] `threeVehicleLayer.ts` integrates Three.js onto MapLibre via `CustomLayerInterface` with Mercator projection and bearing rotation
- [ ] `npm run build`, `npm run typecheck`, and `npm run test` all exit `0`

## Success Criteria
- [ ] `vehicle3d-and-map.test.tsx` tests all 8 categories, fallback labels, OSM attribution, and GPS/route math
- [ ] `npm run build` compiles cleanly with zero SSR `window is not defined` errors
- [ ] `npm run typecheck` and `npm run test` exit `0`
