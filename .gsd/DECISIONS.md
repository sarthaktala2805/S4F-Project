# DECISIONS.md â€” Architecture Decision Records (ADRs)

> **Project**: VoltPath
> **Status**: Active

---

## ADR-001: Full-Stack Tech Stack Selection
- **Decision**: Use **Next.js + TypeScript + Tailwind CSS** (frontend), **FastAPI** (backend), and **SQLAlchemy + Alembic** targeting **SQLite** for initial local development and **PostgreSQL (or Supabase)** for production.
- **Rationale**: Beginner-friendly, modular, strongly typed, and 100% free/open-source.

## ADR-002: Branding & Official Logo Preservation
- **Decision**: Name the platform strictly **VoltPath** (not "VoltPath AI"). Preserve `D:\S4F-Project\VoltPath_Neon_Emblem.png` untouched at the project root and copy it as-is to `frontend/public/VoltPath_Neon_Emblem.png` during Milestone 1A.
- **Rationale**: Avoids unauthorized redesign, renaming, or loss of the user's official brand asset.

## ADR-003: Strict Separation of Physics Calculator vs. Real-Data ML
- **Decision**: Separate deterministic longitudinal physics energy estimation (`estimated â€” physics_model`) from empirical ML prediction (`estimated â€” ml_model`). Train/validate ML models only on real-world open telemetry (e.g., `gsoh/VED`, `zhangsl2013/eVED`) and explicitly disclose when a vehicle category lacks real-world data.
- **Rationale**: Prevents fabricated accuracy metrics and ensures transparent, trustworthy energy predictions.

## ADR-004: Dataset Licensing Caution (VED vs. eVED)
- **Decision**: Verify repository licenses separately from dataset-content licenses. Recognize `gsoh/VED` as Apache 2.0 (with standard software-license-on-data caveats and IEEE T-ITS attribution), while treating `zhangsl2013/eVED` dataset files (hosted on Bitbucket and enriched with OSM/Google Maps API) as subject to separate Bitbucket/OSM/Google Maps ToS restrictions.
- **Rationale**: Prevents accidental license or ToS violations during redistribution or commercial use.

## ADR-005: Per-Specification Provenance & No Invented Values
- **Decision**: Track `source_url`, `source_type`, `market_country`, `model_year`, `last_verified_at`, and `provenance_status` (`verified`, `estimated`, `unknown`, `unavailable`) in `vehicle_spec_provenance`. Missing fields remain `null`.
- **Rationale**: Ensures data transparency across global EVs.

## ADR-006: Decoupled Routing & External API Policy Compliance
- **Decision**: Isolate route computation in a backend `RoutingService` (`OSRMProvider`, `OpenRouteServiceProvider`) with response caching, valid `User-Agent` headers, and attribution. Never treat public demo servers (OSM tiles, Nominatim, OSRM demo, Open-Elevation, Open-Meteo non-commercial) as unlimited production infrastructure.
- **Rationale**: Keeps map rendering (MapLibre GL JS) decoupled from routing logic and avoids IP blocks or ToS violations.

## ADR-007: Charging Station Static vs. Live Availability Separation
- **Decision**: Store static station metadata separately from `availability_status` and `is_live_verified`. Never display simulated or mocked occupancy as live status.
- **Rationale**: Prevents misleading EV drivers with fake real-time availability.

## ADR-008: 3D Vehicle Models & Generic Category Fallback
- **Decision**: Use Three.js with CC0/CC-BY `.glb` assets (e.g., Kenney Car Kit, Quaternius/Poly Pizza). When an exact vehicle 3D model is unavailable, use a category-based generic 3D fallback (`is_generic_3d_fallback = true`) and label it clearly in the UI.
- **Rationale**: Ensures every EV category renders cleanly in 3D navigation without infringing proprietary 3D models.

## ADR-009: Independent Scheduling of Milestone 5B (SDG 17 Hub)
- **Decision**: Milestone 5B depends only on Milestone 1B (Auth & DB) and can be built independently in parallel with Phases 2â€“4 or Milestone 5A, without depending on Milestone 4C.
- **Rationale**: Reduces critical-path bottlenecks and keeps development modular.
