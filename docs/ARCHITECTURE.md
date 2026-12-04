# VoltPath Technical Architecture

**VoltPath** is a modular, full-stack EV mobility intelligence and India-focused 2D/3D navigation platform designed around verifiable data provenance, honest separation of physics modeling from empirical machine learning, decoupled routing, and policy-compliant open geospatial services.

---

## 1. High-Level System Architecture

```text
+-----------------------------------------------------------------------------+
|                        FRONTEND (Next.js 15 + React 19 + TS)                |
|  App Router Pages: / , /vehicles , /estimate , /navigate , /dashboard ,     |
|                    /sdg-hub , /admin , /auth (/login, /register)            |
|  AuthContext + Typed API Clients (frontend/src/lib/*Api.ts)                 |
|  +-----------------------------------------------------------------------+  |
|  | Geospatial & 3D Visualization Layer                                   |  |
|  | - MapLibre GL JS v6 (2D/3D toggle, OSM attribution, landmark extrude) |  |
|  | - Three.js CustomLayerInterface (CC0 procedural/GLB 8-category EVs)   |  |
|  | - Route Preview Playback + Client-side Geolocation watchPosition GPS  |  |
|  +-----------------------------------------------------------------------+  |
+--------------------------------------+--------------------------------------+
                                       | REST / JSON (OpenAPI + Bearer JWT)
                                       v
+-----------------------------------------------------------------------------+
|                        BACKEND (FastAPI + Pydantic v2)                      |
|  API v1 Routers: /health, /auth, /vehicles, /predict, /routes, /stations,   |
|                  /geocode, /dashboard, /sdg, /reports, /admin               |
|  +--------------------+  +----------------------+  +---------------------+  |
|  | Routing & Geo      |  | Energy & Range       |  | Ecosystem & Admin   |  |
|  | - RoutingService   |  | - energy_physics.py  |  | - dashboard_service |  |
|  | - OSRMProvider     |  | - battery_estimator  |  | - sdg_service       |  |
|  | - ORSProvider      |  | - ml_predictor       |  | - admin_service     |  |
|  | - GeocodeCache/RL  |  | - ml/train_ved_*.py  |  | - station_finder    |  |
|  +---------+----------+  +----------+-----------+  +----------+----------+  |
+------------|------------------------|-------------------------|-------------+
             |                        |                         |
             v                        v                         v
   External Geospatial APIs     ML Artifacts & VED       SQLAlchemy 2.0 + Alembic
   (Rate-limited + cached:      (.joblib + metadata      (SQLite dev / PostgreSQL
    OSRM, ORS, Nominatim,        JSON; gsoh/VED only)     & Supabase prod, 12 tables)
    OpenChargeMap CC BY 4.0)
```

---

## 2. Module Boundaries (10 Modules)

| Module | Backend Components | Frontend Components |
| :--- | :--- | :--- |
| **1. Global EV Database & Provenance** | `models/vehicle.py`, `api/v1/vehicles.py`, `seeds/ev_seed_loader.py` | `app/vehicles/*`, `VehicleExplorerView.tsx`, `VehicleDetailView.tsx`, `VehicleComparisonMatrix.tsx`, `ProvenanceBadge.tsx`, `lib/vehiclesApi.ts` |
| **2. Energy Consumption Predictor** | `services/energy_physics.py`, `services/ml_predictor.py`, `ml/train_ved_energy_model.py`, `api/v1/predict.py` | `app/estimate/page.tsx`, `EnergyEstimatorView.tsx`, `lib/predictApi.ts` |
| **3. Battery & Range Estimator** | `services/battery_estimator.py`, `POST /api/v1/predict/range` | `EnergyEstimatorView.tsx`, `NavigateView.tsx` |
| **4. Decoupled Smart Route Planner** | `services/routing_providers.py`, `services/routing_service.py`, `api/v1/routes.py` | `NavigateView.tsx`, `lib/navigationApi.ts` |
| **5. EV Charging Station Finder** | `models/station.py`, `services/station_finder.py`, `api/v1/stations.py`, `seeds/station_seed_loader.py`, `seeds/ocm_sync.py` | `NavigateView.tsx`, `IndiaMapCanvas.tsx` |
| **6. Interactive India Map (2D & 3D)** | `services/geocoding_service.py`, `api/v1/geocode.py` | `IndiaMapCanvas.tsx`, `lib/mapStyle.ts` |
| **7. 3D Vehicle Navigation** | Vehicle `model_3d_category` / `model_3d_asset_url` / `is_generic_3d_fallback` metadata | `lib/threeVehicleLayer.ts`, `lib/vehicle3dFactory.ts`, `NavigateView.tsx` |
| **8. User Dashboard** | `models/dashboard.py`, `services/dashboard_service.py`, `api/v1/dashboard.py` | `app/dashboard/page.tsx`, `UserDashboardView.tsx`, `EnergyAnalyticsPanel.tsx`, `lib/dashboardApi.ts` |
| **9. SDG 17 Collaboration Hub** | `models/sdg.py`, `services/sdg_service.py`, `api/v1/sdg.py`, `seeds/sdg_seed_loader.py` | `app/sdg-hub/page.tsx`, `SdgHubView.tsx`, `lib/sdgApi.ts` |
| **10. Admin Dashboard & Reports** | `models/report.py`, `services/admin_service.py`, `api/v1/admin.py`, `api/v1/reports.py`, `seeds/create_admin.py` | `app/admin/page.tsx`, `AdminConsoleView.tsx`, `ReportIssueModal.tsx`, `lib/adminApi.ts` |

