"""FOLIO ontology with an indexed, memory-bounded fuzzy search.

``folio-python`` normalizes about 80,000 labels again for every query. It also
caches each result forever under a key that holds the full label list, which
keeps about 0.6 MB per distinct query. This subclass returns the same results
from labels it normalizes once, and keeps a fixed number of recent queries.
"""

import threading
from collections import defaultdict
from collections.abc import Callable, Sequence
from functools import lru_cache

from folio import FOLIO
from folio.models import OWLClass
from rapidfuzz import fuzz, process, utils

_CACHED_QUERIES = 2048
# Enough likely matches for a close estimate of the final cutoff.
_PROBE_SIZE = 2000


class _FuzzyIndex:
    """Fuzzy search over a fixed list of texts."""

    def __init__(self, texts: Sequence[str], scorer: Callable[..., float]) -> None:
        self.texts = texts
        self._scorer = scorer
        self._normalized = [utils.default_process(text) for text in texts]
        self._positions: dict[str, list[int]] = defaultdict(list)
        for position, text in enumerate(self._normalized):
            for word in set(text.split()):
                self._positions[word].append(position)
        self.search = lru_cache(maxsize=_CACHED_QUERIES)(self._search)

    def _extract(self, query: str, choices, limit: int, cutoff: float | None = None):
        return process.extract(
            query, choices, scorer=self._scorer, limit=limit, score_cutoff=cutoff
        )

    def _cutoff(self, query: str, limit: int) -> float | None:
        """Return a score that at least ``limit`` texts reach.

        Texts that share a word with the query usually score highest. Whatever
        they score is a safe lower bound for the whole list, so the full pass can
        abandon every weaker text early.
        """
        words = {word for word in query.split() if word in self._positions}
        probe: set[int] = set()
        for word in sorted(words, key=lambda w: len(self._positions[w])):
            probe.update(self._positions[word])
            if len(probe) >= _PROBE_SIZE:
                break
        if len(probe) < limit:
            return None
        best = self._extract(query, {i: self._normalized[i] for i in probe}, limit)
        # The margin keeps ties: rounding inside the scorer can put a text whose
        # score equals the cutoff just below it.
        return best[-1][1] - 0.01 if len(best) == limit else None

    def _search(self, query: str, limit: int) -> list[tuple[int, float]]:
        """Return (position, score) for the best matches: high scores, then short texts."""
        normalized = utils.default_process(query)
        matches = self._extract(
            normalized, self._normalized, limit, self._cutoff(normalized, limit)
        )
        return sorted(
            ((position, score) for _, score, position in matches),
            key=lambda match: (-match[1], len(self.texts[match[0]])),
        )


class SearchableFOLIO(FOLIO):
    """FOLIO whose fuzzy searches match the library's results at a bounded cost."""

    def __init__(self, *args, **kwargs) -> None:
        self._index_lock = threading.Lock()
        self._indexes: dict[str, _FuzzyIndex] = {}
        super().__init__(*args, **kwargs)

    def refresh(self) -> None:
        super().refresh()
        self._indexes.clear()

    def _index(self, name: str, build: Callable[[], _FuzzyIndex]) -> _FuzzyIndex:
        with self._index_lock:
            if name not in self._indexes:
                self._indexes[name] = build()
            return self._indexes[name]

    def search_by_label(
        self, label: str, include_alt_labels: bool = True, limit: int = 10
    ) -> list[tuple[OWLClass, int | float]]:
        def build() -> _FuzzyIndex:
            labels = list(self.label_to_index)
            if include_alt_labels:
                labels += self.alt_label_to_index
            return _FuzzyIndex(labels, fuzz.WRatio)

        index = self._index("all labels" if include_alt_labels else "labels", build)
        results: dict[str, tuple[OWLClass, int | float]] = {}
        for position, score in index.search(label, limit):
            for match in self.get_by_label(index.texts[position], include_alt_labels):
                results.setdefault(match.iri, (match, score))
                if len(results) >= limit:
                    break  # as the library does: at most one class per later label
        return list(results.values())

    def search_by_definition(
        self, definition: str, limit: int = 10
    ) -> list[tuple[OWLClass, int | float]]:
        defined = [c for c in self.classes if c.definition is not None]
        index = self._index(
            "definitions",
            lambda: _FuzzyIndex([c.definition for c in defined], fuzz.partial_token_set_ratio),
        )
        return [(defined[position], score) for position, score in index.search(definition, limit)]
