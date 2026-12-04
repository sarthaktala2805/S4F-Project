<p align="center">
  <img src="VoltPath_Neon_Emblem.png" alt="VoltPath Logo" width="140" />
</p>

<h1 align="center">VoltPath</h1>

<p align="center">
  <strong>Global EV Intelligence, Physics &amp; Real-Data ML Energy Estimation, and Interactive 2D/3D India Navigation</strong>
</p>

<p align="center">
  <a href="https://your-voltpath-url.vercel.app">Live Website</a> •
  <a href="https://github.com/sarthaktala2805/S4F-Project">GitHub Repository</a> •
  <a href="docs/ARCHITECTURE.md">Architecture Docs</a> •
  <a href="backend/ml/README.md">ML Pipeline Docs</a>
</p>

> **Note:** Replace `https://your-voltpath-url.vercel.app` above with your deployed Vercel frontend URL before pushing.

---

**VoltPath** is a full-stack, modular electric vehicle (EV) intelligence, energy prediction, and India-focused 2D/3D smart navigation web platform built with free and open-source technologies (**Next.js 15**, **TypeScript**, **Tailwind CSS**, **MapLibre GL JS**, **Three.js**, **FastAPI**, **SQLAlchemy 2.0**, **Alembic**, and **scikit-learn**).

---

## Table of Contents

