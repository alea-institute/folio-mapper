"""Offline tests for the model pricing cache."""

from collections import deque
from types import SimpleNamespace

import httpx
import pytest

from app.services import pricing_service


class FakeAsyncClient:
    def __init__(self):
        self.responses = deque()
        self.requests = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        pass

    async def get(self, url):
        self.requests.append(url)
        return self.responses.popleft()


@pytest.fixture
def pricing_refresh(monkeypatch):
    client = FakeAsyncClient()
    clock = SimpleNamespace(now=1_000.0)
    monkeypatch.setattr(
        pricing_service, "httpx", SimpleNamespace(AsyncClient=lambda **_: client)
    )
    monkeypatch.setattr(pricing_service, "time", SimpleNamespace(time=lambda: clock.now))
    monkeypatch.setattr(pricing_service, "_cache", {})
    monkeypatch.setattr(pricing_service, "_cache_fetched_at", 0.0)
    return client, clock


def price_pair(input_cost, output_cost):
    return {"input_cost_per_token": input_cost, "output_cost_per_token": output_cost}


def response(*, status_code=200, **kwargs):
    return httpx.Response(
        status_code,
        request=httpx.Request("GET", pricing_service.LITELLM_PRICING_URL),
        **kwargs,
    )


@pytest.mark.asyncio
async def test_warm_cache_reuses_a_free_only_snapshot(pricing_refresh):
    client, clock = pricing_refresh
    client.responses.append(response(json={"provider/free": price_pair(0, 0)}))
    expected = ({"provider/free": 0.0, "free": 0.0}, clock.now)

    assert await pricing_service.fetch_pricing() == expected

    clock.now += pricing_service.CACHE_TTL_SECONDS - 1
    assert await pricing_service.fetch_pricing() == expected
    assert client.requests == [pricing_service.LITELLM_PRICING_URL]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad_response",
    [
        pytest.param(response(json=[]), id="array"),
        pytest.param(response(content=b"null"), id="null"),
        pytest.param(response(content=b"{broken"), id="invalid-json"),
        pytest.param(response(status_code=502), id="http-error"),
        pytest.param(response(json={}), id="empty-object"),
        pytest.param(response(json={"broken": price_pair("NaN", 0)}), id="unusable-object"),
    ],
)
async def test_bad_refresh_keeps_expired_snapshot_and_allows_retry(pricing_refresh, bad_response):
    client, clock = pricing_refresh
    client.responses.extend(
        [
            response(json={"old": price_pair(0.001, 0.001)}),
            bad_response,
            response(json={"new": price_pair(0.002, 0.002)}),
        ]
    )

    initial = ({"old": 1.0}, clock.now)
    assert await pricing_service.fetch_pricing() == initial

    clock.now += pricing_service.CACHE_TTL_SECONDS
    assert await pricing_service.fetch_pricing() == initial
    assert await pricing_service.fetch_pricing() == ({"new": 2.0}, clock.now)
    assert len(client.requests) == 3


@pytest.mark.asyncio
async def test_cold_unusable_catalog_has_no_fetch_timestamp(pricing_refresh):
    client, _ = pricing_refresh
    client.responses.append(response(json={"sample_spec": {"mode": "chat"}}))

    assert await pricing_service.fetch_pricing() == ({}, 0.0)


@pytest.mark.asyncio
async def test_refresh_keeps_valid_rows_in_a_mixed_catalog(pricing_refresh):
    client, clock = pricing_refresh
    client.responses.extend(
        [
            response(json={"old": price_pair(0.001, 0.001)}),
            response(
                json={
                    "provider/paid": price_pair("0.001", 0.002),
                    "provider/free": price_pair(0, 0),
                    "not-an-object": [],
                    "missing-output": {"input_cost_per_token": 0},
                    "nonnumeric": price_pair(0, "unavailable"),
                    "negative-input": price_pair(-0.001, 0.01),
                    "negative-output": price_pair(0.01, -0.001),
                    "infinite": price_pair(0, "Infinity"),
                    "nan": price_pair("NaN", 0),
                    "boolean": price_pair(False, False),
                    "conversion-overflow": price_pair(10**400, 0),
                    "estimate-overflow": price_pair(1e308, 1e308),
                }
            ),
        ]
    )
    assert await pricing_service.fetch_pricing() == ({"old": 1.0}, clock.now)

    clock.now += pricing_service.CACHE_TTL_SECONDS
    prices, fetched_at = await pricing_service.fetch_pricing()

    assert prices == pytest.approx(
        {"provider/paid": 1.2, "paid": 1.2, "provider/free": 0.0, "free": 0.0}
    )
    assert fetched_at == clock.now