---

## 3. Database Schema & Migration History

VoltPath manages **12 tables** via SQLAlchemy 2.0 ORM and Alembic migrations (`backend/alembic/versions/`):

| Revision | Down Revision | Tables Created | Purpose |
| :--- | :--- | :--- | :--- |
| `0001_initial_core_schema` | `None` | `users`, `vehicles`, `vehicle_spec_provenance`, `charging_stations` | Core auth identities, 8-category EV catalog, per-specification provenance citations, and India charging station metadata |
| `0002_add_ml_models_table` | `0001` | `ml_models` | Empirical ML model registry (version, algorithm, dataset license, covered categories, real held-out MAE/RMSE/R², limitations, active flag) |
| `0003_add_charging_connectors_table` | `0002` | `charging_connectors` | Per-station connector bays (`connector_type`, `power_kw`, `count`, `provenance_status`) cascading from `charging_stations.id` |
| `0004_add_phase5_ecosystem_tables` | `0003` (head) | `user_vehicles`, `saved_routes`, `journeys`, `sdg_partners`, `sdg_collaborations`, `reports` | User garage EVs, saved GeoJSON routes, logged journeys (predicted vs. actual kWh), SDG 17 directory/collaborations, and community correction reports |

### SQLite / PostgreSQL Portability

- **URL Normalization (`backend/app/core/config.py`)**: `Settings.normalized_database_url` normalizes `postgres://` and `postgresql://` connection strings to `postgresql+psycopg://` (using `psycopg` v3) while preserving `sqlite:///...` unchanged.
- **Engine & Session Behavior (`backend/app/db/session.py`)**: `create_engine_for_url` applies `connect_args={"check_same_thread": False}` and enforces `PRAGMA foreign_keys=ON` on SQLite connections, and enables `pool_pre_ping=True` for PostgreSQL / Supabase.
- **Portable Migrations**: Alembic migrations use `native_enum=False` `sa.Enum` constraints and `batch_alter_table` operations so `upgrade`/`downgrade` cycles execute cleanly on both SQLite and PostgreSQL.

---

## 4. Authentication, Ownership & RBAC Matrix

Authentication uses HS256 Bearer JWTs (`PyJWT`) and Argon2 password hashing (`pwdlib[argon2]`), enforced via `get_current_user` and `require_roles(...)` in `backend/app/api/deps.py`:

