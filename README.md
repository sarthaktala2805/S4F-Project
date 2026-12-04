# VoltPath — EV Mobility Intelligence & Smart Navigation

**VoltPath** is a full-stack, modular electric vehicle (EV) intelligence, energy estimation, and India-focused 2D/3D smart navigation web platform built with free and open-source technologies (**Next.js 15**, **TypeScript**, **Tailwind CSS**, **MapLibre GL JS**, **Three.js**, **FastAPI**, **SQLAlchemy 2.0**, **Alembic**, and **scikit-learn**).

---

## Core Principles

1. **Zero Invented EV Specifications (`verified` / `estimated` / `unknown` / `unavailable`)**:
   Every EV specification tracks per-field provenance (`source_url`, `source_type`, `market_country`, `model_year`, `last_verified_at`, `provenance_status`). Missing technical attributes stay `null` in the database and display transparently as `unknown` or `unavailable` — never guessed.
2. **Strict Separation of Physics vs. Real-Data ML**:
   - **Physics-Based Energy Calculator (`estimated — physics_model`)**: Deterministic longitudinal vehicle dynamics model (aerodynamic drag, rolling resistance, road grade, drivetrain/regenerative braking efficiency, and HVAC/auxiliary loads) supporting all 8 EV categories.
   - **Empirical ML Energy Predictor (`estimated — ml_model`)**: Trained **exclusively** on real-world open telemetry (`gsoh/VED`), never on synthetic physics-generated curves. Where empirical data does not cover a vehicle or category (such as Indian 2-wheelers, 3-wheelers, buses, trucks, vans, pickups, commercial EVs, or non-Leaf passenger EVs), VoltPath discloses the limitation and routes through the Physics Calculator.
3. **Static vs. Verified Live Charger Separation**:
   Charging stations strictly separate static baseline metadata (location, operator, connectors, rated kW, `source_url`) from real-time occupancy (`is_live_verified`, `availability_status`, `last_live_check_at`). VoltPath never fabricates or simulates live charger availability.
