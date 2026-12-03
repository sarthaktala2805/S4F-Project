# SPEC.md â€” VoltPath Project Specification

> **Project Name**: VoltPath (strictly **VoltPath**, not "VoltPath AI")
> **Status**: `FINALIZED`
> **Milestone**: v1.0
> **Target Region**: Global EV Database + India-Focused Interactive Navigation

---

## 1. Vision

**VoltPath** is a full-stack, modular, AI-powered Electric Vehicle (EV) mobility and smart navigation web platform built with free and open-source technologies. It empowers EV drivers, fleet operators, researchers, and policymakers to explore global electric vehicles with verified provenance, calculate trip energy consumption using a transparent physics-based model (augmented by real-world ML where empirical data exists), estimate battery usage and remaining range, discover charging stations across India, and navigate routes in interactive 2D and 3D modes featuring a 3D vehicle model moving along the path.

---

## 2. Goals & Non-Goals

### Goals
1. **Reliable Foundation First**: Build a clean, modular, beginner-friendly full-stack architecture (Next.js + FastAPI + SQLAlchemy) with automated tests before layering on advanced ML and 3D navigation.
2. **Global EV Intelligence with Strict Provenance**: Catalog EVs worldwide across all 8 categories, storing source URL, source type, market/country, model year, last verification date, and provenance status per specification without ever inventing missing values.
3. **Honest Physics + ML Energy Estimation**: Strictly separate deterministic physics-based energy calculations from empirical machine learning predictions. Train/validate ML models only on real-world open datasets and explicitly disclose category coverage gaps.
4. **Policy-Compliant India Smart Navigation**: Implement decoupled routing, India-wide static charging station discovery (never faking live availability), and interactive 2D/3D MapLibre + Three.js navigation (preview & live GPS) respecting all upstream API rate limits, keys, and attribution rules.
5. **Ecosystem & Governance**: Deliver a User Dashboard, SDG 17 Collaboration Hub, and Admin Dashboard.

### Non-Goals (Out of Scope for v1.0)
- Native iOS/Android mobile apps (responsive web + browser Geolocation API only).
- Real-time paid OCPP charger reservation, payment gateway, or live OBD-II hardware integration.
- Simulated or mocked "live" charger occupancy (static info and verified live availability are strictly separated).
- Training or validating ML models on synthetic physics-generated data and presenting it as real-world accuracy.
- Generating, redesigning, renaming, or replacing the official VoltPath logo.

---

## 3. Target Users

| User Role | How They Use VoltPath |
| :--- | :--- |
| **EV Drivers & Buyers** | Compare global EVs, estimate trip energy/battery usage, plan charging stops, and navigate in 2D/3D across India. |
| **Commercial / Fleet Operators** | Evaluate electric vans, trucks, buses, and 3-wheelers under varying payloads, speeds, and road conditions. |
| **SDG 17 Partners & Researchers** | Connect via the Collaboration Hub, share mobility/charging insights, and inspect open energy datasets. |
| **Platform Admins** | Curate EV specs and charging stations, review user reports, manage datasets, and monitor ML model evaluations. |

---

## 4. Branding & Visual Assets

- **Brand Name**: **VoltPath** (strictly `VoltPath`, never `VoltPath AI`).
- **Existing Official Logo**:
  - **Workspace Path (Original)**: `D:\S4F-Project\VoltPath_Neon_Emblem.png`
  - **Exact Filename & Extension**: `VoltPath_Neon_Emblem.png` (PNG, 1,080,234 bytes).
  - **Preservation & Usage Rule**: Preserve the original file untouched at the project root (`D:\S4F-Project\VoltPath_Neon_Emblem.png`). During Milestone 1A, **copy** it to `frontend/public/VoltPath_Neon_Emblem.png` without renaming, modifying, redesigning, replacing, or deleting the original. Use `frontend/public/VoltPath_Neon_Emblem.png` throughout the website (navbar, hero, auth screens, dashboards, metadata/icon).
- **UI/UX**: Responsive web application (desktop, tablet, mobile) built with Tailwind CSS.

---

## 5. Project Requirements (All 10 Modules)

