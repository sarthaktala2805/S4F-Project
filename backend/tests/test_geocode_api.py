"""Offline unit and FastAPI integration tests for cached, rate-limited /api/v1/geocode."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient
import httpx
import pytest

from app.core.config import Settings, get_settings
from app.main import app
from app.services import geocoding_service
from app.services.geocoding_service import (
    NOMINATIM_ATTRIBUTION,
    GeocodeCache,
    NominatimRateLimiter,
    clear_geocode_cache,
    geocode_india_location,
    reset_nominatim_rate_limiter,
)


@pytest.fixture(autouse=True)
def _clean_geocode_state():
    """Ensure every test starts and ends with empty geocode cache, reset rate limiter, and fresh settings."""
    clear_geocode_cache()
    reset_nominatim_rate_limiter()
    get_settings.cache_clear()
    yield
    clear_geocode_cache()
    reset_nominatim_rate_limiter()
    get_settings.cache_clear()


def _install_mock_nominatim_transport(
    monkeypatch: pytest.MonkeyPatch,
    handler,
) -> httpx.MockTransport:
    """Route all endpoint Nominatim requests through httpx.MockTransport without network access."""
    mock_transport = httpx.MockTransport(handler)

    def _mock_client_builder(
        settings: Settings,
        transport: httpx.BaseTransport | None = None,
    ) -> httpx.Client:
        return httpx.Client(
            timeout=settings.HTTP_TIMEOUT_SECONDS,
            transport=transport or mock_transport,
        )

    monkeypatch.setattr(geocoding_service, "build_nominatim_client", _mock_client_builder)
    return mock_transport


def test_geocode_endpoint_caches_india_results_and_enforces_user_agent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen_requests: list[httpx.Request] = []

    def _nominatim_handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append(request)
        assert "VoltPath" in request.headers.get("User-Agent", "")
        assert request.url.path.endswith("/search")
        assert request.url.params.get("q") == "Bengaluru"
        assert request.url.params.get("countrycodes") == "in"
        assert request.url.params.get("format") == "jsonv2"
        assert request.url.params.get("addressdetails") == "1"
        assert request.url.params.get("limit") == "5"
        return httpx.Response(
            200,
            json=[
                {
                    "place_id": 100421,
                    "lat": "12.9715987",
                    "lon": "77.5945627",
                    "display_name": "Bengaluru, Bengaluru Urban, Karnataka, India",
                    "addresstype": "city",
                    "address": {
                        "city": "Bengaluru",
                        "state": "Karnataka",
                        "country": "India",
                        "country_code": "in",
                    },
                }
            ],
        )

    _install_mock_nominatim_transport(monkeypatch, _nominatim_handler)

    with TestClient(app) as client:
        first_res = client.get("/api/v1/geocode", params={"q": "Bengaluru"})
        assert first_res.status_code == 200, first_res.text
        first_body = first_res.json()

        assert first_body["query"] == "Bengaluru"
        assert first_body["countrycodes"] == "in"
        assert first_body["cached"] is False
        assert first_body["attribution"] == NOMINATIM_ATTRIBUTION
        assert len(first_body["results"]) == 1
        item = first_body["results"][0]
        assert item["place_id"] == "100421"
        assert item["display_name"] == "Bengaluru, Bengaluru Urban, Karnataka, India"
        assert item["lat"] == pytest.approx(12.9715987)
        assert item["lon"] == pytest.approx(77.5945627)
        assert item["location_type"] == "city"
        assert item["city"] == "Bengaluru"
        assert item["state"] == "Karnataka"
        assert item["country"] == "India"
        assert len(seen_requests) == 1

        # Case-insensitive & whitespace-padded repeat must hit cache without upstream HTTP call
        second_res = client.get("/api/v1/geocode", params={"q": " bengaluru "})
        assert second_res.status_code == 200, second_res.text
        second_body = second_res.json()

        assert second_body["cached"] is True
        assert second_body["attribution"] == NOMINATIM_ATTRIBUTION
        assert second_body["results"] == first_body["results"]
        assert len(seen_requests) == 1


def test_nominatim_rate_limiter_enforces_spacing_without_real_sleep() -> None:
    synthetic_now = [100.0]
    recorded_sleeps: list[float] = []

    def _clock() -> float:
        return synthetic_now[0]

    def _sleep_spy(seconds: float) -> None:
        recorded_sleeps.append(seconds)
        synthetic_now[0] += seconds

    limiter = NominatimRateLimiter(
        min_interval_seconds=1.05,
        clock_fn=_clock,
        sleep_fn=_sleep_spy,
    )
    cache = GeocodeCache(ttl_seconds=3600, clock_fn=_clock)
    call_timestamps: list[float] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        call_timestamps.append(synthetic_now[0])
        query = request.url.params.get("q", "")
        return httpx.Response(
            200,
            json=[
                {
                    "place_id": "2001" if query == "Bengaluru" else "2002",
                    "lat": "12.9716" if query == "Bengaluru" else "19.0760",
                    "lon": "77.5946" if query == "Bengaluru" else "72.8777",
                    "display_name": f"{query}, India",
                    "type": "city",
                    "address": {
                        "town" if query == "Mumbai" else "city": query,
                        "country": "India",
                    },
                }
            ],
        )

    transport = httpx.MockTransport(_handler)
    settings = Settings(GEOCODE_MIN_INTERVAL_SECONDS=1.05)

    # Query 1 at t=100.0s (uncached -> no sleep)
    res1 = geocode_india_location(
        "Bengaluru",
        cache=cache,
        rate_limiter=limiter,
        transport=transport,
        settings=settings,
    )
    assert res1.cached is False
    assert recorded_sleeps == []

    # Query 2 arrives 0.2s later (t=100.2s) -> must sleep >= 0.85s to preserve >= 1.05s interval
    synthetic_now[0] += 0.2
    res2 = geocode_india_location(
        "Mumbai",
        cache=cache,
        rate_limiter=limiter,
        transport=transport,
        settings=settings,
    )
    assert res2.cached is False
    assert len(recorded_sleeps) == 1
    assert recorded_sleeps[0] == pytest.approx(0.85)
    assert call_timestamps[1] - call_timestamps[0] >= 1.05 - 1e-9

    # Cache hit on Mumbai immediately afterward must NOT trigger rate-limiter sleep or HTTP call
    synthetic_now[0] += 0.05
    res2_cached = geocode_india_location(
        "  mumbai ",
        cache=cache,
        rate_limiter=limiter,
        transport=transport,
        settings=settings,
    )
    assert res2_cached.cached is True
    assert len(recorded_sleeps) == 1
    assert len(call_timestamps) == 2


def test_rate_limiter_never_allows_interval_below_1_05s() -> None:
    synthetic_now = [50.0]
    sleeps: list[float] = []

    def _sleep(seconds: float) -> None:
        sleeps.append(seconds)
        synthetic_now[0] += seconds

    limiter = NominatimRateLimiter(
        min_interval_seconds=0.25,
        clock_fn=lambda: synthetic_now[0],
        sleep_fn=_sleep,
    )
    assert limiter.acquire() == 0.0
    synthetic_now[0] += 0.1
    slept = limiter.acquire()
    assert slept == pytest.approx(0.95)
    assert sleeps == [pytest.approx(0.95)]


def test_geocode_cache_expires_entries_after_ttl() -> None:
    synthetic_now = [1000.0]
    cache = GeocodeCache(ttl_seconds=60, max_entries=2, clock_fn=lambda: synthetic_now[0])
    limiter = NominatimRateLimiter(
        min_interval_seconds=1.05,
        clock_fn=lambda: synthetic_now[0],
        sleep_fn=lambda s: synthetic_now.__setitem__(0, synthetic_now[0] + s),
    )

    call_count = 0

    def _handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(
            200,
            json=[
                {
                    "place_id": str(call_count),
                    "lat": "28.6139",
                    "lon": "77.2090",
                    "display_name": "New Delhi, Delhi, India",
                    "addresstype": "city",
                    "address": {"city": "New Delhi", "state": "Delhi", "country": "India"},
                }
            ],
        )

    transport = httpx.MockTransport(_handler)

    first = geocode_india_location("New Delhi", cache=cache, rate_limiter=limiter, transport=transport)
    assert first.cached is False
    assert call_count == 1

    synthetic_now[0] += 61.0
    expired = geocode_india_location("New Delhi", cache=cache, rate_limiter=limiter, transport=transport)
    assert expired.cached is False
    assert call_count == 2


def test_geocode_validation_and_upstream_error_handling(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    upstream_status = {"code": 429}

    def _failing_then_ok_handler(request: httpx.Request) -> httpx.Response:
        if upstream_status["code"] >= 400:
            return httpx.Response(upstream_status["code"], json={"error": "rate limited"})
        return httpx.Response(
            200,
            json=[
                {
                    "place_id": 777,
                    "lat": "18.5204",
                    "lon": "73.8567",
                    "display_name": "Pune, Maharashtra, India",
                    "addresstype": "city",
                    "address": {"village": "Pune", "state": "Maharashtra", "country": "India"},
                }
            ],
        )

    _install_mock_nominatim_transport(monkeypatch, _failing_then_ok_handler)

    with TestClient(app) as client:
        blank_res = client.get("/api/v1/geocode", params={"q": "   "})
        assert blank_res.status_code == 422

        short_res = client.get("/api/v1/geocode", params={"q": "a"})
        assert short_res.status_code == 422

        blank_cc_res = client.get("/api/v1/geocode", params={"q": "Pune", "countrycodes": "   "})
        assert blank_cc_res.status_code == 422

        rate_limited_res = client.get("/api/v1/geocode", params={"q": "Pune"})
        assert rate_limited_res.status_code == 502
        assert "429" in rate_limited_res.json()["detail"]

        upstream_status["code"] = 503
        reset_nominatim_rate_limiter()
        unavailable_res = client.get("/api/v1/geocode", params={"q": "Pune"})
        assert unavailable_res.status_code == 502
        assert "503" in unavailable_res.json()["detail"]

        # Upstream errors must NOT be cached: subsequent healthy response succeeds cleanly.
        upstream_status["code"] = 200
        reset_nominatim_rate_limiter()
        recovered_res = client.get("/api/v1/geocode", params={"q": "Pune"})
        assert recovered_res.status_code == 200
        assert recovered_res.json()["cached"] is False
        assert recovered_res.json()["results"][0]["city"] == "Pune"


def test_geocode_upstream_network_error_returns_502(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _connect_error_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("DNS lookup disabled in offline test", request=request)

    _install_mock_nominatim_transport(monkeypatch, _connect_error_handler)

    with TestClient(app) as client:
        res = client.get("/api/v1/geocode", params={"q": "Kochi"})
        assert res.status_code == 502
        assert "network/transport error" in res.json()["detail"]


def test_geocode_endpoint_registered_in_openapi_with_voltpath_branding() -> None:
    schema = app.openapi()
    assert "/api/v1/geocode" in schema["paths"]
    assert "/api/v1/geocode/reverse" in schema["paths"]
    assert "VoltPath AI" not in json.dumps(schema)


def test_reverse_geocode_endpoint_caches_and_returns_attribution(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = 0

    def _reverse_handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        assert "/reverse" in request.url.path
        return httpx.Response(
            200,
            json={
                "place_id": "99001",
                "lat": "12.9716",
                "lon": "77.5946",
                "display_name": "MG Road, Bengaluru, Karnataka, India",
                "addresstype": "road",
                "address": {
                    "city": "Bengaluru",
                    "state": "Karnataka",
                    "country": "India",
                },
            },
        )

    _install_mock_nominatim_transport(monkeypatch, _reverse_handler)

    with TestClient(app) as client:
        res1 = client.get("/api/v1/geocode/reverse", params={"lat": 12.9716, "lon": 77.5946})
        assert res1.status_code == 200
        body1 = res1.json()
        assert body1["cached"] is False
        assert "OpenStreetMap" in body1["attribution"]
        assert body1["results"][0]["display_name"] == "MG Road, Bengaluru, Karnataka, India"

        res2 = client.get("/api/v1/geocode/reverse", params={"lat": 12.9716, "lon": 77.5946})
        assert res2.status_code == 200
        assert res2.json()["cached"] is True
        assert calls == 1
