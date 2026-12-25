"""An applied ontology update must still be there after a restart."""

import json
from unittest.mock import MagicMock

import pytest
from folio import FOLIO

import app.services.owl_update_service as svc
from app.services import folio_service

REAL_INIT = FOLIO.__init__

OWL = """<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" xmlns:owl="http://www.w3.org/2002/07/owl#">
  <owl:Ontology rdf:about="https://folio.openlegalstandard.org/"/>
  {classes}
</rdf:RDF>"""
CLASS = """<owl:Class rdf:about="https://folio.openlegalstandard.org/R{n}">
  <rdfs:label>{n}</rdfs:label></owl:Class>"""


def _owl(*names: str) -> str:
    return OWL.format(classes="".join(CLASS.format(n=n) for n in names))


@pytest.fixture
def github(monkeypatch, tmp_path):
    """The real FOLIO loader, with a temporary cache and a local 'GitHub'."""
    remote = {"owl": _owl("Old"), "sha": "sha-old"}
    monkeypatch.setattr(FOLIO, "__init__", REAL_INIT)  # in case a shared fixture blocks it
    for method in (FOLIO.save_cache, FOLIO.load_cache):
        defaults = list(method.__defaults__)
        monkeypatch.setattr(method, "__defaults__", (tmp_path / "cache", *defaults[1:]))
    monkeypatch.setattr(FOLIO, "load_owl_github", staticmethod(lambda **_: remote["owl"]))

    def urlopen(*_args, **_kwargs):
        response = MagicMock(status=200)
        response.read.return_value = json.dumps([{"sha": remote["sha"]}]).encode()
        response.__enter__.return_value = response
        return response

    monkeypatch.setattr("urllib.request.urlopen", urlopen)
    monkeypatch.setattr(svc, "_META_DIR", tmp_path)
    monkeypatch.setattr(svc, "_META_PATH", tmp_path / "meta.json")
    monkeypatch.setattr("app.services.embedding.service.build_embedding_index", lambda: None)
    monkeypatch.setenv("OWL_UPDATE_DISABLED", "false")
    _restart()
    yield remote
    folio_service.reload_folio(MagicMock(classes=[]))
    folio_service._folio_instance = None
    svc.reset_update_service()


def _restart() -> None:
    """Drop everything that a new process would not have."""
    folio_service._folio_instance = None
    svc.reset_update_service()
    svc._load_meta()


def _labels() -> list[str]:
    return [c.label for c in folio_service.get_folio().classes]


def test_update_survives_a_restart(github):
    assert _labels() == ["Old"]
    svc._check_once()  # remembers the first commit
    github.update(owl=_owl("Old", "New"), sha="sha-new")
    svc._check_once()
    assert _labels() == ["Old", "New"]

    _restart()
    assert _labels() == ["Old", "New"]
    svc._check_once()
    assert svc.get_update_status().owl_commit_sha == "sha-new"


def test_update_lost_by_an_earlier_version_comes_back(github):
    """Earlier versions recorded the new commit and kept the old file."""
    assert _labels() == ["Old"]
    svc._META_PATH.write_text(
        json.dumps({
            "last_check_time": "2026-12-01T00:00:00+00:00",
            "last_commit_sha": "sha-new",
            "last_update_time": "2026-12-01T00:00:00+00:00",
        })
    )
    github.update(owl=_owl("Old", "New"), sha="sha-new")
    _restart()
    svc._check_once()
    assert _labels() == ["Old", "New"]


@pytest.mark.parametrize("damaged", ["<rdf:RDF", _owl()], ids=["broken", "empty"])
def test_a_damaged_download_leaves_the_working_copy(github, damaged):
    assert _labels() == ["Old"]
    svc._check_once()
    github.update(owl=damaged, sha="sha-new")
    svc._check_once()
    assert svc.get_update_status().update_status == "error"
    assert _labels() == ["Old"]
    _restart()
    assert _labels() == ["Old"]


def test_no_second_download_without_a_new_commit(github, monkeypatch):
    assert _labels() == ["Old"]
    svc._check_once()
    monkeypatch.setattr(svc, "_apply_update", lambda: pytest.fail("downloaded again"))
    _restart()
    svc._check_once()
    assert svc.get_update_status().update_status == "current"


def test_a_cut_off_cache_file_is_downloaded_again(github, tmp_path):
    """A start that ends while it writes the file leaves part of it."""
    assert _labels() == ["Old"]
    (cache_file,) = (tmp_path / "cache").rglob("*.owl")
    cache_file.write_text(cache_file.read_text()[:200])
    _restart()
    assert _labels() == ["Old"]
    assert cache_file.read_text() == github["owl"]


