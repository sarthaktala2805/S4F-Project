---
phase: 4
plan: 04
wave: 4
depends_on: ["03"]
files_modified:
  - backend/app/schemas/geocode.py
  - backend/app/services/geocoding_service.py
  - backend/app/services/__init__.py
  - backend/app/api/v1/geocode.py
  - backend/app/main.py
  - backend/tests/test_geocode_api.py
  - frontend/package.json
  - frontend/package-lock.json
  - frontend/src/types/navigation.ts
  - frontend/src/lib/navigationApi.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "GET /api/v1/geocode queries Nominatim with countrycodes=in, valid User-Agent header, thread-safe >= 1 req/sec rate limiting, TTL caching, and mandatory '© OpenStreetMap contributors' attribution"
    - "Offline pytest tests in test_geocode_api.py mock Nominatim via httpx.MockTransport and verify cache hits, >= 1s rate-limit spacing between distinct uncached queries, User-Agent header, error handling, and app.openapi()['paths']"
    - "frontend/package.json declares and installs maplibre-gl, three, and @types/three cleanly via npm install"
    - "frontend/src/types/navigation.ts and frontend/src/lib/navigationApi.ts match backend schemas for /api/v1/geocode, /api/v1/routes/plan, /api/v1/stations, and /api/v1/stations/along-route, compiling cleanly under npm run build and npm run typecheck"
  artifacts:
    - path: "backend/app/schemas/geocode.py"
      provides: "Pydantic v2 contracts for GeocodeResult and GeocodeResponse"
    - path: "backend/app/services/geocoding_service.py"
      provides: "Thread-safe TTL-cached, >=1 req/sec rate-limited Nominatim India geocoding service"
    - path: "backend/app/api/v1/geocode.py"
      provides: "FastAPI router exposing GET /api/v1/geocode"
    - path: "backend/tests/test_geocode_api.py"
      provides: "Offline pytest suite mocking Nominatim with httpx.MockTransport"
    - path: "frontend/package.json"
      provides: "maplibre-gl, three, and @types/three dependencies"
    - path: "frontend/src/types/navigation.ts"
      provides: "TypeScript types for geocoding, routes, elevation, stations, stops, and navigation modes"
    - path: "frontend/src/lib/navigationApi.ts"
      provides: "Typed fetch helpers reusing getApiBaseUrl and ApiError from vehiclesApi.ts"
  key_links:
    - from: "backend/app/api/v1/geocode.py"
      to: "backend/app/services/geocoding_service.py"
      via: "GET /api/v1/geocode calling geocode_india_location"
    - from: "backend/app/main.py"
      to: "backend/app/api/v1/geocode.py"
      via: "application.include_router(geocode_router, prefix='/api/v1/geocode', tags=['geocode'])"
    - from: "frontend/src/lib/navigationApi.ts"
      to: "backend /api/v1/geocode, /routes/plan, /stations"
      via: "Typed fetch wrappers throwing ApiError on failure without fabricating routes/availability"
---

# Plan 4.04: Milestone 4C (Part 1) — Cached India Geocoding API (`/api/v1/geocode`) & Frontend Navigation Setup

## Objective
Implement the backend-cached, rate-limited India geocoding endpoint (`/api/v1/geocode`) compliant with Nominatim's 1 req/sec & `User-Agent` policy and verify it offline via `httpx.MockTransport` in `pytest`; simultaneously install `maplibre-gl`, `three`, and `@types/three` in `frontend/` and create the typed navigation TypeScript contracts and API client.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/core/config.py
- backend/app/main.py
- backend/app/schemas/routing.py
- backend/app/schemas/station.py
- frontend/package.json
- frontend/src/lib/vehiclesApi.ts
- frontend/src/lib/predictApi.ts

## Tasks