### Module 1: Global EV Database
- **REQ-01**: Catalog EVs across all 8 categories: `car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`.
- **REQ-02**: Store specifications including make, model, variant, `model_year`, `market_country`, battery capacity (kWh), usable capacity (kWh), claimed range (km), test cycle (WLTP/ARAI/EPA/CLTC), motor power (kW), curb weight (kg), drag coefficient ($C_d$), frontal area ($m^2$), supported charging connectors, max AC/DC charge rate (kW), and 3D model mapping.
- **REQ-03**: **Per-Specification Data Verification**: Every key specification (or spec group) must store `source_url`, `source_type` (`oem_spec` | `gov_homologation` | `manufacturer_brochure` | `open_dataset` | `physics_derived`), `market_country`, `model_year`, `last_verified_at`, and `provenance_status` (`verified` | `estimated` | `unknown` | `unavailable`). **Never invent missing values** â€” missing attributes remain `null` and display as `unknown` or `unavailable`.
- **REQ-04**: Support keyword search, multi-facet filtering (category, market/country, connector type, min range), and side-by-side comparison.

### Module 2: AI & Physics Energy Consumption Predictor
- **REQ-05 (Strict Separation)**: Provide two distinct, clearly labeled calculation modes:
  1. **Physics-Based Energy Calculator (`estimated â€” physics_model`)**: Deterministic longitudinal vehicle dynamics model computing aerodynamic drag ($\frac{1}{2}\rho C_d A v^2$), rolling resistance ($C_{rr} m g \cos\theta$), gravitational grade ($m g \sin\theta$), drivetrain/regen efficiency, and HVAC/auxiliary load.
  2. **Empirical ML Energy Predictor (`estimated â€” ml_model`)**: Trained **exclusively** on real-world open EV telemetry datasets (see Section 8).
- **REQ-06 (ML Integrity)**: Never train or validate an ML model on synthetic physics-generated data and present those metrics as real-world accuracy. Store and display actual validation metrics (MAE, RMSE, $R^2$, sample count, dataset source) from held-out real-world splits.
- **REQ-07 (Category Coverage Disclosure)**: Real-world open EV telemetry is primarily available for passenger cars/PHEVs in North America/Europe (e.g., VED). Where sufficient real-world telemetry is unavailable for a vehicle category (e.g., Indian 2-wheelers, 3-wheelers, buses, trucks, pickups, commercial vans), the API and UI **must explicitly disclose this limitation** and use the Physics-Based Calculator instead.
- **REQ-08**: Accept trip inputs: selected EV, distance (km), speed profile (km/h), ambient temperature (Â°C), road condition (`dry`, `wet`, `rough`, `highway`, `urban`, `hill`), elevation gain/loss (m), payload/load (kg), and AC/HVAC usage. Output predicted `kWh`, `Wh/km`, calculation method (`physics` vs `ml_empirical`), limitations notice, and factor breakdown.

### Module 3: Battery and Range Estimator
- **REQ-09**: Compute battery percentage consumed (`%`), remaining SoC (`%`), remaining driving range (`km`), and low-battery warnings from starting SoC (`%`), usable battery capacity (`kWh`), and Module 2's output. If usable capacity is `unknown`, disclose the assumption or block inaccurate calculation.
- **REQ-10**: Support single-leg and round-trip calculations.

### Module 4: Smart Route Planner (Decoupled from Map Rendering)
- **REQ-11**: Implement a dedicated backend `RoutingService` with pluggable providers (`OSRMProvider`, `OpenRouteServiceProvider`), completely decoupled from MapLibre/Three.js.
- **REQ-12**: Support up to 4 route strategies: **Shortest**, **Fastest**, **Energy-Efficient** (lowest predicted kWh factoring elevation & speed), and **Balanced**.
- **REQ-13**: Return normalized GeoJSON geometry, distance, duration, elevation profile (when available), estimated energy (`kWh`), and remaining SoC.

### Module 5: EV Charging Station Finder
- **REQ-14 (Static vs. Live Separation)**: Clearly separate **Static Station Information** (name, operator, coordinates, address, city/state, connector types, rated kW, access type, `source_url`, `last_verified_at`) from **Verified Real-Time Availability** (`availability_status`: `available` | `occupied` | `offline` | `unknown` | `unavailable`, `is_live_verified: boolean`, `last_live_check_at`). **Never display simulated or mocked occupancy as live availability.**
- **REQ-15**: Seed India-wide static charging station data (major metros + national highway corridors) and support optional OpenChargeMap enrichment with CC BY 4.0 attribution.
- **REQ-16**: Filter stations by proximity, along-route corridor, and EV connector compatibility, recommending charging stops when projected SoC drops below a safety buffer.

