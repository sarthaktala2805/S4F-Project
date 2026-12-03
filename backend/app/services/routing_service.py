"""Thread-safe route caching and decoupled multi-strategy EV route planning service."""

from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass
import threading
import time

import httpx
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.models.vehicle import Vehicle
from app.schemas.geojson import GeoJsonLineString
from app.schemas.predict import (
    PhysicsPredictRequest,
    PhysicsPredictResponse,
    RangePredictRequest,
    RangePredictResponse,
)
from app.schemas.routing import (
    RouteOption,
    RoutePlanRequest,
    RoutePlanResponse,
    RouteStrategy,
    RoutingProviderName,
)
from app.schemas.station import AlongRouteStationsRequest, AlongRouteStationsResponse
from app.seeds.ocm_sync import OCM_ATTRIBUTION
from app.services.battery_estimator import estimate_battery_and_range
from app.services.energy_physics import build_vehicle_label, calculate_physics_energy
from app.services.routing_providers import (
    NoRouteFoundError,
    OpenRouteServiceProvider,
    OSRMProvider,
    RawRouteCandidate,
    RoutingProvider,
    RoutingProviderConfigError,
)
from app.services.station_finder import find_stations_and_stops_along_route

RouteCacheKey = tuple[RoutingProviderName, tuple[tuple[float, float], ...], bool]
GeometrySignature = tuple[tuple[float, float], ...]


class RouteCache:
    """Thread-safe in-memory TTL + LRU cache for raw upstream routing candidates."""

    def __init__(self, ttl_seconds: int = 3600, max_entries: int = 256) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries
        self._entries: OrderedDict[RouteCacheKey, tuple[float, list[RawRouteCandidate]]] = (
            OrderedDict()
        )
        self._lock = threading.Lock()

    def get(self, key: RouteCacheKey) -> list[RawRouteCandidate] | None:
        """Return cached route candidates if present and unexpired, updating LRU order."""
        if self.ttl_seconds <= 0 or self.max_entries <= 0:
            return None

        now = time.monotonic()
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None

            expires_at, candidates = entry
            if now >= expires_at:
                del self._entries[key]
                return None

            self._entries.move_to_end(key)
            return list(candidates)

    def set(self, key: RouteCacheKey, candidates: list[RawRouteCandidate]) -> None:
        """Store route candidates with TTL expiration and LRU eviction at max_entries."""
        if self.ttl_seconds <= 0 or self.max_entries <= 0:
            return

        now = time.monotonic()
        expires_at = now + self.ttl_seconds
        with self._lock:
            expired_keys = [
                existing_key
                for existing_key, (entry_exp, _) in self._entries.items()
                if now >= entry_exp
            ]
            for expired_key in expired_keys:
                del self._entries[expired_key]

            if key in self._entries:
                self._entries[key] = (expires_at, list(candidates))
                self._entries.move_to_end(key)
                return

            while len(self._entries) >= self.max_entries:
                self._entries.popitem(last=False)

            self._entries[key] = (expires_at, list(candidates))

    def clear(self) -> None:
        """Remove all cached route entries."""
        with self._lock:
            self._entries.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)


_INITIAL_SETTINGS = get_settings()
_DEFAULT_ROUTE_CACHE = RouteCache(
    ttl_seconds=_INITIAL_SETTINGS.ROUTE_CACHE_TTL_SECONDS,
    max_entries=_INITIAL_SETTINGS.ROUTE_CACHE_MAX_ENTRIES,
)


def clear_route_cache() -> None:
    """Clear the default module-level route cache (useful in tests and maintenance)."""
    _DEFAULT_ROUTE_CACHE.clear()


def build_routing_provider(
    provider_name: RoutingProviderName,
    settings: Settings,
    transport: httpx.BaseTransport | None = None,
) -> RoutingProvider:
    """Instantiate the configured decoupled RoutingProvider."""
    if provider_name == "osrm":
        return OSRMProvider(
            base_url=settings.OSRM_BASE_URL,
            user_agent=settings.HTTP_USER_AGENT,
            timeout_seconds=settings.HTTP_TIMEOUT_SECONDS,
            transport=transport,
        )
    if provider_name == "openrouteservice":
        return OpenRouteServiceProvider(
            api_key=settings.ORS_API_KEY,
            base_url=settings.ORS_BASE_URL,
            user_agent=settings.HTTP_USER_AGENT,
            timeout_seconds=settings.HTTP_TIMEOUT_SECONDS,
            transport=transport,
        )
    raise RoutingProviderConfigError(f"Unsupported routing provider: {provider_name!r}.")


