---
phase: 4
plan: 06
wave: 6
depends_on: ["03", "04", "05"]
files_modified:
  - frontend/src/components/navigate/IndiaMapCanvas.tsx
  - frontend/src/components/navigate/NavigateView.tsx
  - frontend/src/app/navigate/page.tsx
  - frontend/src/components/Navbar.tsx
  - frontend/src/app/page.tsx
  - frontend/tests/navigation.test.tsx
  - frontend/tests/branding.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Interactive /navigate page renders a MapLibre GL JS India map with 2D/3D toggle (pitch & 3D buildings extrusion), mandatory '© OpenStreetMap contributors' attribution, route comparison GeoJSON overlays, and India charging station markers"
    - "Charging station cards and map popups strictly separate static station metadata from live availability (is_live_verified=false, explicit 'Live Status Unverified / Unknown' label) and highlight compatible charging stops when SoC drops below safety buffer"
    - "3D navigation view renders the Three.js 3D vehicle aligned to route bearing across all 8 categories and prominently displays '3D Preview: Generic [Category] Model — exact vehicle 3D model unavailable' when generic fallback is active"
    - "Route Preview Mode provides play/pause/reset, speed multiplier (1x/2x/5x/10x), scrubber, and live distance/SoC telemetry; Live GPS Navigation Mode uses navigator.geolocation.watchPosition (checking window.isSecureContext and handling permission/unavailable/timeout errors cleanly) updating the 3D vehicle locally without polling public routing APIs per GPS tick; IndiaMapCanvas gracefully falls back to a 2D route/telemetry card if WebGL is unavailable"
    - "Navbar 'Navigate' and Home pillar CTA route to /navigate while preserving strict 'VoltPath' branding (zero 'VoltPath AI') and identical VoltPath_Neon_Emblem.png SHA-256"
  artifacts:
    - path: "frontend/src/components/navigate/IndiaMapCanvas.tsx"
      provides: "MapLibre GL JS 2D/3D canvas component with route layers, charger markers, popup inspection, and ThreeVehicleLayer lifecycle"
    - path: "frontend/src/components/navigate/NavigateView.tsx"
      provides: "Interactive India smart navigation workspace (location search, EV & strategy comparison, stations & stops, Route Preview, Live GPS Navigation, and telemetry HUD)"
    - path: "frontend/src/app/navigate/page.tsx"
      provides: "Next.js 15 App Router /navigate page wrapped in Suspense"
    - path: "frontend/src/components/Navbar.tsx"
      provides: "Updated Navbar routing 'Navigate' to /navigate with active state"
    - path: "frontend/src/app/page.tsx"
      provides: "Updated Home page linking the navigate pillar CTA to /navigate"
    - path: "frontend/tests/navigation.test.tsx"
      provides: "Vitest DOM tests for 2D/3D toggle, geocoding/routing, static-vs-live stations, generic 3D fallback label, Route Preview controls, and Live GPS watchPosition zero-API-polling behavior"
    - path: "frontend/tests/branding.test.tsx"
      provides: "Updated branding & navigation assertions confirming Navigate links to /navigate"
  key_links:
    - from: "frontend/src/components/navigate/NavigateView.tsx"
      to: "frontend/src/lib/navigationApi.ts"
      via: "geocodeIndiaLocation, planEvRoutes, fetchChargingStations"
    - from: "frontend/src/components/navigate/IndiaMapCanvas.tsx"
      to: "frontend/src/lib/threeVehicleLayer.ts & mapStyle.ts"
      via: "Mounting MapLibre GL JS + ThreeVehicleLayer + 2D/3D pitch/extrusion toggle"
    - from: "frontend/src/components/Navbar.tsx & app/page.tsx"
      to: "frontend/src/app/navigate/page.tsx"
      via: "<Link href='/navigate'>"
---

# Plan 4.06: Milestone 4C (Part 3) — Interactive `/navigate` 2D/3D India Navigation UI, Preview/Live GPS & Wiring

