"""A concept that shares nothing with the item but a few letters is no candidate."""

from unittest.mock import patch

import pytest
from folio import FOLIO
from folio.models import OWLClass

from app.services import folio_service
from app.services.folio_search import SearchableFOLIO

CONCEPTS = {"Criminal Law": ["Strafrecht"], "Trafficking": [], "Craft": [], "Contract Law": []}


@pytest.fixture
def ontology():
    folio = SearchableFOLIO.__new__(SearchableFOLIO)
    with patch.object(FOLIO, "__init__", lambda self: None):
        folio.__init__()
    folio.classes = [
        OWLClass(iri=f"https://example.org/R{i}", label=label, alternative_labels=others)
        for i, (label, others) in enumerate(CONCEPTS.items())
    ]
    folio.iri_to_index = {c.iri: i for i, c in enumerate(folio.classes)}
    folio.label_to_index = {label: [i] for i, label in enumerate(CONCEPTS)}
    folio.alt_label_to_index = {t: [i] for i, others in enumerate(CONCEPTS.values()) for t in others}
    with (
        patch.object(folio_service, "_folio_instance", folio),
        patch.object(SearchableFOLIO, "search_by_prefix", lambda self, prefix: []),
    ):
        yield


def test_the_app_lists_no_concept_with_the_score_0(ontology):
    # The app asks for every score, from 0 up.
    found = folio_service.search_candidates("Strafrecht", threshold=0, use_bridging=True)
    assert [(c.label, c.score) for c in found] == [("Criminal Law", 82.0)]


def test_a_weak_match_stays(ontology):
    found = folio_service.search_candidates("Contract Drafting", threshold=0)
    assert "Contract Law" in [c.label for c in found]
