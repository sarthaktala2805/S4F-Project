"""Integration tests for cached, rate-limited Overpass POI discovery endpoints."""

from __future__ import annotations

from fastapi.testclient import TestClient
import httpx
import pytest

from app.main import app
from app.services import poi_service


def test_pois_requires_zoom_in_when_bbox_too_wide() -> None:
    with TestClient(app) as client:
        res = client.get("/api/v1/pois", params={"bbox": "70.0,20.0,78.0,25.0"})
        assert res.status_code == 200
        body = res.json()
        assert body["zoom_required"] is True
        assert body["items"] == []
        assert "Zoom in" in body["notice"]


def test_pois_fetches_and_caches_overpass_elements(monkeypatch: pytest.MonkeyPatch) -> None:
    poi_service._DEFAULT_POI_CACHE.clear()
    calls = 0

    def _handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(
            200,
            json={
                "elements": [
                    {
                        "type": "node",
                        "id": 1001,
                        "lat": 23.025,
                        "lon": 72.575,
                        "tags": {
                            "name": "Civil Hospital Ahmedabad",
                            "amenity": "hospital",
                            "addr:city": "Ahmedabad",
                            "phone": "+91-79-22683721",
                        },
                    },
                    {
                        "type": "way",
                        "id": 2002,
                        "center": {"lat": 23.030, "lon": 72.580},
                        "tags": {
                            "name": "IndianOil Fuel Pump",
                            "amenity": "fuel",
                            "operator": "IndianOil",
                        },
                    },
                ]
            },
        )

    transport = httpx.MockTransport(_handler)
    orig_fetch = poi_service.fetch_pois_in_bbox

    def _wrapped(**kwargs):
        kwargs["transport"] = transport
        return orig_fetch(**kwargs)

    monkeypatch.setattr(poi_service, "fetch_pois_in_bbox", _wrapped)

    with TestClient(app) as client:
        res1 = client.get(
            "/api/v1/pois",
            params={"bbox": "72.55,23.00,72.60,23.05", "categories": "hospital,fuel"},
        )
        assert res1.status_code == 200
        body1 = res1.json()
        assert body1["total"] == 2
        assert body1["cached"] is False
        assert body1["items"][0]["name"] == "Civil Hospital Ahmedabad"
        assert body1["items"][1]["category"] == "fuel"

        res2 = client.get(
            "/api/v1/pois",
            params={"bbox": "72.55,23.00,72.60,23.05", "categories": "hospital,fuel"},
        )
        assert res2.status_code == 200
        assert res2.json()["cached"] is True
        assert calls == 1