| Endpoint Group | Allowed Roles | Ownership & Security Rules |
| :--- | :--- | :--- |
| `GET /health`, `GET /api/v1/health` | Public | Returns service readiness, version, and environment |
| `POST /auth/register` | Public | Creates `user` or `partner` accounts; **blocks `role="admin"` with HTTP `403`** |
| `POST /auth/login`, `GET /auth/me` | Public (`login`) / Authenticated (`me`) | Verifies active account status (`403` if deactivated) and returns JWT + profile without `password_hash` |
| `GET /api/v1/vehicles*`, `POST /api/v1/predict/*`, `GET /api/v1/predict/models`, `POST /api/v1/routes/plan`, `GET/POST /api/v1/stations*`, `GET /api/v1/geocode` | Public | Read/compute endpoints; never expose user PII |
| `/api/v1/dashboard/*` (`summary`, `vehicles`, `routes`, `journeys`) | `user`, `partner`, `admin` | Strict `row.user_id == current_user.id` ownership scoping in `dashboard_service.py` (`403` on cross-user access) |
| `POST /api/v1/reports`, `GET /api/v1/reports/mine` | `user`, `partner`, `admin` | Reports capture `reporter_user_id`; `/mine` returns only the caller's submissions |
| `GET /api/v1/sdg/partners*`, `GET /api/v1/sdg/collaborations` | Public | Browse directory and collaboration initiatives (seed samples tagged `is_seed_sample=true`) |
| `POST /api/v1/sdg/partners` | `partner`, `admin` | Sets `owner_user_id = current_user.id`; forces `verification_status="pending"` for non-admins |
| `PATCH` / `DELETE /api/v1/sdg/partners/{id}` | Owner (`owner_user_id`) or `admin` | Non-admins cannot mutate `verification_status` or other owners' profiles (`403`) |
| `POST /api/v1/sdg/collaborations` | `user`, `partner`, `admin` | When linking `partner_id`, non-admins can only link partners they own |
| `PATCH` / `DELETE /api/v1/sdg/collaborations/{id}` | Creator (`created_by_user_id`) or `admin` | Enforces creator ownership (`403` otherwise) |
| `/api/v1/admin/*` | **`admin` only** | Router-level `Depends(require_roles("admin"))`; self-demotion/self-deactivation blocked (`admin_update_user`); admin accounts created via `app.seeds.create_admin` CLI |

---

## 5. Physics Calculator vs. Empirical ML Pipeline

VoltPath maintains a hard architectural boundary between deterministic physics modeling and real-data ML:

1. **Physics-Based Energy Calculator (`backend/app/services/energy_physics.py`)**:
   - `calculate_physics_energy` models longitudinal vehicle forces across all 8 EV categories (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`):
     - Aerodynamic drag ($\frac{1}{2} \rho C_d A v^2$)
     - Rolling resistance ($C_{rr} m g \cos\theta$, adjusted for `road_condition`: `dry`, `wet`, `rough`, `highway`, `urban`, `hill`)
     - Gravitational grade climb ($m g \sin\theta$) minus regenerative braking recovery on descents
     - Drivetrain losses, cabin HVAC / auxiliary loads, and ambient temperature adjustments
   - Missing vehicle specs (`curb_weight_kg`, `drag_coefficient`, `frontal_area_m2`) never mutate catalog records; instead, `CATEGORY_PHYSICS_BASELINES` supplies transparent defaults documented in the response's `assumptions` array (`SpecAssumption`).
   - Outputs `method = "physics"` and badge label `estimated — physics_model`.

2. **Battery & Range Estimator (`backend/app/services/battery_estimator.py`)**:
   - `estimate_battery_and_range` supports `single_leg` and `round_trip` calculations.
   - Resolves usable battery capacity in priority order: `usable_battery_override_kwh` -> `vehicle.usable_battery_kwh` -> conservative `0.92 * vehicle.battery_capacity_kwh` (with explicit warning) -> explicit failure/warning if both are unknown.

3. **Empirical ML Energy Predictor (`backend/app/services/ml_predictor.py` & `backend/ml/train_ved_energy_model.py`)**:
   - **Real-Data-Only Ingestion**: `train_ved_energy_model.py` ingests authentic `gsoh/VED` static (`VED_Static_Data_PHEV&EV.xlsx`) and dynamic (`VED_*.csv`) files, defaulting strictly to pure EVs (`EngineType == "EV"` — 3 2013 Nissan Leaf vehicles out of 27 PHEV/EVs), and evaluates via `GroupShuffleSplit` grouped by `VehId` so trips from the same vehicle do not leak across train/test splits.
   - **Dataset Licensing Separation**: `gsoh/VED` (GitHub Apache 2.0 repo & data) is kept strictly distinct from `zhangsl2013/eVED` (Apache 2.0 repo code, but external Bitbucket dataset files enriched via OpenStreetMap ODbL & Google Maps API ToS — never assume Apache 2.0 applies to eVED files).
   - **Production Fixture Isolation**: `register_ml_model_in_db(allow_fixture_for_test=False)`, `admin_set_ml_model_active`, and `admin_evaluate_real_ved_model` reject any `synthetic_test_fixture` origin, path, or version label.
   - **Coverage Gating & Disclosure**: `predict_energy_ml` checks the active `MLModel`'s `covered_categories` and `covered_profiles.allowed_makes_models`. For unsupported passenger EVs and all non-car categories (`two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`), the API emits an explicit `limitations_notice` and delegates calculation to `calculate_physics_energy`.

---

## 6. Decoupled Routing, Static-vs-Live Chargers & 3D Navigation

### Decoupled Routing & Geocoding
- **`RoutingProvider` (`backend/app/services/routing_providers.py`)**: Abstract interface decoupled from frontend MapLibre rendering.
  - `OSRMProvider`: Fast road geometry (`supports_elevation=False`); emits an explicit flat-elevation disclosure.
  - `OpenRouteServiceProvider`: Requires `ORS_API_KEY`; extracts 3D elevation gain/loss and downsampled elevation profiles (`supports_elevation=True`).
- **`RoutingService` (`backend/app/services/routing_service.py`)**: Caches candidate geometries in thread-safe `RouteCache` (TTL + LRU), evaluates up to 4 strategies (`shortest`, `fastest`, `energy_efficient`, `balanced`) using VoltPath's Physics + Battery estimator, and attaches compatible along-route charging stops.
- **`GeocodingService` (`backend/app/services/geocoding_service.py`)**: Queries Nominatim with `countrycodes=in` bias, a thread-safe 24-hour `GeocodeCache`, and a lock-enforced `>= 1.05 s` inter-request delay (`<= 1 req/sec` Nominatim policy).

### Static vs. Live Charging Station Separation
- **`ChargingStation` & `ChargingConnector` (`backend/app/models/station.py`)**: Static location/operator/connector metadata (`static_provenance_status`, `source_url`, `source_type`, `last_verified_at`) is stored separately from live availability (`availability_status`, `is_live_verified`, `last_live_check_at`).
- Seeders (`station_seed_loader.py`), OpenChargeMap sync (`ocm_sync.py`), and Admin mutations (`admin_service.py`) reject any non-`unknown`/`unavailable` occupancy status whenever `is_live_verified=False`.
- `station_finder.py` provides Haversine proximity search, corridor filtering along route polylines, connector alias normalization (e.g., `CCS2`, `Type 2`, `LECCS`, `15A-AC-Socket`, `Bharat DC-001`), and safety-buffer stop recommendations.

### 2D/3D India Map & Three.js Vehicle Fallback
- **MapLibre GL JS (`frontend/src/components/navigate/IndiaMapCanvas.tsx`, `frontend/src/lib/mapStyle.ts`)**: Renders OSM raster tiles in dev or a custom style via `NEXT_PUBLIC_MAPLIBRE_STYLE_URL`, preserves `© OpenStreetMap contributors` attribution, toggles 2D vs. 3D pitched view with extruded landmark footprints, and supports Route Preview playback plus browser `navigator.geolocation.watchPosition` Live GPS updates interpolated locally without polling routing APIs per GPS tick.
- **Three.js 3D Vehicle Layer (`frontend/src/lib/threeVehicleLayer.ts`, `frontend/src/lib/vehicle3dFactory.ts`)**: Projects a 3D vehicle mesh onto MapLibre's WebGL context using `MercatorCoordinate` and route bearing. When `is_generic_3d_fallback` is true or `model_3d_asset_url` is absent, `buildProceduralVehicleGroup` constructs a CC0 procedural low-poly model for the EV's `model_3d_category` (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`) and `get3DModelNotice()` renders the disclosure: *"3D Preview: Generic [Category] Model — exact vehicle 3D model unavailable"*.