def _geometry_signature(coordinates: list[list[float]]) -> GeometrySignature:
    """Normalize LineString coordinates to 5-decimal precision (~1.1 m) for comparisons."""
    return tuple((round(pt[0], 5), round(pt[1], 5)) for pt in coordinates)


def _deduplicate_candidates(candidates: list[RawRouteCandidate]) -> list[RawRouteCandidate]:
    """Remove duplicate/near-identical route candidates while preserving distinct alternatives."""
    deduped: list[RawRouteCandidate] = []
    seen: set[tuple[GeometrySignature, float, float]] = set()
    for candidate in candidates:
        sig = _geometry_signature(candidate.coordinates)
        key = (sig, round(candidate.distance_km, 2), round(candidate.duration_min, 2))
        if key in seen:
            continue
        seen.add(key)
        deduped.append(candidate)
    return deduped


@dataclass(frozen=True)
class _EvaluatedCandidate:
    """Internal pairing of a raw route candidate and its EV physics/range estimates."""

    index: int
    geometry_signature: GeometrySignature
    candidate: RawRouteCandidate
    average_speed_kmh: float
    physics: PhysicsPredictResponse
    battery_range: RangePredictResponse


def _select_strategy_indices(evaluated: list[_EvaluatedCandidate]) -> dict[RouteStrategy, int]:
    """Select the winning candidate index for each of the 4 supported route strategies."""
    shortest_idx = min(
        range(len(evaluated)),
        key=lambda i: (
            evaluated[i].candidate.distance_km,
            evaluated[i].candidate.duration_min,
            evaluated[i].physics.predicted_kwh,
        ),
    )
    fastest_idx = min(
        range(len(evaluated)),
        key=lambda i: (
            evaluated[i].candidate.duration_min,
            evaluated[i].candidate.distance_km,
            evaluated[i].physics.predicted_kwh,
        ),
    )
    energy_idx = min(
        range(len(evaluated)),
        key=lambda i: (
            evaluated[i].physics.predicted_kwh,
            evaluated[i].candidate.duration_min,
            evaluated[i].candidate.distance_km,
        ),
    )

    min_dist = max(min(item.candidate.distance_km for item in evaluated), 1e-6)
    min_dur = max(min(item.candidate.duration_min for item in evaluated), 1e-6)
    min_kwh = max(min(item.physics.predicted_kwh for item in evaluated), 1e-6)

    def _balanced_sort_key(i: int) -> tuple[float, int, float, float]:
        item = evaluated[i]
        composite = (
            0.35 * (item.candidate.distance_km / min_dist)
            + 0.35 * (item.candidate.duration_min / min_dur)
            + 0.30 * (item.physics.predicted_kwh / min_kwh)
        )
        # On near-identical composite ties when alternatives exist, prefer an intermediate route.
        endpoint_penalty = 1 if (len(evaluated) > 1 and i in {shortest_idx, fastest_idx}) else 0
        return (
            round(composite, 9),
            endpoint_penalty,
            item.physics.predicted_kwh,
            item.candidate.distance_km,
        )

    balanced_idx = min(range(len(evaluated)), key=_balanced_sort_key)

    return {
        "shortest": shortest_idx,
        "fastest": fastest_idx,
        "energy_efficient": energy_idx,
        "balanced": balanced_idx,
    }


def _build_strategy_note(
    *,
    strategy: RouteStrategy,
    shares_geometry_with: RouteStrategy | None,
    candidate_count: int,
) -> str:
    """Return a transparent explanation of how a strategy route was selected."""
    if shares_geometry_with is not None:
        if candidate_count == 1:
            return (
                f"Upstream provider returned a single drivable route; '{strategy}' shares "
                f"geometry with '{shares_geometry_with}' without fabricating synthetic alternatives."
            )
        return (
            f"Upstream provider returned {candidate_count} distinct route(s); '{strategy}' "
            f"evaluated to the same optimal geometry as '{shares_geometry_with}'."
        )

    notes: dict[RouteStrategy, str] = {
        "shortest": "Selected for minimum total driving distance (km).",
        "fastest": "Selected for minimum estimated driving duration (min).",
        "energy_efficient": (
            "Selected for minimum estimated propulsion and auxiliary energy consumption (kWh) "
            "factoring speed, terrain elevation, road condition, and HVAC load."
        ),
        "balanced": (
            "Selected for best normalized composite score across distance (35%), duration (35%), "
            "and estimated energy consumption (30%)."
        ),
    }
    return notes[strategy]


