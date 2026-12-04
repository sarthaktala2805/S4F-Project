"""Thread-safe TTL-cached and rate-limited OpenStreetMap Overpass POI service."""

from __future__ import annotations

from collections import OrderedDict
from collections.abc import Callable
import math
import threading
import time
from typing import Any

import httpx

from app.core.config import Settings, get_settings
from app.schemas.poi import ALL_POI_CATEGORIES, POICategory, POIItem, POIListResponse

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
OVERPASS_ATTRIBUTION = "© OpenStreetMap contributors (Overpass API)"
DEFAULT_USER_AGENT = "VoltPath/0.1.0 (+https://voltpath.local; contact@voltpath.local)"
MIN_OVERPASS_INTERVAL_SECONDS = 1.1
MAX_BBOX_SPAN_DEG = 0.65
DEFAULT_CACHE_TTL_SECONDS = 3600
DEFAULT_CACHE_MAX_ENTRIES = 256


class POIValidationError(Exception):
    """Raised when POI query parameters are invalid."""


class POIUpstreamError(Exception):
    """Raised when Overpass API fails or returns invalid data."""


_CATEGORY_FILTERS: dict[POICategory, list[str]] = {
    "hospital": ['["amenity"~"^(hospital|clinic|doctors)$"]'],
    "school": ['["amenity"~"^(school|college|university)$"]'],
    "restaurant": ['["amenity"~"^(restaurant|cafe|fast_food)$"]'],
    "hotel": ['["tourism"~"^(hotel|guest_house|hostel|motel)$"]'],
    "shopping": ['["shop"]', '["amenity"="marketplace"]'],
    "fuel": ['["amenity"="fuel"]'],
    "parking": ['["amenity"="parking"]'],
    "railway": ['["railway"~"^(station|halt)$"]'],
    "bus": ['["highway"="bus_stop"]', '["amenity"="bus_station"]'],
    "airport": ['["aeroway"~"^(aerodrome|terminal)$"]'],
    "police": ['["amenity"="police"]'],
    "bank_atm": ['["amenity"~"^(atm|bank)$"]'],
    "park_attraction": [
        '["leisure"="park"]',
        '["tourism"~"^(attraction|museum|monument|viewpoint)$"]',
    ],
}

_CATEGORY_LABELS: dict[POICategory, str] = {
    "hospital": "Hospital / Clinic",
    "school": "School / College",
    "restaurant": "Restaurant / Cafe",
    "hotel": "Hotel / Stay",
    "shopping": "Shop / Mall",
    "fuel": "Petrol Pump",
    "parking": "Parking",
    "railway": "Railway Station",
    "bus": "Bus Stop / Terminal",
    "airport": "Airport",
    "police": "Police Station",
    "bank_atm": "ATM / Bank",
    "park_attraction": "Park / Attraction",
}