---

## 7. Production Deployment Checklist

- **Database**: Provision managed PostgreSQL / Supabase, set `DATABASE_URL=postgresql+psycopg://...`, and run `alembic upgrade head` plus the idempotent seeders (`ev_seed_loader`, `station_seed_loader`, `sdg_seed_loader`).
- **Secrets & Auth**: Set `ENVIRONMENT=production`, generate a strong random `SECRET_KEY`, restrict `CORS_ORIGINS` to production frontend domains, and bootstrap the initial admin via `python -m app.seeds.create_admin`.
- **Geospatial Infrastructure**: Replace public demo endpoints (`tile.openstreetmap.org`, `router.project-osrm.org`, public Nominatim) with:
  - Self-hosted vector tiles (Protomaps / TileServer GL) or commercial tile style in `NEXT_PUBLIC_MAPLIBRE_STYLE_URL`
  - Self-hosted OSRM (Docker + India OSM extract) in `OSRM_BASE_URL` and/or OpenRouteService Docker in `ORS_BASE_URL`
  - Self-hosted Nominatim/Photon in `NOMINATIM_BASE_URL`
  - Descriptive production contact URI in `HTTP_USER_AGENT`
- **External Attribution**: Retain visible attribution in UI and exports for `© OpenStreetMap contributors`, OSRM / OpenRouteService, Open Charge Map (`CC BY 4.0`), and `gsoh/VED` (Apache 2.0 + IEEE T-ITS citation) where applicable.
