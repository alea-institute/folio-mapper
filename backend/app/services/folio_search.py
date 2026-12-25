"""FOLIO ontology with an indexed, memory-bounded fuzzy search.

``folio-python`` normalizes about 80,000 labels again for every query. It also
caches each result forever under a key that holds the full label list, which
keeps about 0.6 MB per distinct query. This subclass returns the same results
from labels it normalizes once, and keeps a fixed number of recent queries.
"""

import threading
from collections import Counter, defaultdict
from collections.abc import Callable, Sequence
from functools import lru_cache

import numpy as np
from folio import FOLIO
from folio.models import OWLClass
from rapidfuzz import fuzz, process, utils

_CACHED_QUERIES = 2048
# Enough likely matches for a close estimate of the final cutoff.
_PROBE_SIZE = 2000


def _pairs(word: str) -> list[str]:
    """Return the pairs of neighbouring characters in a word."""
    return [word[i : i + 2] for i in range(len(word) - 1)]


class _PairFilter:
    """Finds the texts that can reach a score, without scoring them.

    The scorers in use count single-character edits between two texts, or between
    the shorter text and a part of the longer one. A score allows only so many
    edits, and one edit breaks at most two pairs of neighbouring characters. So a
    text that shares too few pairs with the query cannot reach the score.

    Pairs are counted inside words, because some scores ignore the word order.
    Some also ignore repeated words, so the number of pairs that a text must share
    counts each of its words once. A shared word can reach the top score by itself:
    the caller has to add the texts that share one.
    """

    def __init__(self, texts: Sequence[str]) -> None:
        count = len(texts)
        self._lengths = np.fromiter((len(text) for text in texts), np.int64, count)
        self._pair_counts = np.fromiter(
            (sum(len(word) - 1 for word in set(text.split())) for text in texts), np.int64, count
        )
        self._postings: dict[str, tuple[np.ndarray, np.ndarray]] = {}

        # Number each pair of each text, sort, and count the runs.
        joined = "".join(f"{text} " for text in texts)
        codes = np.frombuffer(joined.encode("utf-32-le", "surrogatepass"), np.uint32)
        alphabet, letters = np.unique(codes, return_inverse=True)
        in_word = np.array([not chr(code).isspace() for code in alphabet], bool)[letters]
        inside = in_word[:-1] & in_word[1:]
        if not inside.any():
            return
        owners = np.repeat(np.arange(count), self._lengths + 1)
        pairs = letters[:-1][inside].astype(np.int64) * len(alphabet) + letters[1:][inside]
        keys, repeats = np.unique(pairs * count + owners[:-1][inside], return_counts=True)
        pairs, positions = np.divmod(keys, count)
        starts = np.flatnonzero(np.diff(pairs, prepend=-1))
        for start, end in zip(starts, np.append(starts[1:], len(pairs)), strict=True):
            first, second = divmod(int(pairs[start]), len(alphabet))
            self._postings[chr(alphabet[first]) + chr(alphabet[second])] = (
                positions[start:end].astype(np.int32),
                repeats[start:end].astype(np.int32),
            )

    def _shared_pairs(self, query: str) -> np.ndarray:
        shared = np.zeros(len(self._lengths), np.int64)
        for pair, wanted in Counter(p for word in query.split() for p in _pairs(word)).items():
            if pair in self._postings:
                positions, repeats = self._postings[pair]
                shared[positions] += np.minimum(repeats, wanted)
        return shared

    def likeliest(self, query: str, count: int) -> np.ndarray:
        """Return the positions of the texts that share the largest part of their pairs."""
        query_pairs = sum(len(word) - 1 for word in set(query.split()))
        # The added letters rank a close match in length above a long text.
        size = np.maximum(self._pair_counts, query_pairs) + 1
        share = self._shared_pairs(query) / size
        count = min(count, len(share))
        return np.argpartition(-share, count - 1)[:count] if count else np.arange(0)

    def reach(self, query: str, cutoff: float, scorer: Callable[..., float]) -> np.ndarray:
        """Return a mask that holds every text without a shared word that scores ``cutoff``."""
        shared = self._shared_pairs(query)
        query_pairs = sum(len(word) - 1 for word in set(query.split()))
        shorter = np.minimum(self._lengths, len(query))
        longer = np.maximum(self._lengths, len(query))

        def edits(score: float, length: np.ndarray) -> np.ndarray:
            return np.floor((1 - min(score, 100) / 100) * length + 1e-6)

        def part_reaches(score: float) -> np.ndarray:
            # The part is no longer than the shorter text, so at least half of the
            # edits remove a character from that text. Each can break two pairs.
            needed = np.minimum(query_pairs, self._pair_counts) - 2 * edits(score, 2 * shorter)
            return shared >= needed

        if scorer is not fuzz.WRatio:
            return part_reaches(cutoff)

        # WRatio always compares the whole texts. When one is at least 1.5 times as
        # long, it also takes 0.9 of the score for a part, or 0.6 when one text is
        # over 8 times as long. The best score counts, so either way is enough.
        whole = shared >= (query_pairs + self._pair_counts) / 2 - 1.5 * edits(
            cutoff, self._lengths + len(query)
        )
        has_part = (longer >= 1.5 * shorter) & ((longer <= 8 * shorter) | (cutoff <= 60))
        return whole | (has_part & part_reaches(cutoff / 0.9))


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
        self._filter = _PairFilter(self._normalized)
        self.search = lru_cache(maxsize=_CACHED_QUERIES)(self._search)

    def _extract(self, query: str, choices, limit: int, cutoff: float | None = None):
        return process.extract(
            query, choices, scorer=self._scorer, limit=limit, score_cutoff=cutoff
        )

    def _cutoff(self, query: str, limit: int) -> float | None:
        """Return a score that at least ``limit`` texts reach.

        Texts that share a word with the query usually score highest, then texts
        with similar words. Whatever they score is a safe lower bound for the whole
        list, so the full pass can skip the texts that cannot reach it, and abandon
        every weaker one early.
        """
        words = {word for word in query.split() if word in self._positions}
        probe: set[int] = set()
        for word in sorted(words, key=lambda w: len(self._positions[w])):
            probe.update(self._positions[word])
            if len(probe) >= _PROBE_SIZE:
                break
        if len(probe) < limit:
            probe.update(self._filter.likeliest(query, _PROBE_SIZE).tolist())
        best = self._extract(query, {i: self._normalized[i] for i in probe}, limit)
        # The margin keeps ties: rounding inside the scorer can put a text whose
        # score equals the cutoff just below it.
        return max(0, best[-1][1] - 0.01) if len(best) == limit else None

    def _reachable(self, query: str, cutoff: float | None):
        """Return the texts that can reach ``cutoff``, in their original order."""
        if cutoff is None:
            return self._normalized
        mask = self._filter.reach(query, cutoff, self._scorer)
        for word in set(query.split()):
            if word in self._positions:
                mask[self._positions[word]] = True
        return {i: self._normalized[i] for i in np.flatnonzero(mask).tolist()}

    def _search(self, query: str, limit: int) -> list[tuple[int, float]]:
        """Return (position, score) for the best matches: high scores, then short texts."""
        normalized = utils.default_process(query)
        cutoff = self._cutoff(normalized, limit)
        matches = self._extract(normalized, self._reachable(normalized, cutoff), limit, cutoff)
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
