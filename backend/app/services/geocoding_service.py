"""Thread-safe TTL-cached and >=1 req/sec rate-limited Nominatim India geocoding service."""

from __future__ import annotations

from collections import OrderedDict
from collections.abc import Callable
import math
import threading
import time
from typing import Any

import httpx

from app.core.config import Settings, get_settings
from app.schemas.geocode import GeocodeResponse, GeocodeResult

NOMINATIM_ATTRIBUTION = "© OpenStreetMap contributors (Nominatim)"
DEFAULT_HTTP_USER_AGENT = "VoltPath/0.1.0 (+https://voltpath.local; contact@voltpath.local)"
MIN_NOMINATIM_INTERVAL_SECONDS = 1.05
DEFAULT_GEOCODE_CACHE_MAX_ENTRIES = 512

GeocodeCacheKey = tuple[str, int, str]


class GeocodingError(Exception):
    """Base exception for geocoding failures."""


class GeocodingValidationError(GeocodingError):
    """Raised when geocoding query parameters fail semantic validation."""


class GeocodingUpstreamError(GeocodingError):
    """Raised when Nominatim fails, rate-limits, times out, or returns invalid payloads."""


class GeocodeCache:
    """Thread-safe in-memory TTL + LRU cache for India geocoding results."""

    def __init__(
        self,
        ttl_seconds: int = 86400,
        max_entries: int = DEFAULT_GEOCODE_CACHE_MAX_ENTRIES,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries
        self._clock_fn = clock_fn
        self._entries: OrderedDict[GeocodeCacheKey, tuple[float, list[GeocodeResult]]] = (
            OrderedDict()
        )
        self._lock = threading.Lock()

    def get(self, key: GeocodeCacheKey) -> list[GeocodeResult] | None:
        """Return cached GeocodeResult list if present and unexpired, updating LRU order."""
        if self.ttl_seconds <= 0 or self.max_entries <= 0:
            return None

        now = float(self._clock_fn())
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None

            expires_at, results = entry
            if now >= expires_at:
                del self._entries[key]
                return None

            self._entries.move_to_end(key)
            return [item.model_copy() for item in results]

    def set(self, key: GeocodeCacheKey, results: list[GeocodeResult]) -> None:
        """Store GeocodeResult list with TTL expiration and LRU eviction."""
        if self.ttl_seconds <= 0 or self.max_entries <= 0:
            return

        now = float(self._clock_fn())
        expires_at = now + self.ttl_seconds
        stored = [item.model_copy() for item in results]
        with self._lock:
            expired_keys = [
                existing_key
                for existing_key, (entry_exp, _) in self._entries.items()
                if now >= entry_exp
            ]
            for expired_key in expired_keys:
                del self._entries[expired_key]

            if key in self._entries:
                self._entries[key] = (expires_at, stored)
                self._entries.move_to_end(key)
                return

            while len(self._entries) >= self.max_entries:
                self._entries.popitem(last=False)

            self._entries[key] = (expires_at, stored)

    def clear(self) -> None:
        """Remove all cached geocode entries."""
        with self._lock:
            self._entries.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)