<task type="auto">
  <name>Implement cached, 1-req/sec rate-limited Nominatim India geocoding service and mount /api/v1/geocode</name>
  <files>
    backend/app/schemas/geocode.py
    backend/app/services/geocoding_service.py
    backend/app/services/__init__.py
    backend/app/api/v1/geocode.py
    backend/app/main.py
  </files>
  <action>
    Implement the backend Nominatim India geocoding proxy with TTL caching, strict >= 1.05s upstream request spacing, valid `User-Agent`, and OSM attribution.

    Steps:
    1. Create `backend/app/schemas/geocode.py`:
       - `GeocodeResult(BaseModel)`: `place_id: str`, `display_name: str`, `lat: float`, `lon: float`, `location_type: str | None = None`, `city: str | None = None`, `state: str | None = None`, `country: str | None = None`.
       - `GeocodeResponse(BaseModel)`: `query: str`, `countrycodes: str`, `results: list[GeocodeResult]`, `cached: bool`, `attribution: str = "© OpenStreetMap contributors (Nominatim)"`.
    2. Create `backend/app/services/geocoding_service.py`:
       - `GeocodingUpstreamError` exception.
       - Thread-safe `GeocodeCache` (`OrderedDict` + `threading.Lock` + `time.monotonic()`) keyed by `(query.lower().strip(), limit, countrycodes.lower())`. Expose `clear_geocode_cache()`.
       - Thread-safe `NominatimRateLimiter` holding `_rate_lock`, `_last_request_ts`, injectable `clock_fn=time.monotonic` and `sleep_fn=time.sleep`, enforcing `min_interval >= settings.GEOCODE_MIN_INTERVAL_SECONDS` before every non-cached upstream HTTP request!
       - `geocode_india_location(query: str, *, limit: int = 5, countrycodes: str = "in", cache: GeocodeCache | None = None, rate_limiter: NominatimRateLimiter | None = None, transport: httpx.BaseTransport | None = None, settings: Settings | None = None) -> GeocodeResponse`:
         - Check cache first (`cached=True`, NO rate-limiter sleep or HTTP call on cache hit).
         - On cache miss, acquire rate-limiter slot, call `GET {NOMINATIM_BASE_URL}/search` with `params={"q": clean_query, "format": "jsonv2", "addressdetails": 1, "limit": limit, "countrycodes": countrycodes}` and `headers={"User-Agent": settings.HTTP_USER_AGENT, "Accept": "application/json"}`.
         - Parse results (`place_id`, `display_name`, `float(lat)`, `float(lon)`, `address.city`/`town`/`village`, `address.state`, `address.country`), cache response, return `cached=False`.
    3. Export `clear_geocode_cache` and `geocode_india_location` in `backend/app/services/__init__.py`.
    4. Create `backend/app/api/v1/geocode.py` exposing `GET ""` (`q: str = Query(..., min_length=2, max_length=200)`, `limit: int = Query(default=5, ge=1, le=10)`, `countrycodes: str = Query(default="in", min_length=2, max_length=16)`), rejecting blank whitespace-only `q` with `422` and returning `502` on upstream Nominatim failures.
    5. Mount `geocode_router` in `backend/app/main.py` at `prefix="/api/v1/geocode", tags=["geocode"]`.

    AVOID: Querying Nominatim directly from the browser (violates caching & User-Agent control); AVOID sleeping on cache hits.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); assert '/api/v1/geocode' in paths, paths; assert 'VoltPath AI' not in json.dumps(schema); print('GEOCODE_OPENAPI_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/api/v1/geocode` is mounted in `main.py` and documented in `app.openapi()['paths']` with strict `VoltPath` branding.
  </done>
</task>

<task type="auto">
  <name>Write offline pytest tests for /api/v1/geocode (httpx.MockTransport, cache, rate limiter) and run pytest</name>
  <files>
    backend/tests/test_geocode_api.py
  </files>
  <action>
    Write deterministic offline tests in `backend/tests/test_geocode_api.py` verifying Nominatim HTTP mocking, caching, 1 req/sec rate limiting, `User-Agent`, attribution, and error paths.

    Steps:
    1. Create `backend/tests/test_geocode_api.py` with `clear_geocode_cache()` autouse fixture.
    2. Verify `GET /api/v1/geocode?q=Bengaluru`:
       - `httpx.MockTransport` inspects `User-Agent` header (`"VoltPath"` present), `countrycodes == "in"`, `format == "jsonv2"`.
       - First call returns `cached=False`, `attribution="© OpenStreetMap contributors (Nominatim)"`, parsed Bengaluru lat/lon/city/state/country.
       - Second call with same query (even case-insensitive `" bengaluru "`) returns `cached=True` with upstream `call_count == 1`.
    3. Test `NominatimRateLimiter` using injected synthetic `clock_fn` and `sleep_fn` spy:
       - Two rapid uncached queries separated by `0.2s` trigger `sleep_fn` for `>= 0.85s` (maintaining `>= 1.05s` interval) without actually blocking test runtime!
    4. Test validation & upstream failures:
       - Blank whitespace `"   "` or 1-char query -> `422`.
       - Upstream HTTP 429 / 503 -> `502` clean error detail.
    5. Run `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.

    AVOID: Hitting `nominatim.openstreetmap.org` over the network during `pytest` or using real `time.sleep(1)` when testing rate limiter math.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `tests/test_geocode_api.py` and the entire backend `pytest` suite pass offline inside `backend/.venv`.
  </done>
</task>

<task type="auto">
  <name>Install maplibre-gl, three, and @types/three and create frontend navigation types and API client</name>
  <files>
    frontend/package.json
    frontend/package-lock.json
    frontend/src/types/navigation.ts
    frontend/src/lib/navigationApi.ts
  </files>
  <action>
    Install frontend 2D/3D mapping & WebGL packages and create typed contracts and fetch wrappers matching backend Phase 4 endpoints.

    Steps:
    1. Inside `frontend/`, install `maplibre-gl`, `three`, and `@types/three` (`npm install maplibre-gl three ; npm install -D @types/three`). Confirm `frontend/package.json` cleanly records them and React 19 / Next 15 peer dependencies resolve cleanly.
    2. Create `frontend/src/types/navigation.ts`:
       - `RouteStrategy = "shortest" | "fastest" | "energy_efficient" | "balanced"`, `RoutingProviderName = "osrm" | "openrouteservice"`, `MapViewMode = "2d" | "3d"`, `NavigationMode = "preview" | "live_gps"`.
       - Interfaces mirroring backend schemas: `Coordinate`, `GeoJsonLineString`, `ElevationPoint`, `ChargingConnector`, `ChargingStation`, `StationListResponse`, `ChargingStopRecommendation`, `AlongRouteStationsResponse`, `RouteOption`, `RoutePlanRequest`, `RoutePlanResponse`, `GeocodeResult`, `GeocodeResponse`.
       - `LiveTelemetryState` (`distanceCoveredKm`, `remainingDistanceKm`, `energyUsedKwh`, `projectedSocPercent`, `bearingDeg`, `speedKmh`, `progressRatio`, `lat`, `lon`).
    3. Create `frontend/src/lib/navigationApi.ts`:
       - Reuse `getApiBaseUrl` and `ApiError` from `@/lib/vehiclesApi` (avoiding duplicate URL/error parsers).
       - Implement `geocodeIndiaLocation(q: string, options?: { limit?: number; signal?: AbortSignal }): Promise<GeocodeResponse>` (`GET /api/v1/geocode`).
       - Implement `planEvRoutes(payload: RoutePlanRequest, signal?: AbortSignal): Promise<RoutePlanResponse>` (`POST /api/v1/routes/plan`).
       - Implement `fetchChargingStations(params?: StationQueryParams, signal?: AbortSignal): Promise<StationListResponse>` (`GET /api/v1/stations`).
       - Implement `fetchStationsAlongRoute(payload: AlongRouteStationsRequest, signal?: AbortSignal): Promise<AlongRouteStationsResponse>` (`POST /api/v1/stations/along-route`).
       - Never return fabricated fallback stations or routes on API errors; throw `ApiError`.
    4. Run `npm run build` BEFORE `npm run typecheck` inside `frontend/`.

    AVOID: Duplicating `getApiBaseUrl` / `ApiError` from `vehiclesApi.ts`; AVOID running `typecheck` before `build` (so `.next/types` is up to date).
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `maplibre-gl`, `three`, and `@types/three` are installed in `frontend/package.json`, and `npm run build` followed by `npm run typecheck` exit `0`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `GET /api/v1/geocode` caches India Nominatim results, enforces >= 1 req/sec rate limit & `User-Agent`, and returns OSM attribution
- [ ] `maplibre-gl`, `three`, and `@types/three` are installed in `frontend/package.json`
- [ ] `navigation.ts` and `navigationApi.ts` match backend Phase 4 schemas and pass `npm run build` + `npm run typecheck`

## Success Criteria
- [ ] `pytest tests -v` passes with mocked Nominatim transport
- [ ] `app.openapi()['paths']` includes `/api/v1/geocode`
- [ ] `npm run build` and `npm run typecheck` exit `0`
