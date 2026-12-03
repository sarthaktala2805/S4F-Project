"""Backend domain services package for VoltPath."""

from app.services.battery_estimator import estimate_battery_and_range
from app.services.energy_physics import CATEGORY_PHYSICS_BASELINES, calculate_physics_energy
from app.services.geocoding_service import (
    GeocodeCache,
    GeocodingUpstreamError,
    NominatimRateLimiter,
    clear_geocode_cache,
    geocode_india_location,
)
from app.services.ml_predictor import get_active_ml_model, predict_energy_ml
from app.services.routing_service import RouteCache, clear_route_cache, plan_ev_routes
from app.services.station_finder import (
    evaluate_station_compatibility,
    find_stations_and_stops_along_route,
    haversine_km,
    normalize_connector_type,
    point_to_polyline_distance_km,
    polyline_cumulative_distances_km,
    search_stations,
)

__all__ = [
    "CATEGORY_PHYSICS_BASELINES",
    "GeocodeCache",
    "GeocodingUpstreamError",
    "NominatimRateLimiter",
    "RouteCache",
    "calculate_physics_energy",
    "clear_geocode_cache",
    "clear_route_cache",
    "estimate_battery_and_range",
    "evaluate_station_compatibility",
    "find_stations_and_stops_along_route",
    "geocode_india_location",
    "get_active_ml_model",
    "haversine_km",
    "normalize_connector_type",
    "plan_ev_routes",
    "point_to_polyline_distance_km",
    "polyline_cumulative_distances_km",
    "predict_energy_ml",
    "search_stations",
]