4. **Licensed CC0 / CC-BY 3D Vehicle Models with Clear Fallbacks**:
   3D navigation renders procedural/CC0 Three.js vehicle geometry across all 8 EV categories (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`) and clearly labels fallback previews whenever an exact vehicle `.glb`/`.gltf` model is unavailable.

---

## Official Branding & Logo Policy

- **Platform Name**: Strictly **VoltPath** (do not append an `"AI"` suffix anywhere in code, docs, or UI).
- **Official Emblem**: `VoltPath_Neon_Emblem.png` (`1,080,234` bytes) is preserved untouched at the repository root and copied byte-for-byte to `frontend/public/VoltPath_Neon_Emblem.png` for the web header, landing hero, and UI assets. Never modify, rename, or replace the root emblem file.

---

## Prerequisites

- **Python**: `3.11+`
- **Node.js**: `20+` (includes `npm`)
- **PostgreSQL**: Optional for staging/production (`SQLite` works automatically out of the box for local development)

---

## Windows PowerShell Quickstart

> **Why `.\.venv\Scripts\python.exe`?**
> Windows PowerShell often ships with an execution policy (`Restricted`) that blocks running `.venv\Scripts\Activate.ps1`. Calling `.\.venv\Scripts\python.exe` directly runs inside the virtual environment cleanly without changing system PowerShell policies.

### 1. Backend Setup (`FastAPI` + `SQLAlchemy` + `Alembic`)

Open a PowerShell terminal in the repository root (`D:\S4F-Project`):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Review `backend/.env` and replace `SECRET_KEY` with a strong random string before deploying outside local development.

Apply all database migrations (`0001` through `0004` head):

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
```

Load the curated, provenance-tracked seed catalogs (all three loaders are idempotent):

```powershell
.\.venv\Scripts\python.exe -m app.seeds.ev_seed_loader
.\.venv\Scripts\python.exe -m app.seeds.station_seed_loader
.\.venv\Scripts\python.exe -m app.seeds.sdg_seed_loader
```

*(Optional)* Enrich static India charging stations from OpenChargeMap (requires `OCM_API_KEY` set in `backend/.env` and credits **Open Charge Map (CC BY 4.0)**):

```powershell
.\.venv\Scripts\python.exe -m app.seeds.ocm_sync --max-results 100
```

Create a local administrator account (admin self-registration via `/auth/register` is blocked with HTTP `403`, and no default admin credentials are committed):

```powershell
.\.venv\Scripts\python.exe -m app.seeds.create_admin --email admin@example.com --password "<choose-a-strong-12+-char-password>" --full-name "VoltPath Administrator"
```

*(Tip: you can also supply the password via `$env:VOLTPATH_ADMIN_PASSWORD` instead of `--password`, and pass `--promote` to elevate an existing account.)*

Start the FastAPI server:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

Verify the backend is running:
- Health endpoint: `http://localhost:8000/health`
- Interactive OpenAPI docs: `http://localhost:8000/docs`

### 2. Frontend Setup (`Next.js 15` + `MapLibre` + `Three.js`)

Open a second PowerShell terminal in the repository root:

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open `http://localhost:3000` in your browser.

### Cross-Platform (macOS / Linux) Equivalent

```bash
# Backend
cd backend && python3 -m venv .venv && ./.venv/bin/python -m pip install -r requirements.txt
cp .env.example .env && ./.venv/bin/python -m alembic upgrade head
./.venv/bin/python -m app.seeds.ev_seed_loader
./.venv/bin/python -m app.seeds.station_seed_loader
./.venv/bin/python -m app.seeds.sdg_seed_loader
./.venv/bin/python -m uvicorn app.main:app --reload --port 8000

# Frontend
cd frontend && npm install && cp .env.example .env.local && npm run dev
```

---

## Environment Variables

### Backend (`backend/.env.example`)

| Variable | Default / Example | Required | Purpose |
| :--- | :--- | :--- | :--- |
| `APP_NAME` | `VoltPath` | No | Service name returned in `/health` and OpenAPI title |
| `APP_VERSION` | `0.1.0` | No | Semantic version tag |
| `ENVIRONMENT` | `development` | No | Runtime environment (`development`, `staging`, `production`) |
| `DATABASE_URL` | `sqlite:///./voltpath.db` | Yes | SQLite path or `postgresql+psycopg://...` connection string |
| `SECRET_KEY` | Placeholder string | Yes | HS256 JWT signing secret (must be strong and private in prod) |
| `ALGORITHM` | `HS256` | No | JWT signing algorithm |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `60` | No | Access token lifetime in minutes |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | No | Comma-separated or JSON array of allowed frontend origins |
| `OSRM_BASE_URL` | `https://router.project-osrm.org` | No | OSRM Directions endpoint (demo server is dev-only) |
| `ORS_BASE_URL` | `https://api.openrouteservice.org` | No | OpenRouteService base URL |
| `ORS_API_KEY` | *(blank)* | Optional | Required only when requesting `provider=openrouteservice` |
| `NOMINATIM_BASE_URL` | `https://nominatim.openstreetmap.org` | No | Nominatim geocoding endpoint |
| `OCM_BASE_URL` | `https://api.openchargemap.io/v3` | No | OpenChargeMap API v3 base URL |
| `OCM_API_KEY` | *(blank)* | Optional | Required only when running `app.seeds.ocm_sync` |
| `HTTP_USER_AGENT` | `VoltPath/0.1.0 (+https://voltpath.local; contact@voltpath.local)` | Yes (upstream policy) | Identifying `User-Agent` header sent on external API requests |
| `HTTP_TIMEOUT_SECONDS` | `15.0` | No | Outbound HTTP timeout |
| `ROUTE_CACHE_TTL_SECONDS` | `3600` | No | Backend LRU/TTL cache duration for route candidates |
| `ROUTE_CACHE_MAX_ENTRIES` | `256` | No | Max cached route keys |
| `GEOCODE_CACHE_TTL_SECONDS` | `86400` | No | Backend LRU/TTL cache duration for India geocode queries |
| `GEOCODE_MIN_INTERVAL_SECONDS` | `1.05` | No | Minimum interval between Nominatim requests (>= 1 req/sec policy) |

### Frontend (`frontend/.env.example`)

| Variable | Default / Example | Required | Purpose |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Yes | FastAPI backend base URL used by browser and SSR API helpers |
| `NEXT_PUBLIC_MAPLIBRE_STYLE_URL` | *(blank)* | Optional | Custom MapLibre style JSON URL (falls back to OSM raster dev tiles when blank) |

---

## External API Policies & Attribution

Public demo servers must **never** be treated as unlimited production infrastructure:

| Service | Auth / Key | Rate Limit & Caching Policy | Required Attribution | Production Strategy |
| :--- | :--- | :--- | :--- | :--- |
| **OpenStreetMap Raster Tiles** (`tile.openstreetmap.org`) | None | Development only; no bulk scraping or heavy tile caching | `© OpenStreetMap contributors` (ODbL) | Set `NEXT_PUBLIC_MAPLIBRE_STYLE_URL` to a self-hosted vector tile server (Protomaps / TileServer GL) or commercial tile provider |
| **Nominatim** (`nominatim.openstreetmap.org`) | Descriptive `HTTP_USER_AGENT` | Max **1 req/sec** enforced via `GEOCODE_MIN_INTERVAL_SECONDS=1.05` + 24h backend cache | `© OpenStreetMap contributors` | Self-host Nominatim or Photon with an India OSM extract |
| **OSRM Demo** (`router.project-osrm.org`) | None | Dev/testing only; route responses cached in backend (`ROUTE_CACHE_TTL_SECONDS=3600`) | `© OpenStreetMap contributors; routed via OSRM` | Deploy self-hosted **OSRM (Docker)** with an India OSM extract |
| **OpenRouteService (ORS)** | `ORS_API_KEY` (free tier key) | ~8,000 req/day + per-minute limits on public tier; cached in backend | `© OpenStreetMap contributors; routed via OpenRouteService` | Self-host ORS Docker for production elevation-aware routing |
| **OpenChargeMap (OCM)** | `OCM_API_KEY` (`X-API-Key`) | Fair-use throttling; synced offline into DB via `ocm_sync` (never queried per map pan) | **CC BY 4.0**: `Open Charge Map (CC BY 4.0)` | Periodic scheduled `ocm_sync` job |
| **Open-Elevation** *(policy reference)* | None | Public API limited (~1,000 req/month, 1–2 req/sec); VoltPath v1 uses ORS 3D elevation instead | Open-Elevation / SRTM | Use ORS elevation or self-hosted SRTM / Open-Elevation Docker |
| **Open-Meteo** *(policy reference)* | None (Free tier) | Free tier is **non-commercial use only** (CC BY 4.0 data / AGPLv3 server); VoltPath v1 accepts explicit `ambient_temp_c` input | `CC BY 4.0` (Open-Meteo) | Paid license or self-hosted weather service if integrating live weather commercially |

---

## Real-World ML Training & Dataset Licensing

Empirical ML models are trained offline via `backend/ml/train_ved_energy_model.py` (or triggered by an Admin using local authentic files via `/api/v1/admin/ml-models/evaluate`) and are strictly subject to real-world telemetry provenance:

1. **Vehicle Energy Dataset (`gsoh/VED`)**:
   - **License**: GitHub repository and hosted static/dynamic files (`VED_Static_Data_PHEV&EV.xlsx`, `VED_*.csv`) are under **Apache 2.0** (retain `LICENSE`/`NOTICE`, document changes, cite Oh et al. *IEEE T-ITS*, and note standard ambiguities of applying software licenses to raw sensor data).
   - **Empirical Scope**: 383 vehicles in Ann Arbor, Michigan, USA — including 27 PHEV/EVs, of which only **3 are pure EVs (all 2013 Nissan Leaf)**.
2. **Extended VED (`zhangsl2013/eVED`) — Licensing Caution**:
   - **Repository Code vs. Dataset Content**: While the `zhangsl2013/eVED` GitHub code repository is **Apache 2.0**, the enriched dataset files live externally on Bitbucket (`datarepo/eved-dataset.git`) and were enriched using **OpenStreetMap (ODbL)** and **Google Maps API**. **Do not assume Apache 2.0 covers eVED dataset files.** Verify Bitbucket terms separately and respect Google Maps ToS redistribution limits.
3. **Training Command (Windows PowerShell)**:
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -m ml.train_ved_energy_model `
     --dynamic-csv "C:\path\to\VED\Data\VED_*.csv" `
     --static-file "C:\path\to\VED\Data\VED_Static_Data_PHEV&EV.xlsx" `
     --version ved-ev-v1.0 `
     --register-db
   ```
   - `register_ml_model_in_db` enforces `dataset_origin == "authentic_ved"` and rejects synthetic fixtures in production.
   - Unsupported categories (`two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`) and non-covered passenger EVs automatically disclose the coverage gap and evaluate using the Physics Calculator.

See [backend/ml/README.md](backend/ml/README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full details.

---

## Running Automated Tests

### Backend Verification (`backend/`)

```powershell
cd backend
.\.venv\Scripts\python.exe -m alembic current
.\.venv\Scripts\python.exe -m alembic check
.\.venv\Scripts\python.exe -m pytest tests -v
```

*(Note: If running on a Windows machine where Application Control / Smart App Control blocks `pandas` compiled `.pyd` DLLs, run non-ML suites with `--ignore=tests/test_ml_pipeline.py --ignore=tests/test_ml_predict_api.py` until the host policy allows your Python venv binaries.)*

### Frontend Verification (`frontend/`)

> Run `npm run build` **before** `npm run typecheck` so Next.js generates `.next/types/**/*.ts` required by `tsconfig.json`.

```powershell
cd frontend
npm run build
npm run typecheck
npm run test
```

For end-to-end Playwright checks against a running frontend server (defaults to `http://127.0.0.1:3097`, configurable via `$env:E2E_BASE_URL`):

```powershell
cd frontend
$env:E2E_BASE_URL = "http://127.0.0.1:3000"
npm run test:e2e
```