### Module 6: Interactive India Map (2D & 3D)
- **REQ-17**: Render an interactive India map using **MapLibre GL JS** and **OpenStreetMap**-based tile/vector sources with proper attribution (`Â© OpenStreetMap contributors`).
- **REQ-18**: Support toggling between **2D** and **3D** (pitched terrain, 3D extruded buildings, highways, roads, POIs).
- **REQ-19**: Provide India location search (geocoding) with caching and rate-limit compliance.

### Module 7: 3D Vehicle Navigation (Preview & Live GPS)
- **REQ-20 (3D Vehicle Models & Licensing)**: Render a **Three.js** custom WebGL layer on MapLibre displaying a 3D vehicle model aligned to route bearing. Use **CC0 / Public Domain** (e.g., Kenney Car Kit, Quaternius via Poly Pizza) or properly attributed **CC-BY** `.glb`/`.gltf` assets. When an exact vehicle make/model 3D file is unavailable, use a **category-based generic 3D fallback** (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`) and **label it clearly in the UI** (e.g., *"3D Preview: Generic [Category] Model â€” exact vehicle 3D model unavailable"*).
- **REQ-21**: Support **Route Preview Mode** (play/pause/speed controls, animated 3D vehicle movement, live distance & SoC telemetry).
- **REQ-22**: Support **Live GPS Navigation Mode** via browser Geolocation API (`watchPosition`), updating the 3D vehicle locally on the client without hammering public routing APIs on every GPS tick.

### Module 8: User Dashboard
- **REQ-23**: User authentication (JWT/session auth or Supabase Auth) with roles (`user`, `partner`, `admin`).
- **REQ-24**: Manage saved/garage EVs, saved routes, logged journeys, and personal energy analytics.

### Module 9: SDG 17 Collaboration Hub
- **REQ-25**: Directory connecting EV manufacturers, charging providers, educational institutions, researchers, and renewable energy organizations.
- **REQ-26**: Submit and browse partnership profiles and open mobility/research collaboration requests.

### Module 10: Admin Dashboard
- **REQ-27**: Role-protected Admin Console to manage EVs, charging stations, users, and SDG 17 partners.
- **REQ-28**: Review community correction reports, inspect dataset provenance, and view/trigger ML model training runs with real validation metrics.

---

## 6. System Architecture

```
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚                        FRONTEND (Next.js + TS)                       â”‚
â”‚  App Router â”‚ Tailwind CSS â”‚ VoltPath_Neon_Emblem.png â”‚ Auth Context â”‚
â”‚  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”‚
â”‚  â”‚ Map & 3D Layer: MapLibre GL JS (2D/3D) + Three.js (3D Vehicle) â”‚  â”‚
â”‚  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                                    â”‚ REST / JSON (OpenAPI)
                                    â–¼
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚                         BACKEND (FastAPI)                            â”‚
â”‚  Routers: /auth /vehicles /predict /routes /stations /sdg /admin     â”‚
â”‚  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”‚
â”‚  â”‚  Routing Service â”‚  â”‚  Energy Service  â”‚  â”‚  Data & Provenance â”‚  â”‚
â”‚  â”‚  (OSRM / ORS     â”‚  â”‚  - Physics Calc  â”‚  â”‚  Service (Field    â”‚  â”‚
â”‚  â”‚   + Cache)       â”‚  â”‚  - Real-Data ML  â”‚  â”‚  Verification)     â”‚  â”‚
â”‚  â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
            â”‚                     â”‚                      â”‚
            â–¼                     â–¼                      â–¼
   External APIs           ML Artifacts &         Database (SQLite dev /
 (Rate-limited &          Real Datasets          PostgreSQL / Supabase)
  attributed)             (.joblib + JSON)
```

---

## 7. Database Design

Managed via **SQLAlchemy ORM + Alembic migrations** (SQLite for local development; PostgreSQL / Supabase for production).

1. **`users`**: `id`, `email`, `password_hash`, `full_name`, `role` (`user` | `partner` | `admin`), `is_active`, `created_at`.
2. **`vehicles`**: `id`, `make`, `model`, `variant`, `model_year`, `market_country`, `category`, `battery_capacity_kwh`, `usable_battery_kwh`, `claimed_range_km`, `range_test_cycle`, `motor_power_kw`, `curb_weight_kg`, `drag_coefficient`, `frontal_area_m2`, `max_ac_kw`, `max_dc_kw`, `supported_connectors` (JSON), `model_3d_category`, `model_3d_asset_url` (nullable), `is_generic_3d_fallback` (bool), `created_at`.
3. **`vehicle_spec_provenance`**: `id`, `vehicle_id` (FK), `field_name` (or `record`), `provenance_status` (`verified` | `estimated` | `unknown` | `unavailable`), `source_url`, `source_type`, `market_country`, `model_year`, `last_verified_at`, `notes`.
4. **`user_vehicles`**: `id`, `user_id` (FK), `vehicle_id` (FK), `nickname`, `current_soc_percent`, `is_primary`, `created_at`.
5. **`charging_stations`**: `id`, `name`, `operator`, `city`, `state`, `country`, `latitude`, `longitude`, `address`, `access_type`, `static_provenance_status`, `source_url`, `source_type`, `last_verified_at`, `availability_status` (`available` | `occupied` | `offline` | `unknown` | `unavailable`), `is_live_verified` (bool, default `false`), `last_live_check_at` (nullable), `created_at`.
6. **`charging_connectors`**: `id`, `station_id` (FK), `connector_type`, `power_kw`, `count`, `provenance_status`.
7. **`saved_routes` & `journeys`**: Route GeoJSON, strategy, distance, duration, predicted `kWh`, calculation method (`physics` vs `ml_empirical`), start/end SoC, optional user-logged actual `kWh`.
8. **`sdg_partners` & `sdg_collaborations`**: Partner org details, sector, SDG 17 focus area, verification status, collaboration posts.
9. **`reports` & `ml_models`**: User correction reports; ML model registry storing `version`, `algorithm`, `training_dataset_name`, `training_dataset_license`, `covered_categories`, `real_validation_metrics` (MAE, RMSE, $R^2$, sample count), `limitations_disclosure`, `is_active`, `trained_at`.

---

## 8. Real-World ML Datasets, Licensing & Limitations

| Dataset | Repository & Content Licensing | Scope & Contents | Redistribution & Usage Limitations |
| :--- | :--- | :--- | :--- |
| **Vehicle Energy Dataset (VED)** (`gsoh/VED`) | **Repo**: Apache 2.0. **Dataset Content**: Hosted in the same GitHub repo under Apache 2.0 (requires license/copyright/NOTICE retention and stating changes; note that software licenses like Apache 2.0 have structural ambiguities when applied to raw data, and IEEE T-ITS paper citation is expected). | 383 vehicles (27 PHEV/EVs) in Ann Arbor, MI; OBD-II speed, battery current, SoC, HVAC power (~374k miles). | US-only (Michigan climate/roads); passenger cars/PHEVs only; **no 2W, 3W, buses, or trucks**. |
| **Extended VED (eVED)** (`zhangsl2013/eVED`) | **Repo Code**: Apache 2.0. **Dataset Content**: Hosted externally on Bitbucket (`datarepo/eved-dataset.git`), **not** in the GitHub repo; enriched using **OpenStreetMap** (ODbL) and **Google Maps API**. **Do not assume Apache 2.0 covers all enriched dataset files.** | VED GPS tracks enriched with road elevation, speed limits, traffic signals, and intersections (~12M records). | Must verify Bitbucket repo terms separately; Google Maps API-derived attributes are subject to Google Maps ToS redistribution restrictions; prefer raw `gsoh/VED` + open OSM/SRTM data if redistributing. |
| **Mendeley Real-World EV Driving & Charging** | **CC BY 4.0 / CC BY-NC** *(must verify exact item license on Mendeley before any commercial use; CC BY-NC prohibits commercial use)*. | 1 year of real-world drive & charge logs (voltage, current, speed, SoC). | Small fleet size; non-Indian driving conditions; potential non-commercial restriction. |
| **ChargeCar (CMU CREATE Lab)** | Academic / Open Research *(no standardized OSI/CC commercial license verified; check source terms before redistribution)*. | Second-by-second urban EV commute telemetry (speed, elevation, power). | Older EV hardware; US urban commutes only; historical link availability. |

**Policy**: ML models in VoltPath are trained **only** on real-world data (starting with VED/eVED EV trips). For categories lacking real-world open telemetry (Indian 2-wheelers, 3-wheelers, buses, trucks, pickups, commercial vans), VoltPath **does not extrapolate fake ML accuracy** â€” it explicitly discloses the gap and routes predictions through the **Physics-Based Energy Calculator**.

---

## 9. Mapping, Routing & External API Policies

Public free endpoints **must not** be assumed to offer unlimited production usage. VoltPath enforces backend caching, strict `User-Agent` headers, and provider abstractions so self-hosted or commercial tiers can be swapped in for production.

| Service | Auth / Key | Rate Limits & Usage Policy | Attribution Requirement | Production Strategy |
| :--- | :--- | :--- | :--- | :--- |
| **OpenStreetMap Tiles** (`tile.openstreetmap.org`) | None | Strict Tile Usage Policy: no bulk downloading/scraping; valid `User-Agent` & HTTP caching required. | `Â© OpenStreetMap contributors` (ODbL) | Use OSM demo tiles for dev only; switch to self-hosted vector tiles (Protomaps/TileServer GL) or MapTiler/Stadia free/paid tier for prod. |
| **Nominatim** (`nominatim.openstreetmap.org`) | None (valid `User-Agent` / email required) | Max **1 req/sec**; no bulk geocoding; results must be cached. | `Â© OpenStreetMap contributors` | Cache all India geocode queries in DB/Redis; self-host Nominatim/Photon for production. |
| **OSRM Demo** (`router.project-osrm.org`) | None | **Dev/testing only**; no production apps or rapid-fire GPS loop queries. | `Â© OpenStreetMap contributors` + OSRM | Use for local dev evaluation only; deploy **self-hosted OSRM (Docker)** with India OSM extract for production. |
| **OpenRouteService (ORS)** | **Free API Key** required | Free tier ~8,000 req/day + strict per-minute caps; distance/matrix limits. | Attribute OpenRouteService & OSM | Good secondary/elevation-aware evaluator; cache routes; self-host ORS Docker for prod. |
| **OpenChargeMap (OCM)** | **API Key** required (`X-API-Key`) | Fair-use throttling (~100 req/min). | **CC BY 4.0**: Credit Open Charge Map | Sync periodically into local DB as static baseline; do not query on every map pan. |
| **Open-Elevation** | None | Public API ~1,000 req/month, 1â€“2 req/sec; prone to timeouts. | Open-Elevation / SRTM | Use ORS elevation or **self-hosted Open-Elevation (Docker + SRTM)** for production. |
| **Open-Meteo** | None (Free tier) | **Non-commercial use only** on free tier; 10k/day, 5k/hr, 600/min. | **CC BY 4.0** (data); AGPLv3 (server) | Cache weather by grid/hour; requires paid plan or self-hosting if commercialized. |

---

## 10. 3D Vehicle Models & Licensing

- **Licensed Sources**:
  - **Kenney Car Kit**: **CC0 1.0** (Public Domain, glTF/GLB, no attribution required â€” cars, trucks, vans).
  - **Quaternius / Poly Pizza**: **CC0** (or **CC-BY** with attribution) low-poly glTF/GLB packs.
  - **Sketchfab**: Strictly **CC0** or **CC-BY** (with visible attribution) downloadable `.glb` assets.
- **Generic Category Fallback**: Because exact 3D models for every global EV (especially Indian 2W/3W models) are not freely available under CC0/CC-BY, VoltPath maps each EV to a `model_3d_category` (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`). Whenever an exact model is unavailable (`is_generic_3d_fallback = true`), the 3D navigation UI **clearly labels** it as a generic category model.