def plan_ev_routes(
    db: Session,
    vehicle: Vehicle,
    payload: RoutePlanRequest,
    *,
    provider: RoutingProvider | None = None,
    route_cache: RouteCache | None = None,
    settings: Settings | None = None,
) -> RoutePlanResponse:
    """Plan and compare EV routes across requested strategies with cached geometry and physics SoC."""
    resolved_settings = settings or get_settings()
    resolved_provider = provider or build_routing_provider(payload.provider, resolved_settings)
    cache = route_cache or _DEFAULT_ROUTE_CACHE

    route_coords = [payload.origin, *payload.waypoints, payload.destination]
    request_alternatives = len(route_coords) == 2

    cache_key: RouteCacheKey = (
        resolved_provider.provider_name,
        tuple((round(coord.lat, 5), round(coord.lon, 5)) for coord in route_coords),
        request_alternatives,
    )

    cached_candidates = cache.get(cache_key)
    if cached_candidates is not None:
        candidates = cached_candidates
        was_cached = True
    else:
        raw_candidates = resolved_provider.fetch_routes(
            route_coords,
            request_alternatives=request_alternatives,
        )
        candidates = _deduplicate_candidates(raw_candidates)
        if not candidates:
            raise NoRouteFoundError("Routing provider returned zero usable routes.")
        cache.set(cache_key, candidates)
        was_cached = False

    evaluated: list[_EvaluatedCandidate] = []
    for idx, cand in enumerate(candidates):
        raw_speed_kmh = (
            (cand.distance_km / (cand.duration_min / 60.0)) if cand.duration_min > 0.0 else 50.0
        )
        clamped_speed_kmh = max(15.0, min(115.0, raw_speed_kmh))
        elev_gain = cand.elevation_gain_m or 0.0
        elev_loss = cand.elevation_loss_m or 0.0

        physics_req = PhysicsPredictRequest(
            vehicle_id=vehicle.id,
            distance_km=cand.distance_km,
            speed_kmh=clamped_speed_kmh,
            ambient_temp_c=payload.ambient_temp_c,
            road_condition=payload.road_condition,
            elevation_gain_m=elev_gain,
            elevation_loss_m=elev_loss,
            payload_kg=payload.payload_kg,
            ac_hvac_enabled=payload.ac_hvac_enabled,
        )
        range_req = RangePredictRequest(
            vehicle_id=vehicle.id,
            distance_km=cand.distance_km,
            speed_kmh=clamped_speed_kmh,
            ambient_temp_c=payload.ambient_temp_c,
            road_condition=payload.road_condition,
            elevation_gain_m=elev_gain,
            elevation_loss_m=elev_loss,
            payload_kg=payload.payload_kg,
            ac_hvac_enabled=payload.ac_hvac_enabled,
            starting_soc_percent=payload.starting_soc_percent,
            round_trip=False,
            low_battery_threshold_percent=payload.low_battery_threshold_percent,
            usable_battery_override_kwh=payload.usable_battery_override_kwh,
            prediction_mode="physics",
        )

        physics_res = calculate_physics_energy(vehicle, physics_req)
        range_res = estimate_battery_and_range(vehicle, range_req, db=db)

        evaluated.append(
            _EvaluatedCandidate(
                index=idx,
                geometry_signature=_geometry_signature(cand.coordinates),
                candidate=cand,
                average_speed_kmh=round(raw_speed_kmh, 2),
                physics=physics_res,
                battery_range=range_res,
            )
        )

    strategy_map = _select_strategy_indices(evaluated)

    if "energy_efficient" in payload.strategies:
        recommended_strategy: RouteStrategy = "energy_efficient"
    elif "balanced" in payload.strategies:
        recommended_strategy = "balanced"
    else:
        recommended_strategy = payload.strategies[0]

    route_options: list[RouteOption] = []
    first_strategy_by_geom: dict[GeometrySignature, RouteStrategy] = {}
    corridor_cache: dict[
        tuple[GeometrySignature, float, float | None], AlongRouteStationsResponse
    ] = {}
    any_ocm_station = False

    for strategy in payload.strategies:
        selected = evaluated[strategy_map[strategy]]
        cand = selected.candidate
        physics_res = selected.physics
        range_res = selected.battery_range

        shares_with = first_strategy_by_geom.get(selected.geometry_signature)
        if shares_with is None:
            first_strategy_by_geom[selected.geometry_signature] = strategy

        strategy_note = _build_strategy_note(
            strategy=strategy,
            shares_geometry_with=shares_with,
            candidate_count=len(evaluated),
        )

        route_geometry = GeoJsonLineString(type="LineString", coordinates=cand.coordinates)
        if payload.include_charging_stops:
            corridor_key = (
                selected.geometry_signature,
                physics_res.predicted_kwh,
                range_res.usable_battery_kwh_used,
            )
            along_res = corridor_cache.get(corridor_key)
            if along_res is None:
                along_res = find_stations_and_stops_along_route(
                    db,
                    AlongRouteStationsRequest(
                        geometry=route_geometry,
                        corridor_radius_km=payload.corridor_radius_km,
                        vehicle_id=vehicle.id,
                        starting_soc_percent=payload.starting_soc_percent,
                        low_battery_threshold_percent=payload.low_battery_threshold_percent,
                        predicted_kwh=physics_res.predicted_kwh,
                        usable_battery_kwh=range_res.usable_battery_kwh_used,
                    ),
                    vehicle=vehicle,
                )
                corridor_cache[corridor_key] = along_res

            has_ocm = OCM_ATTRIBUTION in along_res.attributions
            if has_ocm:
                any_ocm_station = True
                option_attribution = (
                    f"{resolved_provider.attribution}; charging station data via {OCM_ATTRIBUTION}"
                )
            else:
                option_attribution = resolved_provider.attribution
            charging_stop_needed = along_res.charging_stop_needed
            charging_stops = list(along_res.charging_stop_recommendations)
            corridor_station_count = along_res.total_corridor_stations
            charging_warnings = list(along_res.corridor_warnings)
        else:
            option_attribution = resolved_provider.attribution
            charging_stop_needed = bool(
                range_res.low_battery_warning or range_res.insufficient_battery
            )
            charging_stops = []
            corridor_station_count = 0
            charging_warnings = []

        route_options.append(
            RouteOption(
                strategy=strategy,
                is_recommended=(strategy == recommended_strategy),
                shares_geometry_with=shares_with,
                strategy_note=strategy_note,
                provider=resolved_provider.provider_name,
                geometry=route_geometry,
                distance_km=round(cand.distance_km, 3),
                duration_min=round(cand.duration_min, 2),
                average_speed_kmh=selected.average_speed_kmh,
                elevation_available=cand.elevation_available,
                elevation_gain_m=cand.elevation_gain_m,
                elevation_loss_m=cand.elevation_loss_m,
                elevation_profile=cand.elevation_profile,
                elevation_disclosure=cand.elevation_disclosure,
                predicted_kwh=physics_res.predicted_kwh,
                wh_per_km=physics_res.wh_per_km,
                calculation_method="physics",
                provenance_label=physics_res.provenance_label,
                factor_breakdown=physics_res.factor_breakdown,
                starting_soc_percent=range_res.starting_soc_percent,
                usable_battery_kwh_used=range_res.usable_battery_kwh_used,
                battery_capacity_source=range_res.battery_capacity_source,
                battery_consumed_percent=range_res.battery_consumed_percent,
                remaining_soc_percent=range_res.remaining_soc_percent,
                remaining_range_km=range_res.remaining_range_km,
                low_battery_warning=range_res.low_battery_warning,
                insufficient_battery=range_res.insufficient_battery,
                charging_stop_needed=charging_stop_needed,
                charging_stops=charging_stops,
                corridor_station_count=corridor_station_count,
                charging_warnings=charging_warnings,
                warnings=list(range_res.warnings),
                assumptions_used=list(range_res.assumptions_used),
                limitations_notice=range_res.limitations_notice,
                attribution=option_attribution,
            )
        )

    response_attribution = (
        f"{resolved_provider.attribution}; charging station data via {OCM_ATTRIBUTION}"
        if any_ocm_station
        else resolved_provider.attribution
    )

    api_policy_notice = (
        "Upstream route geometries are cached in memory with TTL eviction and rate-limit-compliant "
        "User-Agent headers to protect public OSRM/OpenRouteService endpoints. Public demo servers "
        "should be replaced by self-hosted Docker instances for high-volume production traffic. "
        f"Attribution: {response_attribution}."
    )

    return RoutePlanResponse(
        vehicle_id=vehicle.id,
        vehicle_label=build_vehicle_label(vehicle),
        vehicle_category=vehicle.category,  # type: ignore[arg-type]
        provider=resolved_provider.provider_name,
        cached=was_cached,
        routes=route_options,
        recommended_strategy=recommended_strategy,
        attribution=response_attribution,
        api_policy_notice=api_policy_notice,
    )