def test_a_cache_file_cut_inside_a_character_is_downloaded_again(github, tmp_path):
    github["owl"] = _owl("Größe")
    assert _labels() == ["Größe"]
    (cache_file,) = (tmp_path / "cache").rglob("*.owl")
    whole = cache_file.read_bytes()
    cache_file.write_bytes(whole[: whole.index("ö".encode()) + 1])
    _restart()
    assert _labels() == ["Größe"]
    assert cache_file.read_bytes() == whole


def test_a_failed_save_leaves_the_working_copy(github, tmp_path, monkeypatch):
    """A full disk can stop the save after it has emptied the previous file."""
    assert _labels() == ["Old"]
    svc._check_once()
    (cache_file,) = (tmp_path / "cache").rglob("*.owl")
    working = cache_file.read_text()
    save = FOLIO.save_cache

    def disk_full(buffer, **kwargs):
        if buffer == working:
            return save(buffer, **kwargs)
        cache_file.write_text(buffer[:100])
        raise OSError("No space left on device")

    monkeypatch.setattr(FOLIO, "save_cache", staticmethod(disk_full))
    github.update(owl=_owl("Old", "New"), sha="sha-new")
    svc._check_once()
    assert svc.get_update_status().update_status == "error"
    assert cache_file.read_text() == working


def test_a_failed_first_download_is_tried_once(github, monkeypatch):
    attempts = []

    def offline(**_):
        attempts.append(1)
        raise RuntimeError("offline")

    monkeypatch.setattr(FOLIO, "load_owl_github", staticmethod(offline))
    with pytest.raises(RuntimeError, match="offline"):
        folio_service.get_folio()
    assert len(attempts) == 1


@pytest.fixture
def branches(github, monkeypatch):
    """Each branch of the ontology on 'GitHub', by name."""
    remote = {"main": _owl("Main"), "next": _owl("Next")}

    def load(repo_branch, **_):
        if repo_branch not in remote:
            raise RuntimeError("404")
        return remote[repo_branch]

    monkeypatch.setattr(FOLIO, "load_owl_github", staticmethod(load))
    return remote


def test_the_first_load_uses_the_update_branch(branches, monkeypatch):
    monkeypatch.setenv("OWL_UPDATE_BRANCH", "next")
    assert _labels() == ["Next"]


def test_an_update_of_another_branch_survives_a_restart(github, branches, monkeypatch):
    monkeypatch.setenv("OWL_UPDATE_BRANCH", "next")
    folio_service.get_folio()
    svc._check_once()
    branches["next"] = _owl("Next", "Newer")
    github["sha"] = "sha-new"
    svc._check_once()
    assert _labels() == ["Next", "Newer"]
    _restart()
    assert _labels() == ["Next", "Newer"]


def test_a_branch_that_does_not_load_leaves_main_until_the_next_check(branches, monkeypatch):
    monkeypatch.setenv("OWL_UPDATE_BRANCH", "late")
    assert _labels() == ["Main"]
    branches["late"] = _owl("Late")
    svc._check_once()
    assert _labels() == ["Late"]


def test_a_commit_of_another_branch_does_not_count_as_loaded(branches, monkeypatch):
    """Both branches may end in the same commit, while the file for one is older."""
    folio_service.get_folio()
    monkeypatch.setenv("OWL_UPDATE_BRANCH", "next")
    _restart()
    folio_service.get_folio()
    svc._apply_update()  # remembers the shared commit
    branches["main"] = _owl("Main", "Merged")
    monkeypatch.delenv("OWL_UPDATE_BRANCH")
    _restart()
    assert _labels() == ["Main"]
    svc._check_once()
    assert _labels() == ["Main", "Merged"]


def test_the_first_check_replaces_a_file_of_unknown_age(github):
    """The file can come from an earlier version, or from another app."""
    folio_service.get_folio()
    github.update(owl=_owl("Old", "New"), sha="sha-new")
    _restart()  # no check has run yet, so no commit is recorded
    assert _labels() == ["Old"]
    svc._check_once()
    assert _labels() == ["Old", "New"]


def test_the_first_check_after_a_download_does_not_download_again(github, monkeypatch):
    folio_service.get_folio()
    monkeypatch.setattr(svc, "_apply_update", lambda: pytest.fail("downloaded again"))
    svc._check_once()
    assert svc.get_update_status().owl_commit_sha == "sha-old"