---

## 11. Dependencies

- **Frontend**: `next`, `react`, `typescript`, `tailwindcss`, `maplibre-gl`, `three`, `@types/three`, `lucide-react`, `recharts`, `zod`, `vitest`, `@playwright/test`.
- **Backend**: `fastapi`, `uvicorn`, `sqlalchemy`, `alembic`, `pydantic`, `httpx`, `python-jose`, `passlib`, `pytest`.
- **ML & Data**: `scikit-learn`, `numpy`, `pandas`, `joblib`.
- **Database**: `sqlite3` (local dev), `psycopg[binary]` (PostgreSQL / Supabase).

---

## 12. Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Public OSRM/Nominatim/Elevation rate limits or blocks** | Routing/search breaks under load | Cache responses in backend, enforce rate-limiters, abstract `RoutingProvider`, document Docker self-hosting for prod. |
| **Missing EV specs or charger live status** | Misleading range or stranded drivers | Strict `verified`/`estimated`/`unknown`/`unavailable` provenance; never fabricate missing values or live charger occupancy. |
| **ML dataset mismatch for Indian EVs (2W/3W/buses)** | Inaccurate ML predictions | Separate Physics Calculator from ML Predictor; restrict ML to categories with real empirical data and disclose gaps. |
| **WebGL / 3D performance on low-end devices** | Laggy navigation | Low-poly CC0 `.glb` models, instant 2D/3D toggle, client-side GPS interpolation without API polling. |
| **Beginner developer complexity** | Hard to maintain 10 modules | Strict modular boundaries, small milestones, automated tests, and clear per-phase docs. |

