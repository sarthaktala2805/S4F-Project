# REQUIREMENTS.md â€” VoltPath v1.0

> **Source of Truth**: [SPEC.md](file:///d:/S4F-Project/.gsd/SPEC.md)
> **Project Name**: VoltPath (never "VoltPath AI")
> **Milestone**: v1.0

---

## Functional & Technical Requirements

| ID | Requirement | Module / Area | Target Milestone | Status |
| :--- | :--- | :--- | :--- | :--- |
| **REQ-01** | Catalog EVs across all 8 categories (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`). | Module 1: Global EV DB | Milestone 2A | Complete |
| **REQ-02** | Store full EV specifications (make, model, variant, `model_year`, `market_country`, battery/usable kWh, claimed range, test cycle, motor kW, curb weight, $C_d$, frontal area, connectors, max AC/DC kW, 3D mapping). | Module 1: Global EV DB | Milestone 2A | Complete |
| **REQ-03** | Store per-specification provenance (`source_url`, `source_type`, `market_country`, `model_year`, `last_verified_at`, `provenance_status`: `verified`/`estimated`/`unknown`/`unavailable`); never invent missing values. | Data Verification | Milestone 2A | Complete |
| **REQ-04** | Support EV keyword search, multi-facet filtering (category, market/country, connector, min range), and side-by-side comparison. | Module 1: Global EV DB | Milestone 2B | Complete |
| **REQ-05** | Strictly separate deterministic **Physics-Based Energy Calculator** (`estimated - physics_model`) from **Empirical ML Energy Predictor** (`estimated - ml_model`). | Module 2: Energy Predictor | Milestone 3A / 3B | Complete |
| **REQ-06** | Train/validate ML models **exclusively** on real-world open datasets (e.g., VED/eVED); never train/validate on synthetic physics data as real-world accuracy; store actual MAE, RMSE, $R^2$, sample count, and license notes. | ML Integrity | Milestone 3B | Complete |
| **REQ-07** | Explicitly disclose when real-world ML telemetry is unavailable for a vehicle category (e.g., Indian 2W/3W, buses, trucks, pickups, vans) and fall back to the Physics-Based Calculator. | ML Integrity | Milestone 3B | Complete |
| **REQ-08** | Accept trip inputs (EV, distance, speed, ambient temp, road condition, elevation gain/loss, load, AC/HVAC) and output `kWh`, `Wh/km`, method used, limitations notice, and factor breakdown. | Module 2: Energy Predictor | Milestone 3A / 3B | Complete |
| **REQ-09** | Compute battery `%` consumed, remaining SoC `%`, remaining range `km`, and low-battery warnings from starting SoC and usable battery capacity. | Module 3: Battery & Range | Milestone 3A | Complete |
| **REQ-10** | Support single-leg and round-trip battery/range calculations. | Module 3: Battery & Range | Milestone 3A | Complete |
| **REQ-11** | Implement a decoupled backend `RoutingService` with pluggable providers (`OSRMProvider`, `OpenRouteServiceProvider`), separate from MapLibre/Three.js. | Module 4: Smart Routing | Milestone 4A | Complete |
| **REQ-12** | Compare up to 4 route strategies: Shortest, Fastest, Energy-Efficient, and Balanced. | Module 4: Smart Routing | Milestone 4A | Complete |
| **REQ-13** | Return normalized GeoJSON geometry, distance, duration, elevation profile (when available), estimated `kWh`, and remaining SoC. | Module 4: Smart Routing | Milestone 4A | Complete |
| **REQ-14** | Strictly separate **Static Station Information** from **Verified Real-Time Availability** (`is_live_verified`); never display simulated occupancy as live. | Module 5: Charging Finder | Milestone 4B | Complete |
| **REQ-15** | Seed India-wide static charging station dataset (metros + highway corridors) with optional OpenChargeMap enrichment (CC BY 4.0 attribution). | Module 5: Charging Finder | Milestone 4B | Complete |
| **REQ-16** | Filter stations by proximity, along-route corridor, and EV connector compatibility; recommend charging stops when projected SoC drops below safety buffer. | Module 5: Charging Finder | Milestone 4B | Complete |
| **REQ-17** | Render interactive India map via **MapLibre GL JS** + **OpenStreetMap** sources with mandatory attribution (`Â© OpenStreetMap contributors`) and API policy compliance. | Module 6: India Map | Milestone 4C | Complete |
| **REQ-18** | Support toggling between **2D** and **3D** (pitched terrain, 3D buildings, highways, roads, POIs). | Module 6: India Map | Milestone 4C | Complete |
| **REQ-19** | Provide India location search (geocoding) with backend caching and rate-limit compliance. | Module 6: India Map | Milestone 4C | Complete |
| **REQ-20** | Render **Three.js** custom WebGL 3D vehicle layer using CC0/CC-BY `.glb` assets; fall back to a clearly labeled generic category 3D model when exact model is unavailable. | Module 7: 3D Navigation | Milestone 4C | Complete |
| **REQ-21** | Support **Route Preview Mode** with play/pause/speed controls and live distance/SoC telemetry. | Module 7: 3D Navigation | Milestone 4C | Complete |
| **REQ-22** | Support **Live GPS Navigation Mode** via browser Geolocation API (`watchPosition`), updating 3D vehicle locally without polling public routing APIs per tick. | Module 7: 3D Navigation | Milestone 4C | Complete |
| **REQ-23** | Implement JWT authentication and role-based access (`user`, `partner`, `admin`). | Foundation / Module 8 | Milestone 1B | Complete |
| **REQ-24** | Provide User Dashboard for garage EVs, saved routes, logged journeys, and energy analytics. | Module 8: User Dashboard | Milestone 5A | Complete |
| **REQ-25** | Provide SDG 17 Collaboration Hub directory connecting manufacturers, charging providers, universities, researchers, and renewable energy orgs. | Module 9: SDG 17 Hub | Milestone 5B | Complete |
| **REQ-26** | Allow submitting and filtering SDG 17 partnership profiles and collaboration requests (independent of navigation). | Module 9: SDG 17 Hub | Milestone 5B | Complete |
| **REQ-27** | Provide role-protected Admin Dashboard to manage EVs, charging stations, users, and SDG 17 partners. | Module 10: Admin Dashboard | Milestone 5C | Complete |
| **REQ-28** | Support reviewing community correction reports, inspecting dataset provenance, and viewing/triggering ML model evaluations with real metrics. | Module 10: Admin Dashboard | Milestone 5C | Complete |

---

## Cross-Cutting Requirements

- **XC-01 (Branding & Logo)**: Brand strictly as **VoltPath**. Preserve `D:\S4F-Project\VoltPath_Neon_Emblem.png` untouched at root; copy to `frontend/public/VoltPath_Neon_Emblem.png` in Milestone 1A without renaming, modifying, redesigning, or deleting the original.
- **XC-02 (Database Portability)**: Use SQLAlchemy ORM + Alembic migrations supporting SQLite (local dev) and PostgreSQL / Supabase (staging/prod).
- **XC-03 (API & License Compliance)**: Respect rate limits, API keys, attribution, and non-commercial/redistribution rules for OSM, Nominatim, OSRM, ORS, OCM, Open-Elevation, Open-Meteo, VED, eVED, and 3D assets.
