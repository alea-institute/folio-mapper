"""FOLIO carries Chinese, Japanese, Hindi, and Hebrew labels, so the search must read them."""

from unittest.mock import patch

import pytest
from folio import FOLIO
from folio.models import OWLClass

from app.services import folio_service
from app.services.folio_search import SearchableFOLIO

CONCEPTS = {
    "Criminal Law": ["Strafrecht", "刑法", "आपराधिक कानून", "המשפט הפלילי"],
    "Intellectual Property Law": ["Recht des geistigen Eigentums", "知的財産法", "बौद्धिक संपदा कानून"],
    "Criminal Harassment": ["आपराधिक उत्पीड़न", "刑事骚扰"],
    "Turkey Production": ["七面鳥の生産", "तुर्की उत्पादन"],
}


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


@pytest.mark.parametrize(
    ("typed", "label"),
    [
        ("刑法", "Criminal Law"),
        ("知的財産法", "Intellectual Property Law"),
        ("आपराधिक कानून", "Criminal Law"),
        ("המשפט הפלילי", "Criminal Law"),
        ("(刑法)", "Criminal Law"),
        ("Strafrecht", "Criminal Law"),
    ],
)
def test_a_translation_finds_its_concept(ontology, typed, label):
    best = max(folio_service.search_candidates(typed), key=lambda c: c.score)
    assert (best.label, best.score) == (label, 82.0)


def test_a_partial_match_scores_lower_and_other_words_do_not_match(ontology):
    scores = {c.label: c.score for c in folio_service.search_candidates("आपराधिक कानून")}
    assert scores["Criminal Harassment"] == 41.0
    assert "Turkey Production" not in scores