- [Core Principles](#core-principles)
- [Key Features](#key-features)
- [Screenshots](#screenshots)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Local Quickstart (Windows PowerShell)](#local-quickstart-windows-powershell)
- [Environment Variables](#environment-variables)
- [External API Policies & Attribution](#external-api-policies--attribution)
- [Real-World ML Training & Dataset Licensing](#real-world-ml-training--dataset-licensing)
- [Running Automated Tests](#running-automated-tests)

---

## Core Principles

1. **Zero Invented EV Specifications (`verified` / `estimated` / `unknown` / `unavailable`)**  
   Every EV specification tracks per-field provenance (`source_url`, `source_type`, `market_country`, `model_year`, `last_verified_at`, `provenance_status`). Missing technical attributes remain `null` in the database and display transparently as `unknown` or `unavailable` — never guessed.
2. **Strict Separation of Physics vs. Real-Data ML**  
   - **Physics-Based Energy Calculator (`estimated — physics_model`)**: Deterministic 7-factor longitudinal vehicle dynamics model (aerodynamic drag, rolling resistance, road grade, regenerative braking recovery, drivetrain losses, HVAC/auxiliary loads, and ambient temperature) supporting all 8 EV categories.
   - **Empirical ML Energy Predictor (`estimated — ml_model`)**: Trained **exclusively** on real-world open telemetry (`gsoh/VED`), never on synthetic physics-generated curves. Where empirical data does not cover a vehicle or category (such as Indian 2-wheelers, 3-wheelers, buses, trucks, vans, pickups, commercial EVs, or non-Leaf passenger EVs), VoltPath discloses the limitation and evaluates through the Physics Calculator.
3. **Static vs. Verified Live Charger Separation**  
   Charging stations strictly separate static baseline metadata (location, operator, connectors, rated kW, `source_url`) from real-time occupancy (`is_live_verified`, `availability_status`, `last_live_check_at`). VoltPath never fabricates or simulates live charger availability.
4. **Licensed CC0 / CC-BY 3D Vehicle Models with Clear Fallbacks**  
   3D navigation renders procedural/CC0 Three.js vehicle geometry across all 8 EV categories and clearly labels fallback previews whenever an exact vehicle `.glb`/`.gltf` model is unavailable.

---

## Key Features

- **Global EV Explorer (`/vehicles`, `/vehicles/[id]`, `/vehicles/compare`)**: **84** curated EVs across **8 categories** (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`) with multi-facet search, side-by-side comparison, and per-spec provenance badges.
- **Energy & Range Estimator (`/estimate`)**: Single-leg and round-trip energy (`kWh`, `Wh/km`) and SoC/range calculator with factor breakdown, conservative `0.92x` usable-capacity derivation disclosure, and Physics vs. Empirical ML comparison.
- **Interactive 2D/3D India Navigation (`/navigate`)**:
  - Decoupled backend `RoutingService` (OSRM & OpenRouteService) comparing **Shortest**, **Fastest**, **Energy-Efficient**, and **Balanced** routes.
  - **36** curated static India charging stations + optional OpenChargeMap sync (`CC BY 4.0`).
  - MapLibre GL JS 2D/3D map with external `2D/3D`, `North`, `Flat 2D`, `Pitch`, `My Location` (Geolocation API), and direct 2-tap Start/Destination route selection.
  - Three.js 3D vehicle layer supporting Route Preview playback and client-side Live GPS (`watchPosition`).
- **User Dashboard (`/dashboard`)**: Role-based JWT auth (`/auth`, `/login`, `/register`), Garage EVs CRUD, Saved Routes, Logged Journeys (separating predicted vs. optional actual `kWh`), and SVG analytics.
- **SDG 17 Collaboration Hub (`/sdg-hub`)**: Directory of **10** curated sample partner profiles and **8** collaboration initiatives (`is_seed_sample = true` transparency badges), sector filtering, and partner submissions.
- **Admin Console (`/admin`)**: Role-protected (`403` gated) management for EVs, stations, users, SDG partners, community correction reports, and real ML model evaluations.

---

## Screenshots

| Homepage (`/`) | Global EV Explorer (`/vehicles`) |
| :---: | :---: |
| ![VoltPath Homepage](screenshots/01-homepage.png) | ![Global EV Explorer](screenshots/02-explore-ev.png) |

| Energy & Range Estimator (`/estimate`) | 2D/3D India Navigation (`/navigate`) |
| :---: | :---: |
| ![Energy Estimator](screenshots/03-energy-estimator.png) | ![2D/3D Navigation Map](screenshots/04-navigate-map.png) |

| SDG 17 Collaboration Hub (`/sdg-hub`) |
| :---: |
| ![SDG 17 Hub](screenshots/05-sdg-hub.png) |

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js 15 (App Router), React, TypeScript, Tailwind CSS, MapLibre GL JS, Three.js, Lucide Icons |
| **Backend** | Python, FastAPI, Uvicorn, SQLAlchemy 2.0, Alembic (`0004` head), Pydantic v2, `httpx`, JWT (`python-jose`, `passlib`) |
| **AI / ML & Physics** | `scikit-learn`, `numpy`, `pandas`, `joblib`, `openpyxl` + custom 7-factor longitudinal physics engine |
| **Database** | SQLite (local development) / PostgreSQL (Supabase-ready for production) |
| **Testing & Hosting** | Vitest, Pytest, Playwright, Vercel (Frontend), Render (Backend) |

---

## Project Structure

```text
S4F-Project/
├── VoltPath_Neon_Emblem.png      # Official VoltPath emblem (preserved untouched)
├── backend/                      # FastAPI + SQLAlchemy + Alembic + ML pipeline
│   ├── alembic/                  # Database migrations (0001..0004)
│   ├── app/
│   │   ├── api/v1/               # REST routers (/vehicles, /predict, /routes, /stations, /sdg, /admin, ...)
│   │   ├── models/               # SQLAlchemy ORM models (12 domain tables)
│   │   ├── schemas/              # Pydantic v2 contracts
│   │   ├── seeds/                # Idempotent seed loaders & create_admin CLI
│   │   └── services/             # Physics, ML predictor, routing, geocoding, stations, dashboard, SDG
│   ├── data/                     # Curated EV (84), India stations (36), and SDG 17 seed JSONs
│   ├── ml/                       # Offline gsoh/VED training & evaluation pipeline
│   └── tests/                    # Pytest test suite
├── frontend/                     # Next.js 15 App Router + MapLibre + Three.js
│   ├── public/                   # Static assets & VoltPath_Neon_Emblem.png copy
│   ├── src/
│   │   ├── app/                  # App Router pages (/, /vehicles, /estimate, /navigate, /dashboard, /sdg-hub, /admin)
│   │   ├── components/           # UI components (map canvas, 3D viewer, estimator, dashboards)
│   │   └── lib/                  # API clients, map styles, Three.js layer
│   └── tests/                    # Vitest unit & component tests
├── docs/                         # Architecture documentation
└── screenshots/                  # Verified UI screenshots
```

---

## Prerequisites

- **Python**: `3.11+`
- **Node.js**: `20+` (includes `npm`)
- **PostgreSQL**: Optional for staging/production (`SQLite` works automatically out of the box for local development)

---

## Local Quickstart (Windows PowerShell)

> **Why `.\.venv\Scripts\python.exe`?**  
> Windows PowerShell often ships with an execution policy (`Restricted`) that blocks `.venv\Scripts\Activate.ps1`. Calling `.\.venv\Scripts\python.exe` directly runs inside the virtual environment cleanly without changing system PowerShell policies.

### 1. Backend Setup (`FastAPI` + `SQLAlchemy` + `Alembic`)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Replace `SECRET_KEY` in `backend/.env` with a strong random secret before deploying outside local development.

Apply migrations and load curated seed catalogs (idempotent):

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.seeds.ev_seed_loader
.\.venv\Scripts\python.exe -m app.seeds.station_seed_loader
.\.venv\Scripts\python.exe -m app.seeds.sdg_seed_loader
```

*(Optional)* Enrich static India charging stations from OpenChargeMap (requires `OCM_API_KEY` in `backend/.env` and credits **Open Charge Map (CC BY 4.0)**):

```powershell
.\.venv\Scripts\python.exe -m app.seeds.ocm_sync --max-results 100
```

Create a local administrator account (admin self-registration via `/auth/register` is blocked with HTTP `403`):

```powershell
.\.venv\Scripts\python.exe -m app.seeds.create_admin --email admin@example.com --password "<choose-a-strong-12+-char-password>" --full-name "VoltPath Administrator"
```

Start the FastAPI server:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

- Health check: `http://localhost:8000/health`
- OpenAPI docs: `http://localhost:8000/docs`

### 2. Frontend Setup (`Next.js 15` + `MapLibre` + `Three.js`)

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
| `NEXT_PUBLIC_MAPLIBRE_STYLE_URL` | *(blank)* | Optional | Custom MapLibre style JSON URL (defaults to OpenFreeMap Liberty with OSM raster fallback) |

---

## External API Policies & Attribution

Public demo servers must **never** be treated as unlimited production infrastructure:

| Service | Auth / Key | Rate Limit & Caching Policy | Required Attribution | Production Strategy |
| :--- | :--- | :--- | :--- | :--- |
| **OpenFreeMap / OSM Tiles** | None | Respect tile usage policies; no bulk scraping | `OpenFreeMap • © OpenMapTiles • © OpenStreetMap contributors` | Set `NEXT_PUBLIC_MAPLIBRE_STYLE_URL` to a self-hosted vector tile server or commercial provider |
| **Nominatim** (`nominatim.openstreetmap.org`) | Descriptive `HTTP_USER_AGENT` | Max **1 req/sec** enforced via `GEOCODE_MIN_INTERVAL_SECONDS=1.05` + 24h backend cache | `© OpenStreetMap contributors` | Self-host Nominatim or Photon with an India OSM extract |
| **OSRM Demo** (`router.project-osrm.org`) | None | Dev/testing only; route responses cached in backend (`ROUTE_CACHE_TTL_SECONDS=3600`) | `© OpenStreetMap contributors; routed via OSRM` | Deploy self-hosted **OSRM (Docker)** with an India OSM extract |
| **OpenRouteService (ORS)** | `ORS_API_KEY` | ~8,000 req/day + per-minute limits on public tier; cached in backend | `© OpenStreetMap contributors; routed via OpenRouteService` | Self-host ORS Docker for production elevation-aware routing |
| **OpenChargeMap (OCM)** | `OCM_API_KEY` (`X-API-Key`) | Fair-use throttling; synced offline into DB via `ocm_sync` | `Open Charge Map (CC BY 4.0)` | Periodic scheduled `ocm_sync` job |

---

## Real-World ML Training & Dataset Licensing

Empirical ML models are trained offline via `backend/ml/train_ved_energy_model.py` (or triggered by an Admin using local authentic files via `/api/v1/admin/ml-models/evaluate`) and are strictly subject to real-world telemetry provenance:

1. **Vehicle Energy Dataset (`gsoh/VED`)**:
   - **License**: GitHub repository and hosted static/dynamic files (`VED_Static_Data_PHEV&EV.xlsx`, `VED_*.csv`) are under **Apache 2.0**.
   - **Empirical Scope**: 383 vehicles in Ann Arbor, Michigan, USA — including 27 PHEV/EVs, of which only **3 are pure EVs (all 2013 Nissan Leaf)**.
2. **Extended VED (`zhangsl2013/eVED`) — Licensing Caution**:
   - While the `zhangsl2013/eVED` GitHub code repository is **Apache 2.0**, the enriched dataset files live externally on Bitbucket and were enriched using **OpenStreetMap (ODbL)** and **Google Maps API**. **Do not assume Apache 2.0 covers eVED dataset files.**
3. **Training Command (Windows PowerShell)**:
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -m ml.train_ved_energy_model `
     --dynamic-csv "C:\path\to\VED\Data\VED_*.csv" `
     --static-file "C:\path\to\VED\Data\VED_Static_Data_PHEV&EV.xlsx" `
     --version ved-ev-v1.0 `
     --register-db
   ```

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

*(Note: If running on a Windows machine where Application Control / Smart App Control blocks `pandas` compiled `.pyd` DLLs, run non-ML suites with `--ignore=tests/test_ml_pipeline.py --ignore=tests/test_ml_predict_api.py`.)*

### Frontend Verification (`frontend/`)

```powershell
cd frontend
npm run build
npm run typecheck
npm run test
```

For end-to-end Playwright checks against a running frontend server:

```powershell
cd frontend
$env:E2E_BASE_URL = "http://127.0.0.1:3000"
npm run test:e2e
```
