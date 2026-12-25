"""Searches run while an ontology loads or is replaced."""

from types import SimpleNamespace

import pytest

from app.services import folio_service

THING = "http://www.w3.org/2002/07/owl#Thing"


class Ontology:
    """A root outside the known branches with one concept under it.

    ``while_listing`` runs in the middle of the scan for branch roots, which is
    when another thread can look up a concept.
    """

    def __init__(self, root_label: str, while_listing=lambda: None) -> None:
        self._while_listing = while_listing
        self._classes = {
            "RRoot": SimpleNamespace(iri="https://x.org/RRoot", label=root_label, sub_class_of=[THING]),
            "RLeaf": SimpleNamespace(
                iri="https://x.org/RLeaf", label="Leaf", sub_class_of=["https://x.org/RRoot"]
            ),
        }

    def __getitem__(self, iri_hash):
        return self._classes.get(iri_hash)

    @property
    def classes(self):
        self._while_listing()
        return list(self._classes.values())


def _look_up() -> str | None:
    folio = folio_service._folio_instance
    return folio and folio_service.get_branch_for_class(folio, "RLeaf")


@pytest.fixture(autouse=True)
def restore(monkeypatch):
    monkeypatch.setattr(folio_service, "_folio_instance", None)
    monkeypatch.setattr(folio_service, "_branch_root_iris", {})
    monkeypatch.setattr(folio_service, "_branch_cache", {})


def test_a_lookup_during_an_update_keeps_its_branch():
    folio_service.reload_folio(Ontology("Old Root"))
    seen = []
    folio_service.reload_folio(Ontology("New Root", lambda: seen.append(_look_up())))
    assert seen[0] == "Old Root"
    assert "Unknown" not in seen
    assert _look_up() == "New Root"


def test_a_lookup_during_the_first_load_does_not_file_a_concept_under_unknown(monkeypatch):
    seen = []
    ontology = Ontology("Root", lambda: seen.append(_look_up()))
    monkeypatch.setattr(folio_service, "_load_folio", lambda: ontology)
    folio_service.get_folio()
    assert "Unknown" not in seen
    assert _look_up() == "Root"


@pytest.mark.parametrize("started", ["before", "after"])
def test_a_search_in_the_previous_ontology_does_not_change_the_new_answers(started):
    old = Ontology("Root")
    old._classes["RLeaf"].sub_class_of = []  # the update gives it a place
    folio_service.reload_folio(old)
    if started == "after":
        folio_service.reload_folio(Ontology("Root"))
        folio_service.get_branch_for_class(old, "RLeaf")
    else:
        get = old._classes.get

        def slow_get(iri_hash):
            folio_service.reload_folio(Ontology("Root"))
            return get(iri_hash)

        old._classes = SimpleNamespace(get=slow_get)
        folio_service.get_branch_for_class(old, "RLeaf")
    assert _look_up() == "Root"