class POICache:
    """Thread-safe TTL + LRU cache for Overpass POI responses."""

    def __init__(
        self,
        ttl_seconds: int = DEFAULT_CACHE_TTL_SECONDS,
        max_entries: int = DEFAULT_CACHE_MAX_ENTRIES,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries
        self._clock_fn = clock_fn
        self._entries: OrderedDict[str, tuple[float, list[POIItem]]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: str) -> list[POIItem] | None:
        now = float(self._clock_fn())
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            expires_at, items = entry
            if now >= expires_at:
                del self._entries[key]
                return None
            self._entries.move_to_end(key)
            return [item.model_copy() for item in items]

    def set(self, key: str, items: list[POIItem]) -> None:
        now = float(self._clock_fn())
        expires_at = now + self.ttl_seconds
        stored = [item.model_copy() for item in items]
        with self._lock:
            while len(self._entries) >= self.max_entries:
                self._entries.popitem(last=False)
            self._entries[key] = (expires_at, stored)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


_DEFAULT_POI_CACHE = POICache()
_RATE_LOCK = threading.Lock()
_LAST_CALL_TS = 0.0


def _acquire_overpass_slot(min_interval: float = MIN_OVERPASS_INTERVAL_SECONDS) -> None:
    global _LAST_CALL_TS
    with _RATE_LOCK:
        now = time.monotonic()
        elapsed = now - _LAST_CALL_TS
        if _LAST_CALL_TS > 0 and elapsed < min_interval:
            time.sleep(min_interval - elapsed)
        _LAST_CALL_TS = time.monotonic()


def _infer_category(tags: dict[str, Any], requested: tuple[POICategory, ...]) -> POICategory | None:
    amenity = str(tags.get("amenity", "")).lower()
    tourism = str(tags.get("tourism", "")).lower()
    railway = str(tags.get("railway", "")).lower()
    highway = str(tags.get("highway", "")).lower()
    aeroway = str(tags.get("aeroway", "")).lower()
    leisure = str(tags.get("leisure", "")).lower()

    candidate: POICategory | None = None
    if amenity in ("hospital", "clinic", "doctors"):
        candidate = "hospital"
    elif amenity in ("school", "college", "university"):
        candidate = "school"
    elif amenity in ("restaurant", "cafe", "fast_food"):
        candidate = "restaurant"
    elif tourism in ("hotel", "guest_house", "hostel", "motel"):
        candidate = "hotel"
    elif "shop" in tags or amenity == "marketplace":
        candidate = "shopping"
    elif amenity == "fuel":
        candidate = "fuel"
    elif amenity == "parking":
        candidate = "parking"
    elif railway in ("station", "halt"):
        candidate = "railway"
    elif highway == "bus_stop" or amenity == "bus_station":
        candidate = "bus"
    elif aeroway in ("aerodrome", "terminal"):
        candidate = "airport"
    elif amenity == "police":
        candidate = "police"
    elif amenity in ("atm", "bank"):
        candidate = "bank_atm"
    elif leisure == "park" or tourism in ("attraction", "museum", "monument", "viewpoint"):
        candidate = "park_attraction"

    if candidate and candidate in requested:
        return candidate
    return None


def _build_address(tags: dict[str, Any]) -> str | None:
    parts = [
        tags.get("addr:housenumber"),
        tags.get("addr:street"),
        tags.get("addr:suburb") or tags.get("addr:neighbourhood"),
        tags.get("addr:city") or tags.get("addr:town") or tags.get("addr:village"),
        tags.get("addr:state"),
    ]
    cleaned = [str(p).strip() for p in parts if p and str(p).strip()]
    return ", ".join(cleaned) if cleaned else None


def _parse_overpass_elements(
    elements: list[dict[str, Any]],
    requested: tuple[POICategory, ...],
    limit: int,
) -> list[POIItem]:
    items: list[POIItem] = []
    seen_ids: set[str] = set()
    for el in elements:
        tags = el.get("tags")
        if not isinstance(tags, dict):
            continue
        category = _infer_category(tags, requested)
        if category is None:
            continue

        lat_val = el.get("lat")
        lon_val = el.get("lon")
        if (lat_val is None or lon_val is None) and isinstance(el.get("center"), dict):
            lat_val = el["center"].get("lat")
            lon_val = el["center"].get("lon")

        try:
            lat = float(lat_val)
            lon = float(lon_val)
        except (TypeError, ValueError):
            continue

        if not (math.isfinite(lat) and math.isfinite(lon) and -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            continue

        osm_type = str(el.get("type", "node"))
        osm_id_raw = el.get("id")
        osm_id = int(osm_id_raw) if isinstance(osm_id_raw, int) else None
        uid = f"{osm_type}:{osm_id_raw}:{category}"
        if uid in seen_ids:
            continue
        seen_ids.add(uid)

        raw_name = tags.get("name") or tags.get("name:en") or tags.get("brand") or tags.get("operator")
        name = str(raw_name).strip() if raw_name and str(raw_name).strip() else f"Unnamed {_CATEGORY_LABELS[category]}"

        items.append(
            POIItem(
                id=uid,
                name=name,
                category=category,
                lat=lat,
                lon=lon,
                address=_build_address(tags),
                operator=str(tags["operator"]).strip() if tags.get("operator") else None,
                phone=str(tags.get("phone") or tags.get("contact:phone") or "").strip() or None,
                website=str(tags.get("website") or tags.get("contact:website") or "").strip() or None,
                opening_hours=str(tags["opening_hours"]).strip() if tags.get("opening_hours") else None,
                osm_type=osm_type,
                osm_id=osm_id,
            )
        )
        if len(items) >= limit:
            break

    return items


def fetch_pois_in_bbox(
    *,
    bbox: str,
    categories: list[str] | None = None,
    limit: int = 120,
    cache: POICache | None = None,
    transport: httpx.BaseTransport | None = None,
    settings: Settings | None = None,
) -> POIListResponse:
    """Fetch OpenStreetMap POIs inside a viewport bbox using Overpass API with caching."""
    parts = [p.strip() for p in bbox.split(",")]
    if len(parts) != 4:
        raise POIValidationError("bbox must be 'min_lon,min_lat,max_lon,max_lat'.")

    try:
        min_lon, min_lat, max_lon, max_lat = (float(p) for p in parts)
    except ValueError as exc:
        raise POIValidationError("bbox coordinates must be valid numbers.") from exc

    if min_lon >= max_lon or min_lat >= max_lat:
        raise POIValidationError("bbox min coordinates must be smaller than max coordinates.")

    if (max_lon - min_lon) > MAX_BBOX_SPAN_DEG or (max_lat - min_lat) > MAX_BBOX_SPAN_DEG:
        return POIListResponse(
            items=[],
            total=0,
            cached=False,
            zoom_required=True,
            notice="Zoom in to town/city level (z12+) to load detailed OpenStreetMap POIs.",
            attribution=OVERPASS_ATTRIBUTION,
        )

    requested_cats: list[POICategory] = []
    if categories:
        for cat in categories:
            c = cat.strip().lower()
            if c in ALL_POI_CATEGORIES and c not in requested_cats:
                requested_cats.append(c)  # type: ignore[arg-type]
    if not requested_cats:
        requested_cats = ["hospital", "fuel", "railway", "bus", "parking"]

    requested_tuple = tuple(requested_cats)
    # Quantize bbox slightly to maximize cache reuse across small pans
    q_bbox = f"{min_lat:.3f},{min_lon:.3f},{max_lat:.3f},{max_lon:.3f}"
    cache_key = f"bbox:{q_bbox}:cats:{','.join(sorted(requested_tuple))}:lim:{limit}"

    resolved_cache = cache if cache is not None else _DEFAULT_POI_CACHE
    cached_items = resolved_cache.get(cache_key)
    if cached_items is not None:
        return POIListResponse(
            items=cached_items,
            total=len(cached_items),
            cached=True,
            zoom_required=False,
            notice=None if cached_items else "No mapped OpenStreetMap POIs found for selected categories in this area.",
            attribution=OVERPASS_ATTRIBUTION,
        )

    clauses: list[str] = []
    for cat in requested_tuple:
        for expr in _CATEGORY_FILTERS[cat]:
            clauses.append(f"nwr{expr}({min_lat:.5f},{min_lon:.5f},{max_lat:.5f},{max_lon:.5f});")

    overpass_query = f"[out:json][timeout:12];({''.join(clauses)});out center {min(limit * 2, 300)};"

    resolved_settings = settings or get_settings()
    user_agent = resolved_settings.HTTP_USER_AGENT.strip() or DEFAULT_USER_AGENT
    if transport is None:
        _acquire_overpass_slot()

    overpass_endpoints = (
        [OVERPASS_URL]
        if transport is not None
        else [
            OVERPASS_URL,
            "https://overpass.kumi.systems/api/interpreter",
            "https://overpass.private.coffee/api/interpreter",
        ]
    )

    payload: dict[str, Any] | None = None
    last_error_note = "Live Overpass POI upstream is temporarily unavailable."

    try:
        with httpx.Client(timeout=httpx.Timeout(10.0), transport=transport) as client:
            for endpoint in overpass_endpoints:
                try:
                    resp = client.post(
                        endpoint,
                        data={"data": overpass_query},
                        headers={"User-Agent": user_agent, "Accept": "application/json"},
                    )
                    if resp.status_code >= 400:
                        last_error_note = f"Overpass returned HTTP {resp.status_code}; vector map labels and VoltPath EV stations remain active."
                        continue
                    candidate = resp.json()
                    if isinstance(candidate, dict) and isinstance(candidate.get("elements"), list):
                        payload = candidate
                        break
                except (httpx.HTTPError, ValueError):
                    last_error_note = "Overpass mirror returned non-JSON or timed out; vector map labels and VoltPath EV stations remain active."
                    continue
    except httpx.HTTPError:
        payload = None

    if payload is None:
        return POIListResponse(
            items=[],
            total=0,
            cached=False,
            zoom_required=False,
            notice=last_error_note,
            attribution=OVERPASS_ATTRIBUTION,
        )

    elements = payload.get("elements", [])
    if not isinstance(elements, list):
        elements = []

    items = _parse_overpass_elements(elements, requested_tuple, limit=limit)
    resolved_cache.set(cache_key, items)

    return POIListResponse(
        items=items,
        total=len(items),
        cached=False,
        zoom_required=False,
        notice=None if items else "No mapped OpenStreetMap POIs found for selected categories in this area.",
        attribution=OVERPASS_ATTRIBUTION,
    )