## Objective
Build the interactive 2D/3D India Map and 3D Vehicle Navigation experience at `/navigate` (`IndiaMapCanvas.tsx`, `NavigateView.tsx`, `app/navigate/page.tsx`), wire `"Navigate"` in `Navbar.tsx` and the Home CTA to `/navigate`, strictly preserve `"VoltPath"` branding and `VoltPath_Neon_Emblem.png`, and prove all functional, policy, and GPS/preview behaviors with Vitest DOM tests, `npm run build`, `npm run typecheck`, and logo integrity checks.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- frontend/src/types/navigation.ts
- frontend/src/lib/navigationApi.ts
- frontend/src/lib/mapStyle.ts
- frontend/src/lib/vehicle3dFactory.ts
- frontend/src/lib/threeVehicleLayer.ts
- frontend/src/components/Navbar.tsx
- frontend/src/app/page.tsx
- frontend/tests/branding.test.tsx

## Tasks

<task type="auto">
  <name>Build IndiaMapCanvas component wrapping MapLibre GL JS (2D/3D), route/station layers, and ThreeVehicleLayer</name>
  <files>
    frontend/src/components/navigate/IndiaMapCanvas.tsx
  </files>
  <action>
    Implement the client-side `IndiaMapCanvas` component mounting MapLibre GL JS dynamically inside `useEffect`, rendering OSM 2D/3D layers, routes, India charging station markers, and the Three.js 3D vehicle layer cleanly without leaking WebGL contexts or breaking Next.js SSR.

    Steps:
    1. Create `frontend/src/components/navigate/IndiaMapCanvas.tsx` (`"use client"`):
       - Props: `viewMode: MapViewMode`, `routes: RouteOption[]`, `selectedStrategy: RouteStrategy`, `stations: ChargingStation[]`, `recommendedStops: ChargingStopRecommendation[]`, `vehiclePose: { lon: number; lat: number; bearingDeg: number } | null`, `vehicleCategory: VehicleCategory`, `vehicleAssetUrl: string | null`, `followVehicle: boolean`, `onSelectStation?: (station: ChargingStation) => void`, `onMapReady?: () => void`.
       - Dynamically load `maplibre-gl` inside `useEffect` (`const maplibregl = (await import("maplibre-gl")).default;`) and import `"maplibre-gl/dist/maplibre-gl.css"` safely so SSR pre-rendering of `/navigate` succeeds with zero `window` reference errors.
       - Wrap WebGL/MapLibre initialization in a WebGL-support check (`canvas.getContext("webgl2") || canvas.getContext("webgl")`) + `try/catch`: if WebGL is unavailable or initialization fails, render a graceful **2D Fallback Summary Panel** (displaying active route distance, duration, coordinates/waypoints, and station list with `© OpenStreetMap contributors` attribution and a clear notice that WebGL 2D/3D map rendering is unavailable in this browser).
       - Initialize MapLibre `Map` centered on `INDIA_DEFAULT_CENTER` (`[78.9629, 20.5937]`, `zoom: 4.6`) using `buildIndiaMapStyle(viewMode)` with `AttributionControl({ compact: false })` and `NavigationControl`.
       - On map `load`:
         - Add GeoJSON sources & `line` layers for alternative routes (muted slate) and active selected route (neon cyan `#22d3ee`).
         - Add Three.js custom layer (`createThreeVehicleLayer`) cleanly and update `setVehiclePose` + `setVehicleCategory` whenever props change without recreating the Map instance!
       - Synchronize `viewMode` (`"2d"` -> `pitch: 0, bearing: 0`, `voltpath-3d-buildings` visibility `"none"` vs `"3d"` -> `pitch: 60, bearing: vehiclePose?.bearingDeg ?? -17`, `voltpath-3d-buildings` visibility `"visible"`) via `map.easeTo(...)`.
       - Render interactive station & recommended stop markers (via MapLibre markers or GeoJSON circle layers + click handler calling `onSelectStation`) distinguishing recommended charging stops from general India stations.
       - Render a crisp non-overlapping attribution overlay inside the map container displaying `© OpenStreetMap contributors` (plus active route provider / `Open Charge Map (CC BY 4.0)` when stations are loaded, and `OSM_TILE_POLICY_NOTICE` when using default OSM dev tiles) so attribution is always readable in DOM and screenshots.
       - Clean up `map.remove()` on unmount.

    AVOID: Re-instantiating `new maplibregl.Map(...)` on every animation frame or GPS tick (update GeoJSON sources and `ThreeVehicleLayer` pose imperatively); AVOID importing `maplibre-gl` synchronously at top-level if it breaks SSR.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "MAP_CANVAS_BUILD_TSC_OK" } finally { Pop-Location }
  </verify>
  <done>
    `IndiaMapCanvas.tsx` compiles cleanly under strict TypeScript and mounts MapLibre GL JS + ThreeVehicleLayer safely without SSR errors.
  </done>