---

## 13. Phased Roadmap (Milestone-Based & Dependency-Aware)

Prioritizes a **rock-solid foundation** (Phases 1â€“2) before advanced ML (Phase 3), 2D/3D navigation (Phase 4), and ecosystem dashboards (Phase 5).

### Phase 1: Foundation, Auth & Database (Priority: Critical)
- **Milestone 1A â€” Project & Branding Setup**: Initialize `frontend/` (Next.js + TS + Tailwind) and `backend/` (FastAPI + SQLAlchemy + Alembic). Preserve `D:\S4F-Project\VoltPath_Neon_Emblem.png` untouched at the root, **copy** it to `frontend/public/VoltPath_Neon_Emblem.png` without renaming, modifying, or deleting the original, and wire it into the layout/header.
  - *Dependencies*: None.
  - *Acceptance Criteria*: Both servers start locally; `/health` returns `200 OK`; VoltPath header renders `VoltPath_Neon_Emblem.png`.
  - *Completion Check*: `pytest` health test + `vitest` smoke test pass.
- **Milestone 1B â€” Database Schema & Auth**: Implement core SQLAlchemy models (`users`, `vehicles`, `vehicle_spec_provenance`, `charging_stations`), Alembic initial migration (SQLite dev / PostgreSQL ready), and JWT auth (`/auth/register`, `/auth/login`, `/auth/me`) with roles.
  - *Dependencies*: Milestone 1A.
  - *Acceptance Criteria*: Users can register, log in, and receive role-scoped JWTs.
  - *Completion Check*: `pytest` auth & migration tests pass.

