"""Decoupled routing provider abstractions and OSRM / OpenRouteService clients."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
import math
from typing import Any

import httpx

from app.schemas.geojson import Coordinate
from app.schemas.routing import ElevationPoint, RoutingProviderName

EARTH_RADIUS_KM = 6371.0088
MAX_ELEVATION_PROFILE_POINTS = 200
DEFAULT_HTTP_USER_AGENT = "VoltPath/0.1.0 (+https://voltpath.local; contact@voltpath.local)"


class RoutingError(Exception):
    """Base exception for backend routing failures."""


class RoutingProviderConfigError(RoutingError):
    """Raised when a routing provider lacks required configuration (such as an API key)."""


class RoutingUpstreamError(RoutingError):
    """Raised when an upstream routing service fails, times out, or returns invalid payloads."""


class NoRouteFoundError(RoutingError):
    """Raised when no drivable route can be found for the requested coordinates."""


@dataclass(frozen=True)
class RawRouteCandidate:
    """Provider-agnostic normalized route geometry, metrics, and optional elevation telemetry."""

    coordinates: list[list[float]]
    distance_km: float
    duration_min: float
    elevation_available: bool
    elevation_gain_m: float | None
    elevation_loss_m: float | None
    elevation_profile: list[ElevationPoint] | None
    elevation_disclosure: str | None


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle WGS84 distance in kilometers between two lat/lon points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * (math.sin(d_lambda / 2.0) ** 2)
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_KM * c


def _downsample_elevation_profile(points: list[ElevationPoint]) -> list[ElevationPoint]:
    """Downsample an elevation profile to at most 200 points while preserving start and end."""
    if len(points) <= MAX_ELEVATION_PROFILE_POINTS:
        return points

    last_index = len(points) - 1
    sampled_indices = sorted(
        {
            round(i * last_index / (MAX_ELEVATION_PROFILE_POINTS - 1))
            for i in range(MAX_ELEVATION_PROFILE_POINTS)
        }
    )
    return [points[idx] for idx in sampled_indices]


def _extract_2d_coordinates(raw_coords: Any, provider_label: str) -> list[list[float]]:
    """Validate and normalize GeoJSON LineString coordinates to 2D [lon, lat] pairs."""
    if not isinstance(raw_coords, list) or len(raw_coords) < 2:
        raise RoutingUpstreamError(
            f"{provider_label} returned a LineString geometry with fewer than 2 coordinates."
        )

    coords_2d: list[list[float]] = []
    for pt in raw_coords:
        if not isinstance(pt, (list, tuple)) or len(pt) < 2:
            raise RoutingUpstreamError(
                f"{provider_label} returned an invalid LineString vertex: {pt!r}."
            )
        try:
            lon = float(pt[0])
            lat = float(pt[1])
        except (TypeError, ValueError) as exc:
            raise RoutingUpstreamError(
                f"{provider_label} returned non-numeric LineString coordinates."
            ) from exc
        if not (math.isfinite(lon) and math.isfinite(lat)):
            raise RoutingUpstreamError(
                f"{provider_label} returned non-finite LineString coordinates."
            )
        if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
            raise RoutingUpstreamError(
                f"{provider_label} returned out-of-range WGS84 coordinates."
            )
        coords_2d.append([lon, lat])
    return coords_2d


def _execute_http_request(
    *,
    method: str,
    url: str,
    headers: dict[str, str],
    timeout_seconds: float,
    transport: httpx.BaseTransport | None = None,
    http_client: httpx.Client | None = None,
    params: dict[str, str] | None = None,
    json_body: dict[str, Any] | None = None,
    provider_label: str,
) -> httpx.Response:
    """Execute a synchronous httpx request using an injected client/transport or a short-lived client."""
    try:
        if http_client is not None:
            return http_client.request(
                method,
                url,
                params=params,
                json=json_body,
                headers=headers,
            )
        with httpx.Client(timeout=timeout_seconds, transport=transport) as client:
            return client.request(
                method,
                url,
                params=params,
                json=json_body,
                headers=headers,
            )
    except httpx.HTTPError as exc:
        raise RoutingUpstreamError(
            f"{provider_label} request failed due to network/transport error: {exc}"
        ) from exc


class RoutingProvider(ABC):
    """Abstract routing backend decoupled from frontend map and 3D rendering."""

    @property
    @abstractmethod
    def provider_name(self) -> RoutingProviderName:
        """Canonical identifier for this routing provider."""

    @property
    @abstractmethod
    def supports_elevation(self) -> bool:
        """Whether this provider supplies terrain elevation profiles."""

    @property
    @abstractmethod
    def attribution(self) -> str:
        """Required data/service attribution notice."""

    @abstractmethod
    def fetch_routes(
        self,
        coordinates: list[Coordinate],
        *,
        request_alternatives: bool = True,
    ) -> list[RawRouteCandidate]:
        """Fetch raw route candidates for ordered [origin, ..., destination] coordinates."""


class OSRMProvider(RoutingProvider):
    """OSRM HTTP API provider for development/self-hosted OSM driving routes."""

    def __init__(
        self,
        *,
        base_url: str = "https://router.project-osrm.org",
        user_agent: str = DEFAULT_HTTP_USER_AGENT,
        timeout_seconds: float = 15.0,
        transport: httpx.BaseTransport | None = None,
        http_client: httpx.Client | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.user_agent = user_agent.strip() or DEFAULT_HTTP_USER_AGENT
        self.timeout_seconds = timeout_seconds
        self._transport = transport
        self._http_client = http_client

    @property
    def provider_name(self) -> RoutingProviderName:
        return "osrm"

    @property
    def supports_elevation(self) -> bool:
        return False

    @property
    def attribution(self) -> str:
        return "© OpenStreetMap contributors; routed via OSRM"

    def fetch_routes(
        self,
        coordinates: list[Coordinate],
        *,
        request_alternatives: bool = True,
    ) -> list[RawRouteCandidate]:
        if len(coordinates) < 2:
            raise NoRouteFoundError("At least an origin and destination coordinate are required.")

        coord_path = ";".join(f"{coord.lon},{coord.lat}" for coord in coordinates)
        url = f"{self.base_url}/route/v1/driving/{coord_path}"
        params = {
            "overview": "full",
            "geometries": "geojson",
            "alternatives": "true" if (request_alternatives and len(coordinates) == 2) else "false",
            "steps": "false",
        }
        headers = {
            "User-Agent": self.user_agent,
            "Accept": "application/json",
        }

        response = _execute_http_request(
            method="GET",
            url=url,
            params=params,
            headers=headers,
            timeout_seconds=self.timeout_seconds,
            transport=self._transport,
            http_client=self._http_client,
            provider_label="OSRM",
        )

        if response.status_code >= 500:
            raise RoutingUpstreamError(
                f"OSRM upstream returned HTTP {response.status_code}."
            )

        try:
            payload = response.json()
        except ValueError as exc:
            raise RoutingUpstreamError("OSRM upstream returned non-JSON response.") from exc

        if not isinstance(payload, dict):
            raise RoutingUpstreamError("OSRM upstream returned unexpected payload format.")

        code = payload.get("code")
        if code in {"NoRoute", "NoSegment"}:
            message = payload.get("message") or "OSRM could not find a drivable route."
            raise NoRouteFoundError(str(message))

        if response.status_code >= 400:
            message = payload.get("message") or f"OSRM returned HTTP {response.status_code}."
            raise RoutingUpstreamError(str(message))

        if code != "Ok":
            message = payload.get("message") or f"OSRM returned status code {code!r}."
            raise RoutingUpstreamError(str(message))

        raw_routes = payload.get("routes")
        if not isinstance(raw_routes, list) or not raw_routes:
            raise NoRouteFoundError("OSRM returned zero route candidates.")

        disclosure = (
            "OSRM does not provide terrain elevation profiles; physics energy estimates "
            "assume flat 0 m elevation change unless routed via an elevation-capable provider."
        )
        candidates: list[RawRouteCandidate] = []
        for route in raw_routes:
            if not isinstance(route, dict):
                continue
            geometry = route.get("geometry")
            if not isinstance(geometry, dict) or geometry.get("type") != "LineString":
                raise RoutingUpstreamError("OSRM route geometry is missing a GeoJSON LineString.")

            coords_2d = _extract_2d_coordinates(geometry.get("coordinates"), "OSRM")
            try:
                distance_m = float(route["distance"])
                duration_s = float(route["duration"])
            except (KeyError, TypeError, ValueError) as exc:
                raise RoutingUpstreamError("OSRM route entry is missing distance or duration.") from exc

            if not (math.isfinite(distance_m) and math.isfinite(duration_s)) or duration_s < 0.0:
                raise RoutingUpstreamError("OSRM returned invalid route distance or duration.")

            distance_km = distance_m / 1000.0
            if distance_km <= 0.0:
                continue

            duration_min = duration_s / 60.0
            candidates.append(
                RawRouteCandidate(
                    coordinates=coords_2d,
                    distance_km=distance_km,
                    duration_min=duration_min,
                    elevation_available=False,
                    elevation_gain_m=None,
                    elevation_loss_m=None,
                    elevation_profile=None,
                    elevation_disclosure=disclosure,
                )
            )

        if not candidates:
            raise NoRouteFoundError("Origin and destination resolved to a zero-distance route.")
        return candidates


class OpenRouteServiceProvider(RoutingProvider):
    """OpenRouteService Directions GeoJSON API provider with 3D elevation extraction."""

    def __init__(
        self,
        *,
        api_key: str | None,
        base_url: str = "https://api.openrouteservice.org",
        user_agent: str = DEFAULT_HTTP_USER_AGENT,
        timeout_seconds: float = 15.0,
        transport: httpx.BaseTransport | None = None,
        http_client: httpx.Client | None = None,
    ) -> None:
        if api_key is None or not api_key.strip():
            raise RoutingProviderConfigError(
                "OpenRouteService requires ORS_API_KEY to be configured; refusing to fabricate routes."
            )
        self.api_key = api_key.strip()
        self.base_url = base_url.rstrip("/")
        self.user_agent = user_agent.strip() or DEFAULT_HTTP_USER_AGENT
        self.timeout_seconds = timeout_seconds
        self._transport = transport
        self._http_client = http_client

    @property
    def provider_name(self) -> RoutingProviderName:
        return "openrouteservice"

    @property
    def supports_elevation(self) -> bool:
        return True

    @property
    def attribution(self) -> str:
        return "© OpenStreetMap contributors; routed via OpenRouteService"

    def fetch_routes(
        self,
        coordinates: list[Coordinate],
        *,
        request_alternatives: bool = True,
    ) -> list[RawRouteCandidate]:
        if not self.api_key:
            raise RoutingProviderConfigError(
                "OpenRouteService requires ORS_API_KEY to be configured; refusing to fabricate routes."
            )
        if len(coordinates) < 2:
            raise NoRouteFoundError("At least an origin and destination coordinate are required.")

        url = f"{self.base_url}/v2/directions/driving-car/geojson"
        headers = {
            "Authorization": self.api_key,
            "User-Agent": self.user_agent,
            "Content-Type": "application/json",
            "Accept": "application/json, application/geo+json",
        }
        body: dict[str, Any] = {
            "coordinates": [[coord.lon, coord.lat] for coord in coordinates],
            "elevation": True,
            "instructions": False,
        }
        if request_alternatives and len(coordinates) == 2:
            body["alternative_routes"] = {
                "target_count": 3,
                "weight_factor": 1.4,
                "share_factor": 0.6,
            }

        response = _execute_http_request(
            method="POST",
            url=url,
            headers=headers,
            json_body=body,
            timeout_seconds=self.timeout_seconds,
            transport=self._transport,
            http_client=self._http_client,
            provider_label="OpenRouteService",
        )

        if response.status_code >= 500:
            raise RoutingUpstreamError(
                f"OpenRouteService upstream returned HTTP {response.status_code}."
            )

        try:
            payload = response.json()
        except ValueError as exc:
            raise RoutingUpstreamError(
                "OpenRouteService upstream returned non-JSON response."
            ) from exc

        if not isinstance(payload, dict):
            raise RoutingUpstreamError(
                "OpenRouteService upstream returned unexpected payload format."
            )

        if "error" in payload:
            error_obj = payload["error"]
            if isinstance(error_obj, dict):
                err_code = error_obj.get("code")
                err_msg = str(error_obj.get("message") or error_obj)
            else:
                err_code = None
                err_msg = str(error_obj)

            lower_msg = err_msg.lower()
            if err_code in {2009, 2010} or "could not be found" in lower_msg or "no route" in lower_msg:
                raise NoRouteFoundError(err_msg)
            raise RoutingUpstreamError(f"OpenRouteService error: {err_msg}")

        if response.status_code >= 400:
            raise RoutingUpstreamError(
                f"OpenRouteService returned HTTP {response.status_code}."
            )

        features = payload.get("features")
        if not isinstance(features, list) or not features:
            raise NoRouteFoundError("OpenRouteService returned zero route features.")

        candidates: list[RawRouteCandidate] = []
        for feature in features:
            if not isinstance(feature, dict):
                continue
            geometry = feature.get("geometry")
            if not isinstance(geometry, dict) or geometry.get("type") != "LineString":
                raise RoutingUpstreamError(
                    "OpenRouteService feature geometry is missing a GeoJSON LineString."
                )

            raw_coords = geometry.get("coordinates")
            coords_2d = _extract_2d_coordinates(raw_coords, "OpenRouteService")

            props = feature.get("properties")
            summary = props.get("summary") if isinstance(props, dict) else None
            if not isinstance(summary, dict):
                raise RoutingUpstreamError(
                    "OpenRouteService feature is missing properties.summary."
                )

            try:
                distance_m = float(summary["distance"])
                duration_s = float(summary["duration"])
            except (KeyError, TypeError, ValueError) as exc:
                raise RoutingUpstreamError(
                    "OpenRouteService feature summary is missing distance or duration."
                ) from exc

            if not (math.isfinite(distance_m) and math.isfinite(duration_s)) or duration_s < 0.0:
                raise RoutingUpstreamError(
                    "OpenRouteService returned invalid route distance or duration."
                )

            distance_km = distance_m / 1000.0
            if distance_km <= 0.0:
                continue
            duration_min = duration_s / 60.0

            elevation_values: list[float] = []
            has_all_elevations = True
            for pt in raw_coords:
                if len(pt) < 3 or pt[2] is None:
                    has_all_elevations = False
                    break
                try:
                    elev = float(pt[2])
                except (TypeError, ValueError):
                    has_all_elevations = False
                    break
                if not math.isfinite(elev):
                    has_all_elevations = False
                    break
                elevation_values.append(elev)

            if has_all_elevations and len(elevation_values) == len(coords_2d):
                cumulative_km = 0.0
                full_profile: list[ElevationPoint] = [
                    ElevationPoint(
                        distance_km=0.0,
                        elevation_m=round(elevation_values[0], 2),
                    )
                ]
                gain_m = 0.0
                loss_m = 0.0

                for idx in range(1, len(coords_2d)):
                    prev_lon, prev_lat = coords_2d[idx - 1]
                    cur_lon, cur_lat = coords_2d[idx]
                    cumulative_km += haversine_km(prev_lat, prev_lon, cur_lat, cur_lon)
                    delta_elev = elevation_values[idx] - elevation_values[idx - 1]
                    if delta_elev > 0.0:
                        gain_m += delta_elev
                    elif delta_elev < 0.0:
                        loss_m += -delta_elev

                    full_profile.append(
                        ElevationPoint(
                            distance_km=round(cumulative_km, 4),
                            elevation_m=round(elevation_values[idx], 2),
                        )
                    )

                elevation_available = True
                elevation_gain_m = round(gain_m, 2)
                elevation_loss_m = round(loss_m, 2)
                elevation_profile = _downsample_elevation_profile(full_profile)
                elevation_disclosure = None
            else:
                elevation_available = False
                elevation_gain_m = None
                elevation_loss_m = None
                elevation_profile = None
                elevation_disclosure = (
                    "OpenRouteService response omitted 3D elevation vertices; physics energy "
                    "estimates assume flat 0 m terrain grade."
                )

            candidates.append(
                RawRouteCandidate(
                    coordinates=coords_2d,
                    distance_km=distance_km,
                    duration_min=duration_min,
                    elevation_available=elevation_available,
                    elevation_gain_m=elevation_gain_m,
                    elevation_loss_m=elevation_loss_m,
                    elevation_profile=elevation_profile,
                    elevation_disclosure=elevation_disclosure,
                )
            )

        if not candidates:
            raise NoRouteFoundError("Origin and destination resolved to a zero-distance route.")
        return candidates
