"""Exercise OWL checker scheduling without downloads or clock delays."""

from threading import Event, Thread
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app.services import folio_service
from app.services import owl_update_service as service


class FakeTimer:
    def __init__(self, interval, callback):
        self.interval = interval
        self.callback = callback
        self.started = False
        self.cancelled = False

    def start(self):
        self.started = True

    def cancel(self):
        self.cancelled = True


@pytest.fixture
def checker(monkeypatch, tmp_path):
    service.reset_update_service()
    monkeypatch.setenv("OWL_UPDATE_DISABLED", "false")
    monkeypatch.setenv("OWL_UPDATE_ON_STARTUP", "true")
    monkeypatch.setenv("OWL_UPDATE_INTERVAL", "60")
    monkeypatch.setattr(service, "_META_PATH", tmp_path / "owl_update_meta.json")
    monkeypatch.setattr(service, "_META_DIR", tmp_path)
    check = Mock(return_value=False)
    apply = Mock()
    monkeypatch.setattr(service, "_check_github_for_update", check)
    monkeypatch.setattr(service, "_apply_update", apply)
    ontology = SimpleNamespace(
        classes=[
            SimpleNamespace(
                alternative_labels=["Alias"],
                sub_class_of=["http://www.w3.org/2002/07/owl#Thing"],
            ),
            SimpleNamespace(alternative_labels=[], sub_class_of=["Other class"]),
        ],
    )
    monkeypatch.setattr(folio_service, "get_folio", lambda: ontology)

    timers = []

    def timer_factory(interval, callback):
        timer = FakeTimer(interval, callback)
        timers.append(timer)
        return timer

    def inline_thread(*, target, daemon):
        return SimpleNamespace(start=target)

    monkeypatch.setattr(
        service, "threading", SimpleNamespace(Timer=timer_factory, Thread=inline_thread)
    )
    yield SimpleNamespace(timers=timers, check=check, apply=apply)
    service.reset_update_service()


@pytest.mark.parametrize(("startup_check", "first_delay"), [("true", 10), ("false", 60)])
def test_lifecycle_start_twice_keeps_one_timer(checker, monkeypatch, startup_check, first_delay):
    monkeypatch.setenv("OWL_UPDATE_ON_STARTUP", startup_check)

    service.start_update_checker()
    service.start_update_checker()

    assert [timer.interval for timer in checker.timers] == [first_delay]
    assert checker.timers[0].started
    checker.timers[0].callback()
    assert [timer.interval for timer in checker.timers] == [first_delay, 60]
    assert checker.check.call_count == 1


def test_lifecycle_manual_check_without_periodic_checker(checker):
    status = service.trigger_update_check()

    assert status.update_status == "current"
    checker.check.assert_called_once_with()
    assert checker.timers == []


def test_lifecycle_manual_checks_keep_periodic_schedule(checker):
    service.start_update_checker()
    startup = checker.timers[0]

    service.trigger_update_check()
    assert checker.timers == [startup]

    startup.callback()
    periodic = checker.timers[1]
    service.trigger_update_check()

    assert checker.check.call_count == 3
    assert checker.timers == [startup, periodic]
    assert periodic.interval == 60
    assert periodic.started and not periodic.cancelled


def test_lifecycle_stop_cancels_pending_startup(checker):
    service.start_update_checker()
    startup = checker.timers[0]

    service.stop_update_checker()
    startup.callback()  # Simulate dispatch racing with Timer.cancel().

    assert startup.cancelled
    checker.check.assert_not_called()
    assert checker.timers == [startup]


@pytest.mark.parametrize("restart", [False, True])
def test_lifecycle_stop_while_periodic_check_is_in_flight(checker, restart):
    service.start_update_checker()
    checker.timers[0].callback()
    periodic = checker.timers[1]
    entered = Event()
    release = Event()

    def wait_for_release():
        entered.set()
        if not release.wait(timeout=5):
            raise TimeoutError("Test did not release the periodic check")
        return False

    checker.check.side_effect = wait_for_release
    thread = Thread(target=periodic.callback, daemon=True)
    thread.start()
    try:
        assert entered.wait(timeout=5)
        service.start_update_checker()
        service.stop_update_checker()
        if restart:
            service.start_update_checker()
        assert thread.is_alive()
    finally:
        release.set()
        thread.join(timeout=5)

    assert not thread.is_alive()
    assert service.get_update_status().update_status == "current"
    assert periodic.cancelled
    expected_delays = [10, 60, 10] if restart else [10, 60]
    assert [timer.interval for timer in checker.timers] == expected_delays


def test_lifecycle_status_counters_and_force_update(checker):
    service.start_update_checker()
    status = service.get_update_status()
    assert (status.concept_count, status.label_count, status.branch_count) == (2, 3, 1)

    status = service.force_update()

    assert status.update_status == "updating"
    assert (status.concept_count, status.label_count, status.branch_count) == (2, 3, 1)
    checker.apply.assert_called_once_with()
    checker.check.assert_not_called()
    assert len(checker.timers) == 1