</task>

<task type="auto">
  <name>Build NavigateView (/navigate) with India search, strategy planner, Preview & Live GPS modes, and wire Navbar/Home links</name>
  <files>
    frontend/src/components/navigate/NavigateView.tsx
    frontend/src/app/navigate/page.tsx
    frontend/src/components/Navbar.tsx
    frontend/src/app/page.tsx
  </files>
  <action>
    Implement the full `/navigate` smart EV navigation workspace and update `Navbar.tsx` + `page.tsx` links while strictly preserving `"VoltPath"` branding.

    Steps:
    1. Create `frontend/src/components/navigate/NavigateView.tsx` (`"use client"`) and export `NavigateRouteClient` (reading optional `?vehicleId=` via `useSearchParams`):
       - **EV Selector & Explicit 3D Fallback Notice**:
         - Load catalog EVs (`fetchVehicles({ limit: 100 })`) across all 8 categories and initial India stations (`fetchChargingStations({ limit: 100 })`).
         - Display a prominent 3D Vehicle Model banner powered by `get3DModelNotice(selectedVehicle)` rendering the exact required text: `"3D Preview: Generic [Category] Model — exact vehicle 3D model unavailable"` when `is_generic_3d_fallback` is true.
       - **India Location Search & Route Planner**:
         - Origin & Destination search inputs calling `geocodeIndiaLocation(query)` with selectable dropdown results, plus 1-click India corridor presets (`INDIA_CORRIDOR_PRESETS` e.g. Bengaluru → Mysuru, Mumbai → Pune, Delhi → Jaipur) and `starting_soc_percent`, `provider` (`OSRM` vs `OpenRouteService`), `road_condition`, `ac_hvac_enabled`.
         - Button `"Plan EV Routes"` calling `planEvRoutes(...)`.
         - Display up to 4 strategy cards (`Shortest`, `Fastest`, `Energy-Efficient`, `Balanced`) showing `distance_km`, `duration_min`, `predicted_kwh` (`estimated — physics_model`), `remaining_soc_percent`, elevation profile summary (or explicit `elevation_disclosure` when OSRM omits elevation), and `cached` badge.
       - **India Charging Stations & Stop Recommender (Strict Static vs Live Separation)**:
         - Render compatible corridor stop recommendations when `charging_stop_needed` is true (with detour km, arrival SoC, target SoC, estimated charge time or unknown kW disclosure).
         - Render nearby/selected station detail card explicitly showing two separated blocks:
           - **Static Station Metadata** (operator, address, connectors + kW, `source_url`, `last_verified_at`)
           - **Verified Live Availability** (`is_live_verified ? ... : "Unverified / Unknown (Static data only — real-time occupancy is never fabricated)"`, badge showing `availability_status`).
       - **2D / 3D Toggle + Route Preview Mode + Live GPS Navigation Mode**:
         - **2D / 3D Map Toggle** button (`aria-pressed`, `"2D Map"` / `"3D Map"`).
         - **Route Preview Mode**: Play / Pause / Reset controls, Speed selector (`1x`, `2x`, `5x`, `10x`), progress slider (`0–100%`), `requestAnimationFrame` animation moving the 3D vehicle & bearing smoothly along the selected route.
         - **Live GPS Navigation Mode**: `"Start Live GPS Navigation"` / `"Stop Live GPS"` toggle checking `window.isSecureContext` and `navigator.geolocation`, then calling `navigator.geolocation.watchPosition`. On each GPS update, compute `projectLiveGpsOntoRoute(...)` locally to move the 3D vehicle, update bearing & telemetry **without calling `/api/v1/routes/plan`, OSRM, ORS, or Nominatim on GPS ticks**. Handle non-secure context, missing `navigator.geolocation`, or `watchPosition` error codes (`PERMISSION_DENIED`, `POSITION_UNAVAILABLE`, `TIMEOUT`) with a clear `role="alert"` fallback banner and `"Return to Route Preview"` action, and always call `clearWatch` on stop/unmount.
       - **Live Telemetry HUD**: `Distance Covered (km)`, `Remaining Distance (km)`, `Energy Used (kWh)`, `Projected Remaining SoC (%)`, `Bearing (°)`, `Speed (km/h)`.
    2. Create `frontend/src/app/navigate/page.tsx` wrapping `<NavigateRouteClient />` in `<Suspense>` with metadata `title: "2D/3D Smart Navigation — VoltPath"`.
    3. Update `frontend/src/components/Navbar.tsx`:
       - Change `{ label: "Navigate", href: "/#navigate" }` -> `{ label: "Navigate", href: "/navigate" }`.
       - Update `isLinkActive` to highlight `/navigate` (`pathname === "/navigate" || pathname.startsWith("/navigate/")`).
    4. Update `frontend/src/app/page.tsx`:
       - Add `href: "/navigate"` and `ctaLabel: "Launch 2D/3D Smart Navigation →"` to the `"navigate"` core pillar.

    AVOID: Polling `/api/v1/routes/plan` or Nominatim inside `navigator.geolocation.watchPosition`; AVOID displaying fake live charger occupancy; AVOID `"VoltPath AI"` anywhere.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/navigate` builds cleanly as a Next.js App Router page, `Navbar.tsx` and `page.tsx` link to `/navigate`, and `npm run build` + `npm run typecheck` pass.
  </done>
</task>

<task type="auto">
  <name>Write Vitest navigation tests, update branding tests, and verify build, typecheck, tests, and emblem integrity</name>
  <files>
    frontend/tests/navigation.test.tsx
    frontend/tests/branding.test.tsx
  </files>
  <action>
    Write comprehensive Vitest + React Testing Library tests for `/navigate` and run full frontend + branding verification.

    Steps:
    1. Create `frontend/tests/navigation.test.tsx`:
       - Mock `maplibre-gl` and `maplibre-gl/dist/maplibre-gl.css` cleanly in Vitest `vi.mock(...)` so jsdom tests verify map container rendering, `buildIndiaMapStyle`, and `setVehiclePose` / `setVehicleCategory` interactions without needing hardware WebGL.
       - Test 1 (**Initial load, OSM attribution & generic 3D fallback labels across categories**): verifies `© OpenStreetMap contributors` attribution, `"VoltPath"` branding (no `"VoltPath AI"`), and switching vehicles across categories (e.g., Tata Nexon.ev -> `"3D Preview: Generic Car Model — exact vehicle 3D model unavailable"`, Ather 450X -> `"3D Preview: Generic Two-Wheeler Model — exact vehicle 3D model unavailable"`, Mahindra Treo Plus -> `"3D Preview: Generic Three-Wheeler Model — exact vehicle 3D model unavailable"`).
       - Test 2 (**India geocoding, 4-strategy planning & static-vs-live charger honesty**): mocks `geocodeIndiaLocation`, `planEvRoutes`, `fetchChargingStations`; verifies strategy cards render distance, duration, `estimated — physics_model` kWh, remaining SoC, OSRM elevation disclosure, recommended charging stop, and explicit `is_live_verified=false` / `Unverified / Unknown` static-vs-live badge (never fake live availability).
       - Test 3 (**2D/3D Toggle & Route Preview Playback**): toggles `2D Map` <-> `3D Map` (`aria-pressed`), scrubs/plays Route Preview (`1x` / `5x`), and confirms live telemetry HUD updates distance covered & projected remaining SoC.
       - Test 4 (**Live GPS Navigation Mode without API polling + error fallback**):
         - Mock `navigator.geolocation.watchPosition` & `clearWatch`.
         - Activate Live GPS mode, emit 3 sequential GPS position ticks via captured `successCallback`, verify local telemetry updates cleanly while **`fetch` call count to `/api/v1/routes/plan` and `/api/v1/geocode` stays `0` during GPS ticks**!
         - Also test `errorCallback` (`PERMISSION_DENIED`) displays graceful error alert and `clearWatch` runs on stop/unmount.
       - Test 5 (**Graceful 2D fallback when WebGL is unavailable**): render `<IndiaMapCanvas>` with `HTMLCanvasElement.prototype.getContext` returning `null` for `webgl`/`webgl2`; verify the graceful 2D fallback panel renders without throwing an unhandled error.
    2. Update `frontend/tests/branding.test.tsx`: add assertion verifying `"Navigate"` link points to `/navigate` while preserving all existing branding checks.
    3. Run full frontend verification inside `frontend/`: `npm run build` BEFORE `npm run typecheck`, then `npm run test`; verify `VoltPath_Neon_Emblem.png` SHA-256 matches `frontend/public/VoltPath_Neon_Emblem.png`, confirm zero `"VoltPath AI"` strings exist across `backend/app`, `backend/data`, and `frontend/src`, and run a temporary dual-server smoke check (`uvicorn` + `next start`) verifying HTTP `200` on `/`, `/navigate`, and `/api/v1/stations`.

    AVOID: Running `npm run typecheck` before `npm run build`; AVOID modifying `VoltPath_Neon_Emblem.png`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }; $rootHash = (Get-FileHash "VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; $pubHash = (Get-FileHash "frontend\public\VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; if ($rootHash -ne $pubHash) { throw "Logo hash mismatch" }; $aiHits = Get-ChildItem backend\app,backend\ml,backend\data,frontend\src -Recurse -File | Select-String -Pattern "VoltPath\s*AI"; if ($aiHits) { throw "Found VoltPath AI branding leak" }; $pyExe = (Resolve-Path "backend\.venv\Scripts\python.exe").Path; $be = $null; $fe = $null; try { $be = Start-Process -FilePath $pyExe -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8016" -WorkingDirectory "backend" -PassThru -WindowStyle Hidden; $fe = Start-Process -FilePath "node" -ArgumentList ".\node_modules\next\dist\bin\next","start","-H","127.0.0.1","-p","3097" -WorkingDirectory "frontend" -PassThru -WindowStyle Hidden; $ok = $false; for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 400; try { $r1 = Invoke-WebRequest -Uri "http://127.0.0.1:8016/api/v1/stations" -UseBasicParsing -TimeoutSec 2; $r2 = Invoke-WebRequest -Uri "http://127.0.0.1:3097/navigate" -UseBasicParsing -TimeoutSec 2; if ($r1.StatusCode -eq 200 -and $r2.StatusCode -eq 200) { $ok = $true; break } } catch {} }; if (-not $ok) { throw "Dual-server smoke check failed" }; Write-Output "PHASE4_DUAL_SERVER_OK" } finally { if ($be -and -not $be.HasExited) { Stop-Process -Id $be.Id -Force }; if ($fe -and -not $fe.HasExited) { Stop-Process -Id $fe.Id -Force } }
  </verify>
  <done>
    `navigation.test.tsx`, `branding.test.tsx`, and all existing Vitest suites pass, `npm run build` + `npm run typecheck` exit `0`, and `VoltPath` branding + emblem SHA-256 remain intact.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `/navigate` renders an interactive 2D/3D MapLibre GL JS India map with `© OpenStreetMap contributors` attribution, route comparison overlays, and static-vs-live India charger popups
- [ ] Three.js 3D vehicle layer supports all 8 categories and displays `"3D Preview: Generic [Category] Model — exact vehicle 3D model unavailable"`
- [ ] Route Preview Mode (play/pause/speed/telemetry) and Live GPS Navigation Mode (`watchPosition` locally with zero routing API polling per tick + graceful error handling) work cleanly
- [ ] `Navbar.tsx` and Home CTA link to `/navigate` with strict `VoltPath` branding and untouched `VoltPath_Neon_Emblem.png`

## Success Criteria
- [ ] `npm run build`, `npm run typecheck`, and `npm run test` all pass in `frontend/`
- [ ] `VoltPath_Neon_Emblem.png` root and `frontend/public/` SHA-256 hashes match byte-for-byte (`1,080,234` bytes)
- [ ] Zero occurrences of `"VoltPath AI"` anywhere in codebase
