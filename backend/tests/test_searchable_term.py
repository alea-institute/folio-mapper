"""A term finds its concept when it only looks different to a computer."""

import unicodedata
from unittest.mock import patch

import pytest
from folio import FOLIO
from folio.models import OWLClass

from app.services import folio_service
from app.services.folio_search import SearchableFOLIO
from app.services.pipeline.stage1_filter import _search_within_branch

LABELS = ["Contract Law", "Probation Officer", "Quebec", "Société Anonyme", "Mexico"]


@pytest.fixture
def ontology():
    folio = SearchableFOLIO.__new__(SearchableFOLIO)
    with patch.object(FOLIO, "__init__", lambda self: None):
        folio.__init__()
    folio.classes = [OWLClass(iri=f"https://example.org/R{i}", label=t) for i, t in enumerate(LABELS)]
    folio.iri_to_index = {c.iri: i for i, c in enumerate(folio.classes)}
    folio.label_to_index = {label: [i] for i, label in enumerate(LABELS)}
    folio.alt_label_to_index = {}
    with (
        patch.object(folio_service, "_folio_instance", folio),
        patch.object(SearchableFOLIO, "search_by_prefix", lambda self, prefix: []),
    ):
        yield folio


CASES = [
    pytest.param("Con\u00adtract Law", "Contract Law", id="soft hyphen"),
    pytest.param("Contract\u200b Law\ufeff", "Contract Law", id="zero-width characters"),
    pytest.param("Contract\u200bLaw", "Contract Law", id="zero-width space between words"),
    pytest.param("Probation Of\ufb01cer", "Probation Officer", id="ligature"),
    pytest.param("Ｃｏｎｔｒａｃｔ Law", "Contract Law", id="full-width letters"),
    pytest.param("Québec", "Quebec", id="accent that the label lacks"),
    pytest.param(unicodedata.normalize("NFD", "México"), "Mexico", id="accent as its own character"),
    pytest.param("Société Anonyme", "Société Anonyme", id="accent that the label has"),
    pytest.param(
        unicodedata.normalize("NFD", "Société Anonyme"), "Société Anonyme", id="the same, decomposed"
    ),
]


@pytest.mark.parametrize("typed, label", CASES)
def test_search_finds_the_label(ontology, typed, label):
    best = max(folio_service.search_candidates(typed), key=lambda c: c.score)
    assert (best.label, best.score) == (label, 99.0)


@pytest.mark.parametrize("typed, label", CASES)
def test_search_within_a_branch_finds_the_label(ontology, typed, label):
    hashes = {f"R{i}" for i in range(len(LABELS))}
    _, best, score = max(_search_within_branch(ontology, typed, hashes, 0.3), key=lambda r: r[2])
    assert (best.label, score) == (label, 99.0)


@pytest.mark.parametrize("mark", ["\u2122", "\u2120"])
def test_a_mark_does_not_become_letters_of_the_word_before_it(ontology, mark):
    term = folio_service._searchable_term(ontology, f"Trademark{mark} Licensing")
    assert term == "Trademark Licensing"
