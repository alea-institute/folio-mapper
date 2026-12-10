"""Exercise overlapping refresh requests without real threads or network calls."""

import asyncio
from collections.abc import Callable
from dataclasses import dataclass
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest

from app.models.llm_models import LLMProviderType, ModelInfo
from app.services.llm import model_refresh_service as svc

OPENAI = LLMProviderType.OPENAI
ACCOUNT_MODELS = [ModelInfo(id="account-model", name="Account model")]


@dataclass
class FakeJob:
    callback: Callable[[], None]
    started_jobs: list
    delay: int | None = None
    daemon: bool = False
    cancelled: bool = False

    def start(self):
        self.started_jobs.append(self)

    def cancel(self):
        self.cancelled = True

    def run(self):
        # A callback may already have escaped cancellation.
        self.callback()


@pytest.fixture
def jobs(monkeypatch):
    svc.reset_model_refresher()
    monkeypatch.setenv("MODEL_REFRESH_DISABLED", "false")
    monkeypatch.setenv("MODEL_REFRESH_INTERVAL", "60")
    monkeypatch.setenv("MODEL_REFRESH_ON_STARTUP", "true")
    timers = []
    threads = []
    monkeypatch.setattr(svc, "threading", SimpleNamespace(
        Timer=lambda delay, callback: FakeJob(callback, timers, delay=delay),
        Thread=lambda *, target, daemon: FakeJob(target, threads, daemon=daemon),
    ))

    async def inline_to_thread(callback):
        return callback()

    monkeypatch.setattr(svc, "asyncio", SimpleNamespace(
        run=asyncio.run, gather=asyncio.gather, to_thread=inline_to_thread,
    ))
    monkeypatch.setattr(svc, "_providers_with_env_keys", lambda: [OPENAI])
    provider = SimpleNamespace(list_models=AsyncMock(return_value=ACCOUNT_MODELS))
    monkeypatch.setattr(svc, "get_provider", Mock(return_value=provider))
    monkeypatch.setattr(svc, "fetch_aggregator_catalog", Mock(return_value={
        OPENAI: [ModelInfo(id="aggregator-model", name="Aggregator model")],
    }))

    yield SimpleNamespace(timers=timers, threads=threads, list_models=provider.list_models)
    svc.reset_model_refresher()


@pytest.mark.parametrize(("on_startup", "first_delay"), [("true", 15), ("false", 60)])
def test_repeated_start_keeps_one_schedule(jobs, monkeypatch, on_startup, first_delay):
    monkeypatch.setenv("MODEL_REFRESH_ON_STARTUP", on_startup)
    svc.start_model_refresher()
    svc.start_model_refresher()
    assert [timer.delay for timer in jobs.timers] == [first_delay]

    jobs.timers[0].run()
    jobs.list_models.assert_awaited_once()
    assert [timer.delay for timer in jobs.timers] == [first_delay, 60]


def test_manual_refresh_runs_once_without_starting_a_schedule(jobs):
    svc.trigger_model_refresh()
    assert len(jobs.threads) == 1

    jobs.threads[0].run()
    jobs.list_models.assert_awaited_once()
    assert jobs.timers == []


def test_manual_requests_coalesce_before_and_during_a_manual_sweep(jobs):
    async def click_during_refresh():
        svc.trigger_model_refresh()
        svc.trigger_model_refresh()
        return ACCOUNT_MODELS

    jobs.list_models.side_effect = click_during_refresh
    svc.trigger_model_refresh()
    svc.trigger_model_refresh()
    assert len(jobs.threads) == 1

    jobs.threads[0].run()
    assert len(jobs.threads) == 1
    jobs.list_models.assert_awaited_once()
    svc.trigger_model_refresh()
    assert len(jobs.threads) == 2


def test_manual_requests_during_periodic_sweep_do_not_queue_work(jobs):
    async def click_during_tick():
        svc.trigger_model_refresh()
        svc.trigger_model_refresh()
        return ACCOUNT_MODELS

    jobs.list_models.side_effect = click_during_tick
    svc.start_model_refresher()
    jobs.timers[0].run()

    assert jobs.threads == []
    jobs.list_models.assert_awaited_once()
    assert [timer.delay for timer in jobs.timers] == [15, 60]


def test_tick_during_reserved_manual_refresh_keeps_the_schedule(jobs):
    svc.start_model_refresher()
    svc.trigger_model_refresh()
    jobs.timers[0].run()

    jobs.list_models.assert_not_awaited()
    assert [timer.delay for timer in jobs.timers] == [15, 60]
    jobs.threads[0].run()
    jobs.timers[1].run()
    assert jobs.list_models.await_count == 2
    assert [timer.delay for timer in jobs.timers] == [15, 60, 60]


def test_shutdown_cancels_the_first_tick(jobs):
    svc.start_model_refresher()
    svc.stop_model_refresher()

    assert jobs.timers[0].cancelled


def test_callback_after_shutdown_does_not_refresh_or_rearm(jobs):
    svc.start_model_refresher()
    svc.stop_model_refresher()
    jobs.timers[0].run()

    jobs.list_models.assert_not_awaited()
    assert len(jobs.timers) == 1


def test_restart_ignores_the_previous_schedule(jobs):
    svc.start_model_refresher()
    svc.stop_model_refresher()
    svc.start_model_refresher()
    jobs.timers[0].run()

    jobs.list_models.assert_not_awaited()
    jobs.timers[1].run()
    jobs.list_models.assert_awaited_once()
    assert [timer.delay for timer in jobs.timers] == [15, 15, 60]


def test_tick_finishing_after_restart_cannot_rearm_old_schedule(jobs):
    async def restart_during_tick():
        svc.stop_model_refresher()
        svc.start_model_refresher()
        return ACCOUNT_MODELS

    jobs.list_models.side_effect = restart_during_tick
    svc.start_model_refresher()
    jobs.timers[0].run()
    assert [timer.delay for timer in jobs.timers] == [15, 15]

    jobs.list_models.side_effect = None
    jobs.timers[1].run()
    assert jobs.list_models.await_count == 2
    assert [timer.delay for timer in jobs.timers] == [15, 15, 60]


def test_account_catalog_wins_and_survives_a_failed_refresh(jobs):
    svc.start_model_refresher()
    jobs.timers[0].run()
    assert [model.id for model in svc.get_cached_models(OPENAI)] == ["account-model"]
    assert svc.get_refresh_status()["provenance"]["openai"] == "env"

    jobs.list_models.side_effect = RuntimeError("provider unavailable")
    svc.trigger_model_refresh()
    jobs.threads[0].run()
    assert [model.id for model in svc.get_cached_models(OPENAI)] == ["account-model"]
    assert svc.get_refresh_status()["provenance"]["openai"] == "env"
    assert svc.get_refresh_status()["providers"]["openai"] == "error"