### Phase 2: Global EV Database & Data Verification (Priority: High)
- **Milestone 2A â€” Curated Global EV Seed & Provenance**: Create curated seed JSON across all 8 EV categories with `source_url`, `source_type`, `market_country`, `model_year`, `last_verified_at`, and `provenance_status` (nulls for unverified fields). Build idempotent seed loader.
  - *Dependencies*: Milestone 1B.
  - *Acceptance Criteria*: Database seeds cleanly with zero invented values; provenance metadata queryable.
  - *Completion Check*: Seed validation test verifies schema & provenance fields.
- **Milestone 2B â€” EV Explorer API & UI**: Build `/api/v1/vehicles` (search, filter by category/region/connector, compare) and responsive Global EV Explorer & Comparison pages displaying provenance badges.
  - *Dependencies*: Milestone 2A.
  - *Acceptance Criteria*: Users can filter all 8 categories, view spec citations/status, and compare EVs.
  - *Completion Check*: API integration tests + frontend component tests pass.

### Phase 3: Physics Calculator, Real-Data ML & Battery Estimator (Priority: Medium-High)
- **Milestone 3A â€” Physics-Based Energy & Battery/Range Estimator**: Implement deterministic physics energy module + Battery/SoC/Range estimator (`/api/v1/predict/physics`, `/api/v1/predict/range`).
  - *Dependencies*: Milestone 2B.
  - *Acceptance Criteria*: Outputs `kWh`, `Wh/km`, remaining SoC %, remaining km, and factor breakdown labeled `estimated (physics_model)`.
  - *Completion Check*: Unit tests verify physics equations against known boundary cases (grade, speed, weight, AC).
