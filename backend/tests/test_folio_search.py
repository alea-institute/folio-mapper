"""The indexed search returns the library's results at a bounded cost."""

import asyncio
import random
import time
from unittest.mock import patch

import pytest
from folio import FOLIO
from folio.models import OWLClass

from app.models.parse_models import ParseItem
from app.services import folio_service
from app.services.folio_search import _CACHED_QUERIES, SearchableFOLIO

WORDS = (
    "contract tort law court superior county claim litigation patent agreement of the "
    "and lease motor vehicle accident service practice dispute georgia trust estate"
).split()


@pytest.fixture(scope="module")
def ontology() -> SearchableFOLIO:
    """An ontology of 3,000 made-up classes, built without a download."""
    rng = random.Random(7)

    def phrase(low: int, high: int) -> str:
        return " ".join(rng.choices(WORDS, k=rng.randint(low, high)))

    classes = [
        OWLClass(
            iri=f"https://example.org/R{i}",
            label=phrase(1, 5).title(),
            alternative_labels=[phrase(1, 4)] if i % 3 == 0 else [],
            definition=phrase(6, 20) if i % 2 == 0 else None,
        )
        for i in range(3000)
    ]
    # Same score for every one: more ties than any query returns.
    classes += [
        OWLClass(iri=f"https://example.org/G{i}", label=f"Georgia Superior Court - {a}{b}xy County")
        for i, (a, b) in enumerate((a, b) for a in "BCDFG" for b in "aeiouhlrwyst")
    ]

    folio = SearchableFOLIO.__new__(SearchableFOLIO)
    with patch.object(FOLIO, "__init__", lambda self: None):
        folio.__init__()
    folio.classes = classes
    folio.iri_to_index = {c.iri: i for i, c in enumerate(classes)}
    folio.label_to_index = {}
    folio.alt_label_to_index = {}
    for i, c in enumerate(classes):
        folio.label_to_index.setdefault(c.label, []).append(i)
        for alt in c.alternative_labels:
            folio.alt_label_to_index.setdefault(alt, []).append(i)
    return folio


def _pairs(results):
    return [(c.iri, score) for c, score in results]


QUERIES = [
    "Contract Law",
    "patent litigation practice",
    "of the",
    "contrct agrement",
    "geo",
    "Georgia Superior Court - B",
    "nothing similar zzz",
    "!!",
    "",
]


@pytest.mark.parametrize("query", QUERIES)
@pytest.mark.parametrize("limit", [2, 25, 50])
def test_label_search_matches_the_library(ontology, query, limit):
    for alt in (True, False):
        assert _pairs(ontology.search_by_label(query, alt, limit)) == _pairs(
            FOLIO.search_by_label(ontology, query, alt, limit)
        )


@pytest.mark.parametrize("query", QUERIES)
def test_definition_search_matches_the_library(ontology, query):
    assert _pairs(ontology.search_by_definition(query, limit=20)) == _pairs(
        FOLIO.search_by_definition(ontology, query, limit=20)
    )


def test_many_different_queries_keep_a_bounded_cache(ontology):
    before = FOLIO._basic_search.cache_info().currsize
    for i in range(_CACHED_QUERIES + 50):
        ontology.search_by_label(f"q{i}", limit=1)
    assert ontology._indexes["all labels"].search.cache_info().currsize == _CACHED_QUERIES
    assert FOLIO._basic_search.cache_info().currsize == before


def test_the_app_loads_the_indexed_ontology():
    with (
        patch.object(folio_service, "_folio_instance", None),
        patch.object(FOLIO, "__init__", lambda self, **kwargs: setattr(self, "classes", [])),
    ):
        assert isinstance(folio_service.get_folio(), SearchableFOLIO)


def test_a_slow_search_leaves_the_server_responsive():
    def slow_search(*args, **kwargs):
        time.sleep(0.3)
        return []

    async def run() -> int:
        items = [ParseItem(text="Contract Law", index=0)]
        search = asyncio.create_task(folio_service.search_all_items(items))
        ticks = 0
        while not search.done():
            await asyncio.sleep(0.01)
            ticks += 1
        return ticks

    with patch.object(folio_service, "search_candidates", slow_search):
        assert asyncio.run(run()) > 5
