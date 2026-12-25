"""The embedding index is cached per ontology content."""

from types import SimpleNamespace

import pytest

from app.services.embedding.service import _compute_owl_hash

BASE = "https://folio.openlegalstandard.org/R"


def _folio(changed: dict | None = None):
    """An ontology of 1,000 concepts, with fields of concept 7 replaced."""
    classes = [
        SimpleNamespace(
            iri=f"{BASE}{n}",
            label=f"Concept {n}",
            definition=f"Definition {n}",
            sub_class_of=[f"{BASE}0"],
        )
        for n in range(1000)
    ]
    classes[7].__dict__.update(changed or {})
    return SimpleNamespace(classes=classes)


def test_same_ontology_reuses_the_index():
    assert _compute_owl_hash(_folio()) == _compute_owl_hash(_folio())


def test_moved_concept_gets_a_new_index():
    moved = _folio()
    moved.classes.append(moved.classes.pop(7))
    assert _compute_owl_hash(moved) != _compute_owl_hash(_folio())


def test_change_that_is_not_embedded_reuses_the_index():
    changed = _folio({"sub_class_of": [f"{BASE}1"]})
    assert _compute_owl_hash(changed) == _compute_owl_hash(_folio())


@pytest.mark.parametrize(
    "changed",
    [
        {"label": "Renamed"},
        {"definition": "Rewritten"},
        {"definition": None},
        {"iri": f"{BASE}new"},
    ],
    ids=lambda c: next(iter(c)),
)
def test_changed_concept_gets_a_new_index(changed):
    assert _compute_owl_hash(_folio(changed)) != _compute_owl_hash(_folio())