- **Milestone 3B â€” Real-World ML Pipeline & Estimator UI**: Build an offline training/evaluation script using eligible real-world EV telemetry datasets. Verify repository and dataset-content licenses separately before using or redistributing VED/eVED data. Do not assume that the eVED dataset files are covered by the repository's Apache 2.0 license. Record dataset provenance, license terms, and usage restrictions. Log real MAE/RMSE/RÂ² to the `ml_models` table, expose `/api/v1/predict/ml` with category-coverage disclosure, and build the Energy & Range Estimator UI.
  - *Dependencies*: Milestone 3A.
  - *Acceptance Criteria*: ML metrics reflect real validation splits; unsupported categories clearly fall back to Physics with disclosure.
  - *Completion Check*: `pytest` ML pipeline & disclosure tests pass.

### Phase 4: Decoupled Routing, India Chargers & 2D/3D Navigation (Priority: Medium)
- **Milestone 4A â€” Decoupled Routing Service & Caching**: Implement `RoutingProvider` interface with OSRM (dev) + ORS (elevation-capable) providers, route caching, and `/api/v1/routes/plan` comparing Shortest, Fastest, Energy-Efficient, and Balanced strategies.
  - *Dependencies*: Milestone 3A.
  - *Acceptance Criteria*: Route calculation is 100% backend-decoupled and returns normalized GeoJSON + energy estimates.
  - *Completion Check*: Mocked & live integration tests for routing providers pass.
- **Milestone 4B â€” India Charging Station Finder**: Load curated India-wide static charging station seed data (+ optional OCM sync script), strictly separating static info from `is_live_verified` availability. Build proximity, corridor, and connector-compatibility recommender.
  - *Dependencies*: Milestone 4A.
  - *Acceptance Criteria*: Stations display static metadata + honest `unknown`/`unavailable` live status; compatible stops suggested along routes.
  - *Completion Check*: `pytest` spatial/corridor & compatibility tests pass.
- **Milestone 4C â€” Interactive 2D/3D Map & 3D Vehicle Navigation**: Build MapLibre GL JS (2D/3D OSM + attribution + cached geocoding) and Three.js 3D vehicle layer (CC0 `.glb` assets + clearly labeled generic category fallbacks) supporting Route Preview and Live GPS Navigation modes.
  - *Dependencies*: Milestone 4B.
  - *Acceptance Criteria*: Smooth 2D/3D toggle, route preview playback, live GPS `watchPosition` handling, and clear fallback labels.
  - *Completion Check*: Frontend unit tests + Playwright E2E smoke test on `/navigate`.

### Phase 5: Dashboards, SDG 17 Hub, Admin & Polish (Priority: Standard)
- **Milestone 5A â€” User Dashboard**: Implement garage EVs, saved routes, journey logging, and energy analytics charts.
  - *Dependencies*: Milestone 4C.
  - *Acceptance Criteria*: Authenticated users manage garage EVs, routes, and view personal analytics.
  - *Completion Check*: `pytest` + frontend tests pass.
- **Milestone 5B â€” SDG 17 Collaboration Hub (Independent Track)**: Build partner directory and collaboration request workflows.
  - *Dependencies*: **Milestone 1B only** â€” can be developed independently in parallel with Phases 2â€“4 or Milestone 5A (does **not** depend on Milestone 4C).
  - *Acceptance Criteria*: Partners and researchers can publish and filter initiatives by sector/SDG 17 focus.
  - *Completion Check*: `pytest` CRUD/filter tests pass.
- **Milestone 5C â€” Admin Dashboard, E2E Verification & Docs**: Build role-protected Admin Console (EVs, stations, users, reports, datasets, ML model metrics), complete responsive QA, and write beginner-friendly setup/architecture docs.
  - *Dependencies*: Milestones 5A, 5B.
  - *Acceptance Criteria*: Admins manage records/reports and inspect real ML metrics; full test suite passes.
  - *Completion Check*: Full `pytest`, `vitest`, and Playwright verification pass.

---

## 14. Next Steps

`SPEC.md` is now **FINALIZED**. Next step: finalize the remaining `.gsd/` planning files (`REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`, `DECISIONS.md`, `JOURNAL.md`, `TODO.md`) and commit `.gsd/` before running `/plan 1`.
