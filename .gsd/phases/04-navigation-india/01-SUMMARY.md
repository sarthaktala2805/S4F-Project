---
phase: 4
plan: 01
completed_at: 2026-12-03T17:46:43Z
---

# Summary: Milestone 4A — Decoupled Routing Service, Caching & `/api/v1/routes/plan`

## Results
- 3/3 tasks completed
- All verification checks passed (`ROUTING_PROVIDERS_OK`, `ROUTES_OPENAPI_OK`, and `60 passed` in `pytest tests -v`)
- No git staging/commits executed (per caller instruction)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Add routing/API policy settings, Pydantic v2 routing schemas, and decoupled OSRM/OpenRouteService RoutingProviders | uncommitted (no git commands per caller instruction) | ✅ |
| 2 | Implement RouteCache, multi-strategy RoutingService, and POST /api/v1/routes/plan endpoint in main.py | uncommitted (no git commands per caller instruction) | ✅ |
| 3 | Write offline pytest suite mocking OSRM/ORS via httpx.MockTransport and run full pytest | uncommitted (no git commands per caller instruction) | ✅ |

## Deviations Applied
- [Rule 1 - Minor Warning Cleanup] Switched `NoRouteFoundError` HTTP translation in `backend/app/api/v1/routes.py` from deprecated `status.HTTP_422_UNPROCESSABLE_ENTITY` to `status.HTTP_422_UNPROCESSABLE_CONTENT` after observing a `StarletteDeprecationWarning` during the initial pytest run; re-ran all 3 verification checks afterward.
- Note: Git commits were intentionally skipped in accordance with the invocation instruction (`Do NOT run git add, git commit, or git push`).

## Files Changed
- `backend/app/core/config.py` — Added `OSRM_BASE_URL`, `ORS_BASE_URL`, optional `ORS_API_KEY: str | None = None`, `NOMINATIM_BASE_URL`, `OCM_BASE_URL`, optional `OCM_API_KEY: str | None = None`, `HTTP_USER_AGENT`, `HTTP_TIMEOUT_SECONDS`, `ROUTE_CACHE_TTL_SECONDS`, `ROUTE_CACHE_MAX_ENTRIES`, `GEOCODE_CACHE_TTL_SECONDS`, and `GEOCODE_MIN_INTERVAL_SECONDS`.
- `backend/app/schemas/geojson.py` — Created shared `Coordinate` and `GeoJsonLineString` Pydantic v2 schemas validating finite WGS84 bounds and `[lon, lat]` vertex order.
- `backend/app/schemas/routing.py` — Created `ElevationPoint`, `RoutePlanRequest` (with ordered strategy deduplication), `RouteOption`, and `RoutePlanResponse`, re-exporting `Coordinate` and `GeoJsonLineString`.
- `backend/app/services/routing_providers.py` — Implemented `RoutingError` hierarchy, `RawRouteCandidate`, `haversine_km`, `RoutingProvider` ABC, `OSRMProvider` (with explicit flat-grade elevation disclosure and `© OpenStreetMap contributors; routed via OSRM` attribution), and `OpenRouteServiceProvider` (requiring non-empty `ORS_API_KEY`, parsing 3D `[lon, lat, elev]` into 2D LineString + cumulative gain/loss + <=200-point downsampled elevation profile).
- `backend/app/services/routing_service.py` — Implemented thread-safe TTL/LRU `RouteCache`, `clear_route_cache()`, `build_routing_provider()`, candidate deduplication, and `plan_ev_routes()` evaluating `shortest`, `fastest`, `energy_efficient`, and `balanced` strategies via `calculate_physics_energy` and `estimate_battery_and_range`.
- `backend/app/services/__init__.py` — Exported `RouteCache`, `clear_route_cache`, and `plan_ev_routes`.
- `backend/app/api/v1/routes.py` — Created `POST /plan` route handler returning `RoutePlanResponse` and mapping `Vehicle` missing -> 404, `RoutingProviderConfigError` -> 503, `NoRouteFoundError` -> 422, and `RoutingUpstreamError` -> 502.
- `backend/app/main.py` — Mounted `routes_router` at `/api/v1/routes` (`tags=["routes"]`).
- `backend/tests/test_routing_service.py` — Added 6 deterministic offline unit/integration tests using `httpx.MockTransport` covering OSRM 3-strategy differentiation, ORS 3D elevation selection & missing-key 503, >200-point elevation downsampling, cache reuse across vehicle/SoC changes, TTL/LRU eviction, and error/boundary/OpenAPI checks.

## Verification
- `Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.core.config import Settings; from app.schemas.routing import RoutePlanRequest, RoutePlanResponse; from app.services.routing_providers import OSRMProvider, OpenRouteServiceProvider; s = Settings(); assert 'VoltPath' in s.HTTP_USER_AGENT; print('ROUTING_PROVIDERS_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }`: ✅ Passed (`ROUTING_PROVIDERS_OK`)
- `Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); assert '/api/v1/routes/plan' in paths, paths; assert 'VoltPath AI' not in json.dumps(schema); print('ROUTES_OPENAPI_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }`: ✅ Passed (`ROUTES_OPENAPI_OK`)
- `Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }`: ✅ Passed (`60 passed, 2 warnings in 13.13s`, including all 6 tests in `tests/test_routing_service.py` using `httpx.MockTransport`)