class NominatimRateLimiter:
    """Thread-safe minimum-interval rate limiter enforcing >= 1 req/sec Nominatim policy."""

    def __init__(
        self,
        min_interval_seconds: float = MIN_NOMINATIM_INTERVAL_SECONDS,
        clock_fn: Callable[[], float] = time.monotonic,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.min_interval_seconds = max(
            MIN_NOMINATIM_INTERVAL_SECONDS,
            float(min_interval_seconds),
        )
        self._clock_fn = clock_fn
        self._sleep_fn = sleep_fn
        self._rate_lock = threading.Lock()
        self._last_request_ts: float | None = None

    def acquire(self, min_interval_seconds: float | None = None) -> float:
        """Block until at least min_interval seconds have elapsed since the previous upstream request."""
        interval = max(
            MIN_NOMINATIM_INTERVAL_SECONDS,
            self.min_interval_seconds,
            float(min_interval_seconds) if min_interval_seconds is not None else 0.0,
        )
        with self._rate_lock:
            now = float(self._clock_fn())
            slept_seconds = 0.0
            if self._last_request_ts is not None:
                elapsed = now - self._last_request_ts
                remaining = interval - elapsed
                if remaining > 0.0:
                    self._sleep_fn(remaining)
                    slept_seconds = remaining
                    if self._clock_fn is time.monotonic:
                        after_sleep = float(self._clock_fn())
                        now = max(after_sleep, now + remaining)
                    else:
                        now = now + remaining
            self._last_request_ts = now
            return slept_seconds

    def reset(self) -> None:
        """Reset recorded last request timestamp (intended for test isolation)."""
        with self._rate_lock:
            self._last_request_ts = None


_INITIAL_SETTINGS = get_settings()
_DEFAULT_GEOCODE_CACHE = GeocodeCache(
    ttl_seconds=_INITIAL_SETTINGS.GEOCODE_CACHE_TTL_SECONDS,
    max_entries=DEFAULT_GEOCODE_CACHE_MAX_ENTRIES,
)
_DEFAULT_RATE_LIMITER = NominatimRateLimiter(
    min_interval_seconds=_INITIAL_SETTINGS.GEOCODE_MIN_INTERVAL_SECONDS,
)


def clear_geocode_cache() -> None:
    """Clear the default module-level geocode cache."""
    _DEFAULT_GEOCODE_CACHE.clear()


def reset_nominatim_rate_limiter() -> None:
    """Reset the default module-level Nominatim rate limiter (for test isolation)."""
    _DEFAULT_RATE_LIMITER.reset()


def build_nominatim_client(
    settings: Settings,
    transport: httpx.BaseTransport | None = None,
) -> httpx.Client:
    """Instantiate a synchronous httpx.Client configured for Nominatim requests."""
    return httpx.Client(
        timeout=settings.HTTP_TIMEOUT_SECONDS,
        transport=transport,
    )


def _clean_optional_str(value: Any) -> str | None:
    if isinstance(value, str):
        stripped = value.strip()
        return stripped if stripped else None
    return None


def _parse_nominatim_results(raw_payload: Any, *, limit: int) -> list[GeocodeResult]:
    """Validate and normalize Nominatim jsonv2 search entries into GeocodeResult objects."""
    if isinstance(raw_payload, dict) and "error" in raw_payload:
        raise GeocodingUpstreamError(f"Nominatim error: {raw_payload['error']}")

    if not isinstance(raw_payload, list):
        raise GeocodingUpstreamError("Nominatim upstream returned unexpected payload format.")

    results: list[GeocodeResult] = []
    for item in raw_payload[:limit]:
        if not isinstance(item, dict):
            continue

        raw_place_id = item.get("place_id")
        display_name = _clean_optional_str(item.get("display_name"))
        if raw_place_id is None or display_name is None:
            raise GeocodingUpstreamError("Nominatim result entry is missing place_id or display_name.")

        try:
            lat = float(item["lat"])
            lon = float(item["lon"])
        except (KeyError, TypeError, ValueError) as exc:
            raise GeocodingUpstreamError("Nominatim result entry has invalid lat/lon.") from exc

        if not (math.isfinite(lat) and math.isfinite(lon)):
            raise GeocodingUpstreamError("Nominatim result entry contains non-finite coordinates.")
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            raise GeocodingUpstreamError("Nominatim result entry contains out-of-range WGS84 coordinates.")

        address = item.get("address") if isinstance(item.get("address"), dict) else {}
        location_type = (
            _clean_optional_str(item.get("addresstype"))
            or _clean_optional_str(item.get("type"))
            or _clean_optional_str(item.get("category"))
        )
        city = (
            _clean_optional_str(address.get("city"))
            or _clean_optional_str(address.get("town"))
            or _clean_optional_str(address.get("village"))
            or _clean_optional_str(address.get("municipality"))
        )
        state = _clean_optional_str(address.get("state"))
        country = _clean_optional_str(address.get("country"))

        results.append(
            GeocodeResult(
                place_id=str(raw_place_id),
                display_name=display_name,
                lat=lat,
                lon=lon,
                location_type=location_type,
                city=city,
                state=state,
                country=country,
            )
        )

    return results


def geocode_india_location(
    query: str,
    *,
    limit: int = 5,
    countrycodes: str = "in",
    cache: GeocodeCache | None = None,
    rate_limiter: NominatimRateLimiter | None = None,
    transport: httpx.BaseTransport | None = None,
    settings: Settings | None = None,
) -> GeocodeResponse:
    """Query Nominatim for India locations with TTL caching, >= 1.05s spacing, and OSM attribution."""
    clean_query = query.strip()
    if len(clean_query) < 2:
        raise GeocodingValidationError("Query must contain at least 2 non-whitespace characters.")

    clean_countrycodes = countrycodes.strip().lower()
    if len(clean_countrycodes) < 2:
        raise GeocodingValidationError("countrycodes must contain at least 2 non-whitespace characters.")

    if limit < 1 or limit > 10:
        raise GeocodingValidationError("limit must be between 1 and 10.")

    resolved_settings = settings or get_settings()
    resolved_cache = cache if cache is not None else _DEFAULT_GEOCODE_CACHE
    cache_key: GeocodeCacheKey = (clean_query.lower(), limit, clean_countrycodes)

    cached_results = resolved_cache.get(cache_key)
    if cached_results is not None:
        return GeocodeResponse(
            query=clean_query,
            countrycodes=clean_countrycodes,
            results=cached_results,
            cached=True,
            attribution=NOMINATIM_ATTRIBUTION,
        )

    resolved_limiter = rate_limiter if rate_limiter is not None else _DEFAULT_RATE_LIMITER
    resolved_limiter.acquire(min_interval_seconds=resolved_settings.GEOCODE_MIN_INTERVAL_SECONDS)

    user_agent = resolved_settings.HTTP_USER_AGENT.strip() or DEFAULT_HTTP_USER_AGENT
    url = f"{resolved_settings.NOMINATIM_BASE_URL.rstrip('/')}/search"
    params: dict[str, str | int] = {
        "q": clean_query,
        "format": "jsonv2",
        "addressdetails": 1,
        "limit": limit,
        "countrycodes": clean_countrycodes,
    }
    headers = {
        "User-Agent": user_agent,
        "Accept": "application/json",
    }

    try:
        with build_nominatim_client(resolved_settings, transport=transport) as client:
            response = client.get(url, params=params, headers=headers)
    except httpx.HTTPError as exc:
        raise GeocodingUpstreamError(
            f"Nominatim geocoding request failed due to network/transport error: {exc}"
        ) from exc

    if response.status_code >= 400:
        raise GeocodingUpstreamError(
            f"Nominatim upstream returned HTTP {response.status_code}."
        )

    try:
        raw_payload = response.json()
    except ValueError as exc:
        raise GeocodingUpstreamError("Nominatim upstream returned non-JSON response.") from exc

    results = _parse_nominatim_results(raw_payload, limit=limit)
    resolved_cache.set(cache_key, results)

    return GeocodeResponse(
        query=clean_query,
        countrycodes=clean_countrycodes,
        results=results,
        cached=False,
        attribution=NOMINATIM_ATTRIBUTION,
    )


def reverse_geocode_india_location(
    lat: float,
    lon: float,
    *,
    cache: GeocodeCache | None = None,
    rate_limiter: NominatimRateLimiter | None = None,
    transport: httpx.BaseTransport | None = None,
    settings: Settings | None = None,
) -> GeocodeResponse:
    """Reverse-geocode coordinates via Nominatim with TTL caching and >= 1.05s spacing."""
    if not math.isfinite(lat) or lat < -90.0 or lat > 90.0:
        raise GeocodingValidationError("lat must be a finite number between -90 and 90.")
    if not math.isfinite(lon) or lon < -180.0 or lon > 180.0:
        raise GeocodingValidationError("lon must be a finite number between -180 and 180.")

    rounded_lat = round(float(lat), 5)
    rounded_lon = round(float(lon), 5)
    query_label = f"{rounded_lat:.5f}, {rounded_lon:.5f}"

    resolved_settings = settings or get_settings()
    resolved_cache = cache if cache is not None else _DEFAULT_GEOCODE_CACHE
    cache_key: GeocodeCacheKey = (f"rev:{rounded_lat:.5f}:{rounded_lon:.5f}", 1, "in")

    cached_results = resolved_cache.get(cache_key)
    if cached_results is not None:
        return GeocodeResponse(
            query=query_label,
            countrycodes="in",
            results=cached_results,
            cached=True,
            attribution=NOMINATIM_ATTRIBUTION,
        )

    resolved_limiter = rate_limiter if rate_limiter is not None else _DEFAULT_RATE_LIMITER
    resolved_limiter.acquire(min_interval_seconds=resolved_settings.GEOCODE_MIN_INTERVAL_SECONDS)

    user_agent = resolved_settings.HTTP_USER_AGENT.strip() or DEFAULT_HTTP_USER_AGENT
    url = f"{resolved_settings.NOMINATIM_BASE_URL.rstrip('/')}/reverse"
    params: dict[str, str | int | float] = {
        "lat": rounded_lat,
        "lon": rounded_lon,
        "format": "jsonv2",
        "addressdetails": 1,
        "zoom": 16,
    }
    headers = {
        "User-Agent": user_agent,
        "Accept": "application/json",
    }

    try:
        with build_nominatim_client(resolved_settings, transport=transport) as client:
            response = client.get(url, params=params, headers=headers)
    except httpx.HTTPError as exc:
        raise GeocodingUpstreamError(
            f"Nominatim reverse geocoding request failed due to network/transport error: {exc}"
        ) from exc

    if response.status_code >= 400:
        raise GeocodingUpstreamError(
            f"Nominatim upstream returned HTTP {response.status_code}."
        )

    try:
        raw_payload = response.json()
    except ValueError as exc:
        raise GeocodingUpstreamError("Nominatim upstream returned non-JSON response.") from exc

    if isinstance(raw_payload, dict) and "error" in raw_payload:
        results: list[GeocodeResult] = []
    elif isinstance(raw_payload, dict):
        results = _parse_nominatim_results([raw_payload], limit=1)
    else:
        results = _parse_nominatim_results(raw_payload, limit=1)

    resolved_cache.set(cache_key, results)

    return GeocodeResponse(
        query=query_label,
        countrycodes="in",
        results=results,
        cached=False,
        attribution=NOMINATIM_ATTRIBUTION,
    )
