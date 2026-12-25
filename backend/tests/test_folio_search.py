"""The indexed search returns the library's results at a bounded cost."""

import asyncio
import random
import string
import time
from unittest.mock import patch

import pytest
from folio import FOLIO
from folio.models import OWLClass
from rapidfuzz import fuzz, process, utils

from app.models.parse_models import ParseItem
from app.services import folio_service
from app.services.folio_search import _CACHED_QUERIES, SearchableFOLIO, _FuzzyIndex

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


@pytest.fixture(scope="module")
def varied_texts() -> list[str]:
    """Texts from 1,500 made-up words, so that most texts differ from any query."""
    rng = random.Random(3)
    words = ["".join(rng.choices("aeioulnrstdéß", k=rng.randint(1, 11))) for _ in range(1500)]
    texts = [" ".join(rng.choices(words, k=rng.randint(1, 9))) for _ in range(4000)]
    return [*texts, "", "!!", "a & b", "tort tort tort", "x" * 400]


def _messy(rng: random.Random, text: str) -> str:
    """Return a text as a person might type it: cut, reordered, or misspelled."""
    words = text.split()
    kind = rng.randrange(4)
    if kind == 0:
        rng.shuffle(words)
    elif kind == 1:
        words = [*words, words[0]]
    elif kind == 2:
        words = words[: rng.randint(1, len(words))]
    letters = list(" ".join(words))
    for _ in range(rng.randrange(3)):
        letters[rng.randrange(len(letters))] = rng.choice("aeiou  ")
    return "".join(letters)


@pytest.mark.parametrize("scorer", [fuzz.WRatio, fuzz.partial_token_set_ratio])
def test_skipping_texts_does_not_change_the_result(varied_texts, scorer):
    index = _FuzzyIndex(varied_texts, scorer)
    normalized = [utils.default_process(text) for text in varied_texts]
    rng = random.Random(11)
    for _ in range(150):
        query = utils.default_process(_messy(rng, rng.choice(varied_texts[:4000])))
        everything = process.extract(query, normalized, scorer=scorer, limit=25)
        # A cutoff low enough to need each branch of the scorer.
        cutoff = everything[-1][1] - 0.01
        found = process.extract(
            query, index._reachable(query, cutoff), scorer=scorer, limit=25, score_cutoff=cutoff
        )
        assert [(i, s) for _, s, i in found] == [(i, s) for _, s, i in everything], query


@pytest.mark.parametrize(
    "query, text, score",
    [("esg", "eg", 80.0), ("mak", "mk", 80.0), ("aida", "aaidya", 80.0)],
)
def test_a_whole_text_match_counts_when_the_lengths_differ(query, text, score):
    """WRatio compares whole texts at every length, so a short label can win on that alone."""
    assert fuzz.WRatio(query, text) == pytest.approx(score, abs=0.1)
    index = _FuzzyIndex(["contract law", text, "zoning"], fuzz.WRatio)
    assert 1 in index._reachable(query, score - 0.2)


def test_short_queries_match_an_unfiltered_search():
    rng = random.Random(5)

    def word(shortest: int, longest: int) -> str:
        return "".join(rng.choices(string.ascii_lowercase, k=rng.randint(shortest, longest)))

    texts = sorted({word(2, 9) for _ in range(3000)})
    index = _FuzzyIndex(texts, fuzz.WRatio)
    for _ in range(100):
        query = word(3, 5)
        expected = process.extract(query, texts, scorer=fuzz.WRatio, limit=10)
        assert dict(index._search(query, 10)) == {p: score for _, score, p in expected}, query


def test_a_search_scores_few_texts(varied_texts):
    index = _FuzzyIndex(varied_texts, fuzz.WRatio)
    word = max(index._positions, key=lambda w: len(index._positions[w]))
    texts = [*varied_texts, *(f"{word} {i}" for i in range(30))]
    index = _FuzzyIndex(texts, fuzz.WRatio)
    scored = []
    extract = process.extract
    with patch.object(
        process, "extract", lambda q, choices, **kw: scored.append(len(choices)) or extract(q, choices, **kw)
    ):
        assert len(index.search(f"{word} county", 25)) == 25
    assert sum(scored) < len(texts) / 4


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
