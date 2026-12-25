"""Core FOLIO integration: singleton loader, candidate search, branch detection.

The deterministic matching core — the word-order-invariant scorer, the stopword set, the
legal-term expansions, the branch-signal words and the search-term generator — is consumed
from the pinned `folio-resolve <https://github.com/damienriehl/folio-resolve>`_ library rather
than owned here. folio-mapper *donated* that code to the library (see the module docstrings in
``folio_resolve.scoring``); this module now re-exports the library's single source of truth and
supplies the two mapper-specific seams the library deliberately leaves to consumers:

* the spaCy word-vector similarity callable (``_spacy_word_similarity``), and
* the spaCy similar-word query expansion appended in :func:`_generate_search_terms`.

Everything ontology-shaped (folio-python multi-strategy gathering, branch resolution, ancestor
surfacing, cross-branch bridging, mandatory-branch expansion, the FAISS embedding paths) stays
here — the library is intentionally ontology-client-agnostic. See ``backend/migration/`` for the
golden-baseline harness that guards the swap.
"""

from __future__ import annotations

import asyncio
import logging
import re
import threading
import unicodedata
from functools import lru_cache

from folio import FOLIO, FOLIO_TYPE_IRIS, FOLIOTypes
from folio_resolve.scoring import (
    BRANCH_SIGNAL_WORDS,
    LEGAL_TERM_EXPANSIONS,
    SEARCH_STOPWORDS,
)
from folio_resolve.scoring import compute_relevance_score as _lib_compute_relevance_score
from folio_resolve.scoring import content_words as _content_words
from folio_resolve.scoring import generate_search_terms as _lib_generate_search_terms
from folio_resolve.scoring import tokenize as _tokenize

from app.models.graph_models import EntityGraphResponse, GraphEdge, GraphNode
from app.models.mapping_models import (
    BranchGroup,
    BranchInfo,
    ConceptDetail,
    FolioCandidate,
    FolioStatus,
    HierarchyPathEntry,
    ItemMappingResult,
)
from app.models.parse_models import ParseItem
from app.services.branch_config import BRANCH_CONFIG, EXCLUDED_BRANCHES, get_branch_color, get_branch_display_name
from app.services.folio_search import SearchableFOLIO

logger = logging.getLogger(__name__)

# The scorer's vocabulary — SEARCH_STOPWORDS, BRANCH_SIGNAL_WORDS and LEGAL_TERM_EXPANSIONS —
# is imported from folio_resolve.scoring above and re-exported here so existing importers
# (app.services.pipeline.*, tests) keep working against a single source of truth. folio-mapper
# authored these tables; the library now owns them.
__all_scoring_reexports__ = ("SEARCH_STOPWORDS", "BRANCH_SIGNAL_WORDS", "LEGAL_TERM_EXPANSIONS")

# Module-level singleton
_folio_instance: FOLIO | None = None
_folio_lock = threading.Lock()
_folio_loading = False
_folio_error: str | None = None
_folio_from_cache = False  # loaded from a file that was already there, of unknown age
_folio_is_substitute = False  # loaded from main, because the chosen branch did not load

# IRI hash -> branch display name cache
_branch_cache: dict[str, str] = {}

# Branch root IRI hashes (set after FOLIO loads)
_branch_root_iris: dict[str, str] = {}  # iri_hash -> branch display name


def _extract_iri_hash(iri: str) -> str:
    """Extract the hash portion from a full FOLIO IRI."""
    return iri.rsplit("/", 1)[-1]


def _find_branch_roots(folio: FOLIO) -> dict[str, str]:
    """Return the mapping of branch root IRI hashes to display names.

    Uses FOLIO_TYPE_IRIS as the primary source, then discovers any additional
    root classes (sub_class_of = owl:Thing) not in the enum.
    """
    roots: dict[str, str] = {}

    # Primary: from the library's enum
    for ft, iri_hash in FOLIO_TYPE_IRIS.items():
        roots[iri_hash] = get_branch_display_name(ft.name)

    # Secondary: discover any additional root classes from the ontology
    # (classes whose sub_class_of is owl:Thing but not in FOLIO_TYPE_IRIS)
    owl_thing = "http://www.w3.org/2002/07/owl#Thing"
    for owl_class in folio.classes:
        iri_hash = _extract_iri_hash(owl_class.iri)
        if iri_hash in roots:
            continue
        if owl_class.sub_class_of and owl_class.sub_class_of == [owl_thing]:
            label = owl_class.label or iri_hash
            roots[iri_hash] = label
            logger.info("Discovered additional branch root: %s (%s)", label, iri_hash)
    return roots


def _publish_folio(folio: FOLIO) -> None:
    """Make an ontology the current one, with the branches that belong to it.

    Other threads search while this runs. The branches come first, because a
    concept looked up without them would be remembered as "Unknown". The caller
    holds the lock.
    """
    global _folio_instance, _branch_root_iris, _branch_cache
    _branch_root_iris = _find_branch_roots(folio)
    _branch_cache = {}
    _folio_instance = folio


# Map display names → FOLIOTypes enum names (for branch resolution)
_DISPLAY_TO_ENUM_KEY: dict[str, str] = {
    cfg["name"]: key for key, cfg in BRANCH_CONFIG.items()
}


def _resolve_branch_children(folio: FOLIO, branch_display_name: str) -> set[str] | None:
    """Resolve a branch display name to the set of IRI hashes of its children.

    Returns None if the branch cannot be resolved.
    """
    enum_key = _DISPLAY_TO_ENUM_KEY.get(branch_display_name)
    if not enum_key:
        logger.warning("Unknown branch display name: %s", branch_display_name)
        return None

    try:
        ft = FOLIOTypes[enum_key]
    except KeyError:
        logger.warning("FOLIOTypes has no member: %s", enum_key)
        return None

    root_hash = FOLIO_TYPE_IRIS.get(ft)
    if not root_hash:
        logger.warning("No IRI hash for FOLIOTypes.%s", enum_key)
        return None

    try:
        children = folio.get_children(root_hash, max_depth=4)
    except Exception as e:
        logger.warning("get_children failed for %s: %s", enum_key, e)
        return None

    # Build set of IRI hashes (include root + children)
    child_hashes = {_extract_iri_hash(c.iri) for c in children}
    child_hashes.add(root_hash)
    return child_hashes


@lru_cache(maxsize=64)
def _resolve_branch_level_hashes(branch_display_name: str, max_depth: int = 2) -> frozenset[str] | None:
    """Resolve branch to IRI hashes of L1+L2 concepts only. Cached.

    Returns a small set of category-level concepts for structural embedding search.
    """
    folio = get_folio()
    enum_key = _DISPLAY_TO_ENUM_KEY.get(branch_display_name)
    if not enum_key:
        return None

    try:
        ft = FOLIOTypes[enum_key]
    except KeyError:
        return None

    root_hash = FOLIO_TYPE_IRIS.get(ft)
    if not root_hash:
        return None

    try:
        children = folio.get_children(root_hash, max_depth=max_depth)
    except Exception:
        return None

    hashes = frozenset({_extract_iri_hash(c.iri) for c in children} | {root_hash})
    return hashes


@lru_cache(maxsize=64)
def _get_branch_level_labels(branch_display_name: str, max_depth: int = 1) -> tuple[str, ...]:
    """Get L1 concept labels for a branch. For LLM prompts. Cached."""
    folio = get_folio()
    enum_key = _DISPLAY_TO_ENUM_KEY.get(branch_display_name)
    if not enum_key:
        return ()

    try:
        ft = FOLIOTypes[enum_key]
    except KeyError:
        return ()

    root_hash = FOLIO_TYPE_IRIS.get(ft)
    if not root_hash:
        return ()

    try:
        children = folio.get_children(root_hash, max_depth=max_depth)
    except Exception:
        return ()

    return tuple(c.label for c in children if c.label)


def _get_all_branch_names() -> list[str]:
    """Get all branch display names (excluding excluded branches)."""
    return [
        cfg["name"] for cfg in BRANCH_CONFIG.values()
        if cfg["name"] not in EXCLUDED_BRANCHES
    ]


class OntologyUnavailableError(RuntimeError):
    """The FOLIO ontology is neither in memory nor loadable."""


def get_folio() -> FOLIO:
    """Get the cached FOLIO singleton. Loads from GitHub on first call.

    Raises OntologyUnavailableError if loading fails. The next call tries again.
    """
    global _folio_loading, _folio_error
    if _folio_instance is not None:
        return _folio_instance

    with _folio_lock:
        if _folio_instance is not None:
            return _folio_instance

        _folio_loading = True
        _folio_error = None
        try:
            logger.info("Loading FOLIO ontology from GitHub...")
            _publish_folio(_load_folio())
            logger.info("FOLIO ontology loaded: %d classes", len(_folio_instance.classes))
            return _folio_instance
        except Exception as e:
            _folio_error = str(e)
            logger.error("Failed to load FOLIO: %s", e)
            raise OntologyUnavailableError(str(e)) from e
        finally:
            _folio_loading = False


def _load_folio() -> FOLIO:
    """Load the ontology from the branch that updates follow, or else from main."""
    global _folio_is_substitute
    from app.services.owl_update_service import update_branch

    branch = update_branch()
    try:
        return _load_folio_branch(branch)
    except Exception as e:
        if branch == "main":
            raise
        logger.warning("Branch %s of the ontology does not load, using main: %s", branch, e)
        folio = _load_folio_branch("main")
        _folio_is_substitute = True
        return folio


def is_from_cache() -> bool:
    """Tell whether the loaded ontology came from a file of unknown age."""
    return _folio_from_cache


def is_substitute() -> bool:
    """Tell whether the next update check has to fetch the ontology in any case."""
    return _folio_is_substitute


def _load_folio_branch(branch: str) -> FOLIO:
    """Load one branch of the ontology, and replace a cached file that does not load."""
    global _folio_from_cache
    _folio_from_cache = False
    cached = False
    try:
        cached = bool(FOLIO.load_cache(github_repo_branch=branch))
        folio = SearchableFOLIO(github_repo_branch=branch)
        _folio_from_cache = cached
        return folio
    except Exception as e:
        # A file cut off inside a character cannot even be read, so it is damaged too.
        if not isinstance(e, UnicodeDecodeError) and not cached:
            raise
        # The library rewrites the file at each start, so a start that ends early cuts it off.
        logger.warning("The cached ontology does not load, downloading it again: %s", e)
        from app.services.owl_update_service import download_folio

        return download_folio(branch)


def get_folio_status() -> FolioStatus:
    """Return whether FOLIO is loaded and basic stats."""
    return FolioStatus(
        loaded=_folio_instance is not None,
        concept_count=len(_folio_instance.classes) if _folio_instance else 0,
        loading=_folio_loading,
        error=_folio_error,
    )


async def warmup_folio() -> FolioStatus:
    """Trigger FOLIO loading in background thread. Returns current status."""
    loop = asyncio.get_event_loop()
    try:
        await loop.run_in_executor(None, get_folio)
    except Exception:
        pass  # Error captured in _folio_error
    # Clear cached branch-level data so new OWL data is picked up
    _resolve_branch_level_hashes.cache_clear()
    _get_branch_level_labels.cache_clear()
    return get_folio_status()


def reload_folio(new_instance: FOLIO) -> None:
    """Hot-swap the FOLIO singleton with a new instance. Thread-safe."""
    global _folio_loading, _folio_error, _folio_from_cache, _folio_is_substitute
    with _folio_lock:
        _publish_folio(new_instance)
        _folio_from_cache = False
        _folio_is_substitute = False
        _folio_error = None
        _folio_loading = False
    # Clear ALL derived caches
    _resolve_branch_level_hashes.cache_clear()
    _get_branch_level_labels.cache_clear()
    logger.info("FOLIO instance hot-swapped: %d classes", len(new_instance.classes))


def get_branch_for_class(folio: FOLIO, iri_hash: str) -> str:
    """Walk parent chain to find which branch a class belongs to. Cached."""
    # An update may replace these while a search still uses the previous ontology,
    # whose answers do not belong in the new cache.
    cache, roots = _branch_cache, _branch_root_iris
    if folio is not _folio_instance:
        cache = {}
    if iri_hash in cache:
        return cache[iri_hash]

    # Check if this IS a branch root
    if iri_hash in roots:
        cache[iri_hash] = roots[iri_hash]
        return roots[iri_hash]

    owl_class = folio[iri_hash]
    if not owl_class or not owl_class.sub_class_of:
        cache[iri_hash] = "Unknown"
        return "Unknown"

    # Walk up the parent chain (max 20 levels to avoid infinite loops)
    visited: set[str] = {iri_hash}
    current_parents = owl_class.sub_class_of

    for _ in range(20):
        if not current_parents:
            break

        next_parents: list[str] = []
        for parent_iri in current_parents:
            parent_hash = _extract_iri_hash(parent_iri)
            if parent_hash in visited:
                continue
            visited.add(parent_hash)

            if parent_hash in roots:
                branch_name = roots[parent_hash]
                cache[iri_hash] = branch_name
                return branch_name

            parent_class = folio[parent_hash]
            if parent_class and parent_class.sub_class_of:
                next_parents.extend(parent_class.sub_class_of)

        current_parents = next_parents

    cache[iri_hash] = "Unknown"
    return "Unknown"


def _build_hierarchy_path(folio: FOLIO, iri_hash: str) -> list[HierarchyPathEntry]:
    """Build hierarchy path from root branch down to this class."""
    path: list[HierarchyPathEntry] = []
    owl_class = folio[iri_hash]
    if not owl_class:
        return path

    current = owl_class
    visited: set[str] = set()
    while current and len(path) < 10:
        current_hash = _extract_iri_hash(current.iri)
        if current_hash in visited:
            break
        visited.add(current_hash)
        path.append(HierarchyPathEntry(
            label=current.label or current_hash,
            iri_hash=current_hash,
        ))

        if current_hash in _branch_root_iris:
            break

        if current.sub_class_of:
            parent_hash = _extract_iri_hash(current.sub_class_of[0])
            current = folio[parent_hash]
        else:
            break

    path.reverse()
    return path


def _get_all_parents(folio: FOLIO, iri_hash: str) -> list[HierarchyPathEntry]:
    """Return all immediate parents of a class (for polyhierarchy DAG display)."""
    owl_class = folio[iri_hash]
    if not owl_class or not owl_class.sub_class_of:
        return []

    owl_thing = "http://www.w3.org/2002/07/owl#Thing"
    parents: list[HierarchyPathEntry] = []
    for parent_iri in owl_class.sub_class_of:
        if parent_iri == owl_thing:
            continue
        parent_hash = _extract_iri_hash(parent_iri)
        parent_class = folio[parent_hash]
        if parent_class:
            parents.append(HierarchyPathEntry(
                label=parent_class.label or parent_hash,
                iri_hash=parent_hash,
            ))
    parents.sort(key=lambda e: e.label)
    return parents


def _see_also_within_branch(
    folio: FOLIO,
    item_text: str,
    branch_hashes: set[str],
    existing_hashes: set[str],
    source_threshold: float = 50.0,
    max_seeds: int = 10,
    max_parent_depth: int = 2,
) -> list[tuple[str, object, float]]:
    """Find cross-branch see_also references pointing into a target branch.

    Algorithm:
    1. Unscoped fuzzy search to find seed concepts anywhere in the ontology
    2. For each high-scoring seed, check see_also links (and parent see_also links)
    3. Keep only targets that land in branch_hashes and aren't already found

    Returns list of (iri_hash, owl_class, score) tuples.
    Only called from mandatory-specific code paths — does NOT touch search_candidates().
    """
    content = _content_words(item_text)
    if not content:
        content = set(_tokenize(item_text))

    # Step 1: Unscoped fuzzy search for seed concepts
    raw_seeds: dict[str, object] = {}
    for owl_class, _ in folio.search_by_label(item_text, include_alt_labels=True, limit=25):
        h = _extract_iri_hash(owl_class.iri)
        if h not in raw_seeds:
            raw_seeds[h] = owl_class

    for word in sorted(content, key=lambda w: (-len(w), w)):
        if len(word) >= 3:
            for owl_class, _ in folio.search_by_label(word, include_alt_labels=True, limit=15):
                h = _extract_iri_hash(owl_class.iri)
                if h not in raw_seeds:
                    raw_seeds[h] = owl_class

    # Step 2: Score seeds and keep top ones above threshold
    scored_seeds: list[tuple[str, object, float]] = []
    for iri_hash, owl_class in raw_seeds.items():
        score = _compute_relevance_score(
            content,
            item_text,
            owl_class.label or iri_hash,
            owl_class.definition,
            owl_class.alternative_labels or [],
            preferred_label=owl_class.preferred_label,
        )
        if score >= source_threshold:
            scored_seeds.append((iri_hash, owl_class, score))

    scored_seeds.sort(key=lambda x: x[2], reverse=True)
    scored_seeds = scored_seeds[:max_seeds]

    # Step 3: Traverse see_also links from seeds and their parents
    owl_thing = "http://www.w3.org/2002/07/owl#Thing"
    found: dict[str, tuple[object, float]] = {}

    for seed_hash, seed_class, seed_score in scored_seeds:
        # Check see_also on seed itself (depth 0)
        nodes_to_check: list[tuple[object, int]] = [(seed_class, 0)]

        # Walk parents up to max_parent_depth
        visited: set[str] = {seed_hash}
        current_parents: list[tuple[str, int]] = []
        if seed_class.sub_class_of:
            for parent_iri in seed_class.sub_class_of:
                if parent_iri == owl_thing:
                    continue
                ph = _extract_iri_hash(parent_iri)
                if ph not in visited:
                    current_parents.append((ph, 1))
                    visited.add(ph)

        for parent_hash, depth in current_parents:
            if depth > max_parent_depth:
                continue
            parent_class = folio[parent_hash]
            if parent_class is None:
                continue
            nodes_to_check.append((parent_class, depth))
            # Enqueue grandparents
            if depth < max_parent_depth and parent_class.sub_class_of:
                for gp_iri in parent_class.sub_class_of:
                    if gp_iri == owl_thing:
                        continue
                    gph = _extract_iri_hash(gp_iri)
                    if gph not in visited:
                        current_parents.append((gph, depth + 1))
                        visited.add(gph)

        # Check see_also on each node
        for node_class, depth in nodes_to_check:
            if not hasattr(node_class, 'see_also') or not node_class.see_also:
                continue
            for sa_iri in node_class.see_also:
                sa_hash = _extract_iri_hash(sa_iri)
                if sa_hash not in branch_hashes:
                    continue
                if sa_hash in existing_hashes:
                    continue
                sa_class = folio[sa_hash]
                if sa_class is None:
                    continue
                # Score: source_score * 0.70 * (0.85 ^ depth)
                sa_score = round(seed_score * 0.70 * (0.85 ** depth), 1)
                if sa_hash not in found or sa_score > found[sa_hash][1]:
                    found[sa_hash] = (sa_class, sa_score)

    results = [(h, cls, score) for h, (cls, score) in found.items()]
    results.sort(key=lambda x: x[2], reverse=True)
    return results


def _spacy_word_similarity(word_a: str, word_b: str) -> float:
    """Vector-similarity seam handed to the library scorer.

    folio_resolve.scoring is dependency-free by design: it takes word similarity as a callable
    so the core never imports spaCy. folio-mapper fills the seam with its lazy-loaded spaCy
    helper, which returns 0.0 when spaCy (or its vector model) is unavailable — so the vector
    fallback degrades to the pure character-based path exactly as before.
    """
    from app.services.nlp import word_similarity

    return word_similarity(word_a, word_b)


def _is_other_script(char: str) -> bool:
    """True for a letter outside the Latin alphabet, such as 刑 or क."""
    return char.isalpha() and ord(char) > 0x24F and not 0x1E00 <= ord(char) <= 0x1EFF


_UNSPACED = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]+")


def _other_script_parts(text: str) -> set[str]:
    """Return the words of a text that are not in Latin script.

    Chinese and Japanese put no spaces between words, so pairs of characters stand in.
    """
    parts: set[str] = set()
    for word in text.casefold().split():
        for run in _UNSPACED.findall(word):
            parts.update(run[i : i + 2] for i in range(max(len(run) - 1, 1)))
        word = _UNSPACED.sub("", word).strip(".,;:!?()[]\"'/-–—")
        if any(map(_is_other_script, word)):
            parts.add(word)
    return parts


def _other_script_score(term: str, synonyms: list[str]) -> float:
    """Score a term against FOLIO's translations in the same script.

    The library reads only the letters A to Z, so such a term scored zero even when it
    was the translation itself. A full match counts as much as one in Latin script: 82.
    """
    wanted = _other_script_parts(term)
    if not wanted:
        return 0.0
    best = 0.0
    for synonym in synonyms:
        parts = _other_script_parts(synonym) if not synonym.isascii() else None
        if parts:
            best = max(best, 2 * len(wanted & parts) / (len(wanted) + len(parts)))
    return round(best * 82, 1)


def _compute_relevance_score(
    query_content: set[str],
    query_full: str,
    label: str,
    definition: str | None,
    synonyms: list[str],
    preferred_label: str | None = None,
) -> float:
    """Score 0-100 based on word overlap between query and candidate.

    Thin binding of ``folio_resolve.scoring.compute_relevance_score`` (which folio-mapper
    donated) to this repo's spaCy vector seam. The scoring policy itself — exact-match
    short-circuit, containment floors, preferred-label/synonym/definition bands and the
    specificity penalty — now lives in the library.
    """
    score = _lib_compute_relevance_score(
        query_content,
        query_full,
        label,
        definition,
        synonyms,
        preferred_label=preferred_label,
        use_vectors=True,
        word_similarity=_spacy_word_similarity,
    )
    return score if query_full.isascii() else max(score, _other_script_score(query_full, synonyms))


# Characters that text copied from PDFs, Word, or web pages carries without showing them.
# A soft hyphen, a word joiner, and a byte-order mark can sit inside a word. A zero-width
# space separates words. The marks ™ and ℠ would become the letters "TM" and "SM" below,
# which hides the word before them.
_CLEANED = dict.fromkeys(map(ord, "\u00ad\u2060\ufeff")) | dict.fromkeys(map(ord, "\u200b™℠"), " ")


def _searchable_term(folio: FOLIO, term: str) -> str:
    """Return the term in the characters that FOLIO's labels use.

    Most labels write names without accents ("Quebec"), but some labels and many
    translations keep them. The spelling with the closer match wins.
    """
    if term.isascii():
        return term
    term = " ".join(unicodedata.normalize("NFKC", term.translate(_CLEANED)).split())
    plain = "".join(
        char for char in unicodedata.normalize("NFD", term) if not unicodedata.combining(char)
    )
    plain = unicodedata.normalize("NFC", plain)
    if plain == term:
        return term

    def closest(text: str) -> float:
        return next((score for _, score in folio.search_by_label(text, limit=25)), 0)

    return plain if closest(plain) > closest(term) else term


def _generate_search_terms(term: str) -> list[str]:
    """Generate search terms: full phrase, sub-phrases, content words, expansions.

    The deterministic part (phrase + sub-phrase windows + content words +
    ``LEGAL_TERM_EXPANSIONS`` compounds) comes from
    ``folio_resolve.scoring.generate_search_terms``. folio-mapper then appends its optional
    spaCy layer — similar-word expansion plus the cross-combination of those similar words with
    another content word's expansion suffixes ("surgery malpractice") — which the library
    deliberately leaves to consumers so its core stays spaCy-free.
    """
    terms = _lib_generate_search_terms(term)

    from app.services.nlp import is_available as nlp_available, similar_words

    if nlp_available():
        content = _content_words(term)
        similar_map: dict[str, list[str]] = {}
        for w in sorted(content):
            sims = similar_words(w, top_n=3, threshold=0.5)
            if sims:
                sim_words = [sw for sw, _ in sims if sw not in SEARCH_STOPWORDS]
                similar_map[w] = sim_words
                for sw in sim_words:
                    terms.append(sw)  # standalone: "surgery"

        # Cross-combine: spaCy-derived word + other word's LEGAL_TERM_EXPANSIONS
        for orig_word, sim_words_list in similar_map.items():
            for other_word in sorted(content):
                if other_word == orig_word:
                    continue
                suffixes = LEGAL_TERM_EXPANSIONS.get(other_word)
                if suffixes:
                    for sw in sim_words_list:
                        for suffix in suffixes:
                            terms.append(f"{sw} {suffix}")  # "surgery malpractice"

        # Deduplicate preserving order (the library already deduped its own terms)
        seen: set[str] = set()
        deduped: list[str] = []
        for t in terms:
            tl = t.lower()
            if tl not in seen:
                seen.add(tl)
                deduped.append(t)
        terms = deduped

    return terms


def lookup_concept(iri_hash: str) -> FolioCandidate | None:
    """Look up a single FOLIO concept by IRI hash and return full details."""
    folio = get_folio()
    owl_class = folio[iri_hash]
    if not owl_class:
        return None

    branch_name = get_branch_for_class(folio, iri_hash)

    return FolioCandidate(
        label=owl_class.label or iri_hash,
        iri=owl_class.iri,
        iri_hash=iri_hash,
        definition=owl_class.definition,
        synonyms=owl_class.alternative_labels or [],
        branch=branch_name,
        branch_color=get_branch_color(branch_name),
        hierarchy_path=_build_hierarchy_path(folio, iri_hash),
        score=-1,
    )


def lookup_concept_detail(iri_hash: str) -> ConceptDetail | None:
    """Look up a FOLIO concept with extended detail: children, siblings, related, examples, translations."""
    folio = get_folio()
    owl_class = folio[iri_hash]
    if not owl_class:
        return None

    branch_name = get_branch_for_class(folio, iri_hash)

    # Children: classes where this concept is the parent
    children: list[HierarchyPathEntry] = []
    if owl_class.parent_class_of:
        for child_iri in owl_class.parent_class_of:
            child_hash = _extract_iri_hash(child_iri)
            child_class = folio[child_hash]
            if child_class:
                children.append(HierarchyPathEntry(
                    label=child_class.label or child_hash,
                    iri_hash=child_hash,
                ))
    children.sort(key=lambda e: e.label)

    # Siblings: other children of this concept's first parent (excluding self)
    siblings: list[HierarchyPathEntry] = []
    if owl_class.sub_class_of:
        parent_hash = _extract_iri_hash(owl_class.sub_class_of[0])
        parent_class = folio[parent_hash]
        if parent_class and parent_class.parent_class_of:
            for sibling_iri in parent_class.parent_class_of:
                sibling_hash = _extract_iri_hash(sibling_iri)
                if sibling_hash == iri_hash:
                    continue
                sibling_class = folio[sibling_hash]
                if sibling_class:
                    siblings.append(HierarchyPathEntry(
                        label=sibling_class.label or sibling_hash,
                        iri_hash=sibling_hash,
                    ))
    siblings.sort(key=lambda e: e.label)

    # Related: see_also links
    related: list[HierarchyPathEntry] = []
    if hasattr(owl_class, 'see_also') and owl_class.see_also:
        for related_iri in owl_class.see_also:
            related_hash = _extract_iri_hash(related_iri)
            related_class = folio[related_hash]
            if related_class:
                related.append(HierarchyPathEntry(
                    label=related_class.label or related_hash,
                    iri_hash=related_hash,
                ))
    related.sort(key=lambda e: e.label)

    # Examples and translations
    examples = list(owl_class.examples) if hasattr(owl_class, 'examples') and owl_class.examples else []
    translations = dict(owl_class.translations) if hasattr(owl_class, 'translations') and owl_class.translations else {}

    return ConceptDetail(
        label=owl_class.label or iri_hash,
        iri=owl_class.iri,
        iri_hash=iri_hash,
        definition=owl_class.definition,
        synonyms=owl_class.alternative_labels or [],
        branch=branch_name,
        branch_color=get_branch_color(branch_name),
        hierarchy_path=_build_hierarchy_path(folio, iri_hash),
        score=-1,
        all_parents=_get_all_parents(folio, iri_hash),
        children=children,
        siblings=siblings,
        related=related,
        examples=examples,
        translations=translations,
    )


def build_entity_graph(
    iri_hash: str,
    ancestors_depth: int = 2,
    descendants_depth: int = 2,
    max_nodes: int = 200,
    include_see_also: bool = True,
    max_see_also_per_node: int = 5,
) -> EntityGraphResponse | None:
    """Build a multi-hop graph around a FOLIO concept via BFS."""
    folio = get_folio()
    owl_class = folio[iri_hash]
    if not owl_class:
        return None

    owl_thing = "http://www.w3.org/2002/07/owl#Thing"
    visited: dict[str, GraphNode] = {}
    edges: list[GraphEdge] = {}
    edge_ids: set[str] = set()
    total_discovered = 0

    def _make_node(h: str, depth: int) -> GraphNode | None:
        if h in visited:
            return visited[h]
        oc = folio[h]
        if not oc:
            return None
        total_discovered_ref[0] += 1
        if len(visited) >= max_nodes:
            return None
        branch_name = get_branch_for_class(folio, h)
        node = GraphNode(
            id=h,
            label=oc.label or h,
            iri=oc.iri,
            definition=oc.definition,
            branch=branch_name,
            branch_color=get_branch_color(branch_name),
            is_focus=(h == iri_hash),
            is_branch_root=(h in _branch_root_iris),
            depth=depth,
        )
        visited[h] = node
        return node

    def _add_edge(source: str, target: str, edge_type: str, label: str | None = None) -> None:
        eid = f"{source}->{target}:{edge_type}"
        if eid in edge_ids:
            return
        edge_ids.add(eid)
        edges.append(GraphEdge(id=eid, source=source, target=target, edge_type=edge_type, label=label))

    # Mutable counter for total discovered (including beyond max_nodes)
    total_discovered_ref = [0]
    edges = []

    # Create focus node
    focus_node = _make_node(iri_hash, 0)
    if not focus_node:
        return None

    # BFS upward (ancestors): child -> parent edges become parent -> child in subClassOf direction
    ancestor_queue: list[tuple[str, int]] = [(iri_hash, 0)]
    ancestor_visited: set[str] = {iri_hash}
    while ancestor_queue:
        current_hash, current_depth = ancestor_queue.pop(0)
        if current_depth >= ancestors_depth:
            continue
        current_oc = folio[current_hash]
        if not current_oc or not current_oc.sub_class_of:
            continue
        for parent_iri in current_oc.sub_class_of:
            if parent_iri == owl_thing:
                continue
            parent_hash = _extract_iri_hash(parent_iri)
            parent_node = _make_node(parent_hash, -(current_depth + 1))
            if parent_node is None:
                continue
            # Edge: parent --subClassOf--> child (parent is superclass)
            _add_edge(parent_hash, current_hash, "subClassOf")
            if parent_hash not in ancestor_visited:
                ancestor_visited.add(parent_hash)
                ancestor_queue.append((parent_hash, current_depth + 1))

    # BFS downward (descendants)
    descendant_queue: list[tuple[str, int]] = [(iri_hash, 0)]
    descendant_visited: set[str] = {iri_hash}
    while descendant_queue:
        current_hash, current_depth = descendant_queue.pop(0)
        if current_depth >= descendants_depth:
            continue
        current_oc = folio[current_hash]
        if not current_oc or not current_oc.parent_class_of:
            continue
        for child_iri in current_oc.parent_class_of:
            child_hash = _extract_iri_hash(child_iri)
            child_node = _make_node(child_hash, current_depth + 1)
            if child_node is None:
                continue
            _add_edge(current_hash, child_hash, "subClassOf")
            if child_hash not in descendant_visited:
                descendant_visited.add(child_hash)
                descendant_queue.append((child_hash, current_depth + 1))

    # Collect rdfs:seeAlso cross-links for all visited nodes
    see_also_nodes: list[str] = []
    if include_see_also:
        for node_hash in list(visited.keys()):
            oc = folio[node_hash]
            if not oc or not hasattr(oc, "see_also") or not oc.see_also:
                continue
            sa_count = 0
            for related_iri in oc.see_also:
                if sa_count >= max_see_also_per_node:
                    break
                related_hash = _extract_iri_hash(related_iri)
                # Only add seeAlso edges between nodes already in the graph,
                # or create the target node if we have room
                was_new = related_hash not in visited
                if was_new:
                    related_node = _make_node(related_hash, 0)
                    if related_node is None:
                        continue
                    see_also_nodes.append(related_hash)
                # Deduplicate bidirectional: use sorted pair
                if node_hash < related_hash:
                    _add_edge(node_hash, related_hash, "seeAlso", "rdfs:seeAlso")
                else:
                    _add_edge(related_hash, node_hash, "seeAlso", "rdfs:seeAlso")
                sa_count += 1

    # BFS upward from seeAlso nodes to their branch roots
    if see_also_nodes:
        sa_ancestor_queue: list[tuple[str, int]] = [(h, 0) for h in see_also_nodes]
        sa_ancestor_visited: set[str] = set(see_also_nodes) | ancestor_visited
        while sa_ancestor_queue:
            current_hash, current_depth = sa_ancestor_queue.pop(0)
            if current_depth >= ancestors_depth:
                continue
            current_oc = folio[current_hash]
            if not current_oc or not current_oc.sub_class_of:
                continue
            for parent_iri in current_oc.sub_class_of:
                if parent_iri == owl_thing:
                    continue
                parent_hash = _extract_iri_hash(parent_iri)
                parent_node = _make_node(parent_hash, -(current_depth + 1))
                if parent_node is None:
                    continue
                _add_edge(parent_hash, current_hash, "subClassOf")
                if parent_hash not in sa_ancestor_visited:
                    sa_ancestor_visited.add(parent_hash)
                    sa_ancestor_queue.append((parent_hash, current_depth + 1))

    truncated = total_discovered_ref[0] > len(visited)

    return EntityGraphResponse(
        focus_iri_hash=iri_hash,
        focus_label=owl_class.label or iri_hash,
        focus_branch=get_branch_for_class(folio, iri_hash),
        nodes=list(visited.values()),
        edges=edges,
        truncated=truncated,
        total_concept_count=total_discovered_ref[0],
    )


def search_candidates(
    term: str,
    threshold: float = 0.3,
    max_per_branch: int = 10,
    use_bridging: bool = False,
    mandatory_branches: list[str] | None = None,
) -> list[FolioCandidate]:
    """Search FOLIO for candidates matching the given term.

    Uses multi-strategy search (label, prefix, definition) across the full
    phrase, sub-phrases, and individual content words, then re-scores based
    on actual word overlap rather than raw fuzzy-match scores.

    If mandatory_branches is provided, Phase 2.7 adds expanded recall for
    those branches: re-includes low-threshold raw candidates, see_also
    traversal, and branch-scoped embedding search.
    """
    folio = get_folio()
    term = _searchable_term(folio, term)

    # Loops over sets are sorted below. Python orders a set differently after each
    # start, and the order decides which of several equal scores a branch keeps.
    content_words = _content_words(term)
    if not content_words:
        # All words are stopwords; fall back to using all words
        content_words = set(_tokenize(term))

    search_terms = _generate_search_terms(term)

    # Phase 1: Gather raw candidates from multiple search strategies
    raw: dict[str, object] = {}  # iri_hash -> OWLClass (deduped)

    for st in search_terms:
        # Label search (fuzzy)
        for owl_class, _ in folio.search_by_label(st, include_alt_labels=True, limit=25):
            h = _extract_iri_hash(owl_class.iri)
            if h not in raw:
                raw[h] = owl_class

        # Prefix search (exact prefix)
        if len(st) >= 3:
            for owl_class in folio.search_by_prefix(st):
                h = _extract_iri_hash(owl_class.iri)
                if h not in raw:
                    raw[h] = owl_class

    # Stem prefix search: discover morphological variants by truncating content
    # words to their likely stem.  e.g., "defense" → prefix "defen" finds "Defendant"
    for cw in sorted(content_words):
        if len(cw) >= 6:
            stem = cw[: len(cw) - 2]
            for owl_class in folio.search_by_prefix(stem)[:50]:
                h = _extract_iri_hash(owl_class.iri)
                if h not in raw:
                    raw[h] = owl_class

    # Definition search (catches concepts that mention the term in their definition)
    def_terms = [term]
    cw_phrase = " ".join(sorted(content_words))
    if cw_phrase.lower() != term.lower():
        def_terms.append(cw_phrase)
    for st in def_terms:
        if len(st) >= 3:
            for owl_class, _ in folio.search_by_definition(st, limit=20):
                h = _extract_iri_hash(owl_class.iri)
                if h not in raw:
                    raw[h] = owl_class

    # Phase 1b: Branch-signaled suffix search (ADDITIVE ONLY)
    # Expansion suffixes like "claim" strongly predict which branch is relevant
    # (90% of "claim" concepts are in Objectives). Search them as standalone
    # terms and ADD results from the signaled branch to the raw pool.
    # This does NOT affect results from other branches found in Phase 1.
    for w in sorted(content_words):
        suffixes = LEGAL_TERM_EXPANSIONS.get(w)
        if not suffixes:
            continue
        for suffix in suffixes:
            signal_branch = BRANCH_SIGNAL_WORDS.get(suffix)
            if not signal_branch:
                continue
            for owl_class, _ in folio.search_by_label(suffix, include_alt_labels=True, limit=25):
                h = _extract_iri_hash(owl_class.iri)
                if h in raw:
                    continue
                if get_branch_for_class(folio, h) == signal_branch:
                    raw[h] = owl_class

    logger.debug("search_candidates(%r): %d raw candidates from search", term, len(raw))

    # Phase 2: Re-score all candidates using word-overlap scoring
    # A score of 0 means that a fuzzy search found it by its letters alone, as in
    # "Strafrecht" and "Juvenile Law". Scores have one decimal, so this leaves only 0 out.
    min_score = max(threshold * 100, 0.1)
    scored: list[tuple[str, object, float]] = []

    for iri_hash, owl_class in raw.items():
        score = _compute_relevance_score(
            content_words,
            term,
            owl_class.label or iri_hash,
            owl_class.definition,
            owl_class.alternative_labels or [],
            preferred_label=owl_class.preferred_label,
        )
        if score >= min_score:
            scored.append((iri_hash, owl_class, score))

    # Phase 2.1: Expansion re-scoring — re-score candidates against expanded
    # queries (e.g. "litigation practice") so that exact-match labels aren't
    # crowded out by partial-overlap scores against the original query.
    expansion_queries: list[tuple[set[str], str]] = []
    for w in sorted(content_words):
        suffixes = LEGAL_TERM_EXPANSIONS.get(w)
        if suffixes:
            for suffix in suffixes:
                eq = f"{w} {suffix}"
                expansion_queries.append((_content_words(eq), eq))

    # Also re-score against spaCy cross-expansion terms (e.g. "surgery malpractice")
    from app.services.nlp import is_available as nlp_available, similar_words
    if nlp_available():
        for w in sorted(content_words):
            sims = similar_words(w, top_n=3, threshold=0.5)
            sim_words = [sw for sw, _ in sims if sw not in SEARCH_STOPWORDS]
            for other_w in sorted(content_words):
                if other_w == w:
                    continue
                suffixes = LEGAL_TERM_EXPANSIONS.get(other_w)
                if suffixes:
                    for sw in sim_words:
                        for suffix in suffixes:
                            eq = f"{sw} {suffix}"
                            expansion_queries.append((_content_words(eq), eq))

    if expansion_queries:
        best_scores: dict[str, float] = {h: s for h, _, s in scored}
        # Also re-score candidates that were below threshold against original
        for iri_hash, owl_class in raw.items():
            for eq_content, eq_full in expansion_queries:
                exp_score = _compute_relevance_score(
                    eq_content,
                    eq_full,
                    owl_class.label or iri_hash,
                    owl_class.definition,
                    owl_class.alternative_labels or [],
                    preferred_label=owl_class.preferred_label,
                )
                if exp_score >= min_score and exp_score > best_scores.get(iri_hash, 0):
                    best_scores[iri_hash] = exp_score

        # Rebuild scored list with best scores
        scored_map: dict[str, tuple[str, object, float]] = {
            h: (h, c, s) for h, c, s in scored
        }
        for iri_hash, new_score in best_scores.items():
            if iri_hash in scored_map:
                _, owl_class, old_score = scored_map[iri_hash]
                if new_score > old_score:
                    scored_map[iri_hash] = (iri_hash, owl_class, new_score)
            elif new_score >= min_score:
                # Candidate was below threshold before but now qualifies
                scored_map[iri_hash] = (iri_hash, raw[iri_hash], new_score)

        scored = list(scored_map.values())

    # Phase 2.5: Surface ancestor concepts of high-scoring matches
    # (e.g., "Dog Bite Strict Liability" → parent "Personal Injury and Tort Law")
    ancestor_scores: dict[str, float] = {}
    for iri_hash, owl_class, score in scored:
        if score < 50:
            continue
        current = owl_class
        for depth in range(1, 4):
            if not current or not current.sub_class_of:
                break
            parent_hash = _extract_iri_hash(current.sub_class_of[0])
            if parent_hash in _branch_root_iris:
                break  # Don't surface branch roots as candidates
            if parent_hash not in raw:
                parent_score = score * (0.6 ** depth)
                if parent_score >= min_score:
                    ancestor_scores[parent_hash] = max(
                        ancestor_scores.get(parent_hash, 0), parent_score
                    )
            current = folio[parent_hash]

    for parent_hash, pscore in ancestor_scores.items():
        parent_class = folio[parent_hash]
        if parent_class:
            scored.append((parent_hash, parent_class, round(pscore, 1)))

    # Phase 2.6: Cross-branch keyword bridging (non-LLM path only)
    # When concepts are found, use their ancestor labels as additional search
    # terms to discover related concepts in branches that had NO direct results.
    # Skipped when LLM pipeline is active — the LLM handles semantic mapping.
    # e.g. "DUI/DWI Defense" → finds "Driving Under the Influence" (Objectives)
    #   → parent "Criminal Misdemeanor Offenses" → search "criminal" → "Criminal Law" (Area of Law)
    if use_bridging:
        existing_hashes = {h for h, _, _ in scored}
        bridged: dict[str, float] = {}
        searched_words: set[str] = set()
        bridge_sources = sorted(
            [(h, c, s) for h, c, s in scored if s >= 20],
            key=lambda x: x[2], reverse=True,
        )[:15]
        for iri_hash, owl_class, score in bridge_sources:
            current = owl_class
            for depth in range(1, 3):
                if not current or not current.sub_class_of:
                    break
                parent_hash = _extract_iri_hash(current.sub_class_of[0])
                if parent_hash in _branch_root_iris:
                    break
                parent_class = folio[parent_hash]
                if not parent_class:
                    break
                parent_label = parent_class.label or ""
                parent_words = _content_words(parent_label)
                for pw in sorted(parent_words):
                    if len(pw) < 4 or pw in searched_words:
                        continue
                    searched_words.add(pw)
                    for found_class, _ in folio.search_by_label(pw, include_alt_labels=True, limit=50):
                        fh = _extract_iri_hash(found_class.iri)
                        if fh in existing_hashes or fh in bridged:
                            continue
                        found_label_words = _content_words(found_class.label or "")
                        if pw in found_label_words:
                            bridge_score = round(score * (0.60 ** depth), 1)
                            if bridge_score >= min_score:
                                bridged[fh] = max(bridged.get(fh, 0), bridge_score)
                current = parent_class

        for bh, bscore in bridged.items():
            bridged_class = folio[bh]
            if bridged_class:
                scored.append((bh, bridged_class, bscore))

    # Phase 2.7: Mandatory Branch Expansion
    # Same scoring as non-mandatory, but with additional search strategies
    # to ensure mandatory branches have adequate recall.
    _MANDATORY_EMBEDDING_MAX = 65.0
    mandatory_set = set(mandatory_branches) if mandatory_branches else set()
    if mandatory_set:
        scored_hashes = {h for h, _, _ in scored}
        for branch_name in sorted(mandatory_set):
            branch_hashes = _resolve_branch_children(folio, branch_name)
            if branch_hashes is None:
                continue
            existing_in_branch = {h for h in scored_hashes if h in branch_hashes}

            # 2.7a: Re-include raw candidates below normal threshold
            for iri_hash, owl_class in raw.items():
                if iri_hash in branch_hashes and iri_hash not in existing_in_branch:
                    score = _compute_relevance_score(
                        content_words,
                        term,
                        owl_class.label or iri_hash,
                        owl_class.definition,
                        owl_class.alternative_labels or [],
                        preferred_label=owl_class.preferred_label,
                    )
                    if score >= 10:  # Permissive threshold for mandatory
                        scored.append((iri_hash, owl_class, score))
                        existing_in_branch.add(iri_hash)
                        scored_hashes.add(iri_hash)

            # 2.7b: See_also traversal (cross-branch OWL references)
            sa_results = _see_also_within_branch(folio, term, branch_hashes, existing_in_branch)
            for iri_hash, owl_class, score in sa_results:
                if iri_hash not in existing_in_branch:
                    scored.append((iri_hash, owl_class, score))
                    existing_in_branch.add(iri_hash)
                    scored_hashes.add(iri_hash)

            # 2.7c: Case-insensitive prefix search (mandatory branches only)
            # search_by_prefix is case-sensitive (FOLIO trie stores title-case labels),
            # but search terms are lowercased by _tokenize(). Try title-case variants
            # ONLY for mandatory branches to boost recall without adding false positives
            # to non-mandatory branches. See: alea-institute/folio-python#15
            for st in search_terms:
                if len(st) >= 3:
                    title_st = st.capitalize()
                    if title_st != st:  # Only if capitalize actually changes it
                        for owl_class in folio.search_by_prefix(title_st):
                            h = _extract_iri_hash(owl_class.iri)
                            if h in branch_hashes and h not in existing_in_branch:
                                score = _compute_relevance_score(
                                    content_words, term,
                                    owl_class.label or h,
                                    owl_class.definition,
                                    owl_class.alternative_labels or [],
                                    preferred_label=owl_class.preferred_label,
                                )
                                if score >= 10:
                                    scored.append((h, owl_class, score))
                                    existing_in_branch.add(h)
                                    scored_hashes.add(h)
            for cw in sorted(content_words):
                if len(cw) >= 6:
                    stem = cw[: len(cw) - 2].capitalize()
                    for owl_class in folio.search_by_prefix(stem)[:50]:
                        h = _extract_iri_hash(owl_class.iri)
                        if h in branch_hashes and h not in existing_in_branch:
                            score = _compute_relevance_score(
                                content_words, term,
                                owl_class.label or h,
                                owl_class.definition,
                                owl_class.alternative_labels or [],
                                preferred_label=owl_class.preferred_label,
                            )
                            if score >= 10:
                                scored.append((h, owl_class, score))
                                existing_in_branch.add(h)
                                scored_hashes.add(h)

            # 2.7d: Embedding search within branch (semantic matches)
            try:
                from app.services.embedding.service import get_embedding_index

                embedding_index = get_embedding_index()
                if embedding_index is not None:
                    emb_results = embedding_index.query(term, top_k=15, branch_filter={branch_name})
                    for emb_hash, _, cosine_score in emb_results:
                        if emb_hash in existing_in_branch:
                            continue
                        clamped = max(0.0, min(1.0, cosine_score))
                        scaled = round(clamped * _MANDATORY_EMBEDDING_MAX, 1)
                        if scaled < 15:
                            continue
                        owl_class = folio[emb_hash]
                        if owl_class:
                            scored.append((emb_hash, owl_class, scaled))
                            existing_in_branch.add(emb_hash)
                            scored_hashes.add(emb_hash)
            except ImportError:
                pass
            except Exception as e:
                logger.warning("Mandatory embedding search failed for branch %s: %s", branch_name, e)

    # Phase 2.7e: Structural embedding search — broad category matches from L1+L2
    # Queries embedding index against ONLY L1+L2 concepts for ALL branches.
    # Mandatory branches get a score boost. No LLM needed.
    _STRUCTURAL_MANDATORY_MAX = 65.0
    _STRUCTURAL_NON_MANDATORY_MAX = 55.0
    scored_dict = {h for h, _, _ in scored}
    try:
        from app.services.embedding.service import get_embedding_index

        embedding_index = get_embedding_index()
        if embedding_index is not None:
            # Collect L1+L2 hashes for all branches
            all_level_hashes: set[str] = set()
            for bn in _get_all_branch_names():
                level_hashes = _resolve_branch_level_hashes(bn, max_depth=2)
                if level_hashes:
                    all_level_hashes.update(level_hashes)

            if all_level_hashes:
                structural_results = embedding_index.query_all_branches(
                    term, top_k_per_branch=5, concept_filter=all_level_hashes,
                )

                structural_added = 0
                for struct_branch, hits in structural_results.items():
                    for emb_hash, emb_label, cosine_score in hits:
                        if emb_hash in scored_dict:
                            continue
                        clamped = max(0.0, min(1.0, cosine_score))
                        scale = _STRUCTURAL_MANDATORY_MAX if struct_branch in mandatory_set else _STRUCTURAL_NON_MANDATORY_MAX
                        scaled_score = round(clamped * scale, 1)
                        if scaled_score < 15:
                            continue
                        owl_class = folio[emb_hash]
                        if owl_class:
                            scored.append((emb_hash, owl_class, scaled_score))
                            scored_dict.add(emb_hash)
                            structural_added += 1
                if structural_added > 0:
                    logger.info("search_candidates(%r): structural embedding added %d candidates", term, structural_added)
    except ImportError:
        pass
    except Exception as e:
        logger.warning("Structural embedding search failed: %s", e)

    # Sort by score descending
    scored.sort(key=lambda x: x[2], reverse=True)

    # Phase 3: Build FolioCandidate objects with per-branch limits
    candidates: list[FolioCandidate] = []
    branch_counts: dict[str, int] = {}

    for iri_hash, owl_class, score in scored:
        branch_name = get_branch_for_class(folio, iri_hash)
        if branch_name in EXCLUDED_BRANCHES:
            continue
        branch_limit = max_per_branch * 2 if branch_name in mandatory_set else max_per_branch
        count = branch_counts.get(branch_name, 0)
        if count >= branch_limit:
            continue
        branch_counts[branch_name] = count + 1

        candidates.append(
            FolioCandidate(
                label=owl_class.label or iri_hash,
                iri=owl_class.iri,
                iri_hash=iri_hash,
                definition=owl_class.definition,
                synonyms=owl_class.alternative_labels or [],
                branch=branch_name,
                branch_color=get_branch_color(branch_name),
                hierarchy_path=_build_hierarchy_path(folio, iri_hash),
                score=score,
            )
        )

    # Phase 4: Embedding-based semantic search — add candidates that keyword search missed
    # These get their own reserved slots (up to 3 per branch) beyond the keyword cap,
    # so semantic matches like "DUI" → "Driving Under the Influence" aren't crowded out.
    # Score ceiling (65) keeps embedding-only results below auto-select threshold (80).
    _EMBEDDING_SCORE_MAX = 65.0
    try:
        from app.services.embedding.service import get_embedding_index

        embedding_index = get_embedding_index()
        if embedding_index is not None:
            existing_hashes = {c.iri_hash for c in candidates}
            embedding_results = embedding_index.query(term, top_k=20)
            emb_branch_counts: dict[str, int] = {}
            embedding_added = 0
            for emb_hash, emb_label, cosine_score in embedding_results:
                if emb_hash in existing_hashes:
                    continue
                clamped = max(0.0, min(1.0, cosine_score))
                scaled_score = round(clamped * _EMBEDDING_SCORE_MAX, 1)
                if scaled_score < min_score:
                    continue
                emb_class = folio[emb_hash]
                if emb_class is None:
                    continue
                branch_name = get_branch_for_class(folio, emb_hash)
                if branch_name in EXCLUDED_BRANCHES:
                    continue
                emb_count = emb_branch_counts.get(branch_name, 0)
                emb_per_branch_cap = 6 if branch_name in mandatory_set else 3
                if emb_count >= emb_per_branch_cap:
                    continue
                emb_branch_counts[branch_name] = emb_count + 1
                candidates.append(
                    FolioCandidate(
                        label=emb_class.label or emb_hash,
                        iri=emb_class.iri,
                        iri_hash=emb_hash,
                        definition=emb_class.definition,
                        synonyms=emb_class.alternative_labels or [],
                        branch=branch_name,
                        branch_color=get_branch_color(branch_name),
                        hierarchy_path=_build_hierarchy_path(folio, emb_hash),
                        score=scaled_score,
                    )
                )
                existing_hashes.add(emb_hash)
                embedding_added += 1
            if embedding_added > 0:
                logger.info("search_candidates(%r): embedding added %d semantic candidates", term, embedding_added)
    except ImportError:
        pass
    except Exception as e:
        logger.warning("Embedding search failed in search_candidates: %s", e)

    return candidates


async def search_all_items(
    items: list[ParseItem],
    threshold: float = 0.3,
    max_per_branch: int = 10,
    mandatory_branches: list[str] | None = None,
    llm_config: "LLMConfig | None" = None,
    api_key: str | None = None,
) -> list[ItemMappingResult]:
    """Search FOLIO candidates for all input items.

    When llm_config is provided and mandatory_branches are set, runs LLM-assisted
    enhancement to find semantically related concepts that keyword search misses.
    """
    results: list[ItemMappingResult] = []

    for item in items:
        # Off the event loop, so status checks and other requests still get answers.
        candidates = await asyncio.to_thread(
            search_candidates, item.text, threshold, max_per_branch,
            use_bridging=True, mandatory_branches=mandatory_branches,
        )

        # Integrated LLM enhancement for mandatory branches
        if mandatory_branches and llm_config:
            llm_extra = await _llm_enhance_mandatory(
                item.text, mandatory_branches, candidates, llm_config, api_key,
            )
            candidates.extend(llm_extra)

        # Group candidates by branch
        branch_groups_dict: dict[str, list[FolioCandidate]] = {}
        for c in candidates:
            branch_groups_dict.setdefault(c.branch, []).append(c)

        branch_groups = [
            BranchGroup(
                branch=branch,
                branch_color=get_branch_color(branch),
                candidates=cands,
            )
            for branch, cands in sorted(branch_groups_dict.items())
        ]

        results.append(
            ItemMappingResult(
                item_index=item.index,
                item_text=item.text,
                branch_groups=branch_groups,
                total_candidates=len(candidates),
            )
        )

    return results


async def _llm_enhance_mandatory(
    item_text: str,
    mandatory_branches: list[str],
    existing_candidates: list[FolioCandidate],
    llm_config: "LLMConfig",
    api_key: str | None,
) -> list[FolioCandidate]:
    """LLM-assisted enhancement for mandatory branches — integrated into search pipeline.

    Asks the LLM to suggest concept labels for each mandatory branch, then searches
    FOLIO for those labels. This bridges semantic gaps where keyword/embedding search
    fails (e.g., "Motor Vehicle Accidents" → "Personal Injury and Tort Law").
    """
    from app.services.pipeline.mandatory_fallback import _llm_suggest_labels
    from app.services.pipeline.stage1_filter import _search_within_branch

    folio = get_folio()
    existing_hashes = {c.iri_hash for c in existing_candidates}
    new_candidates: list[FolioCandidate] = []

    for branch_name in mandatory_branches:
        branch_hashes = _resolve_branch_children(folio, branch_name)
        if branch_hashes is None:
            continue

        suggested_labels = await _llm_suggest_labels(
            item_text, branch_name, llm_config, api_key,
        )
        if not suggested_labels:
            continue

        content_words_set = _content_words(item_text)
        if not content_words_set:
            content_words_set = set(_tokenize(item_text))

        branch_new: dict[str, tuple[object, float]] = {}
        for label in suggested_labels:
            results = await asyncio.to_thread(
                _search_within_branch, folio, label, branch_hashes, threshold=0.05,
            )
            for iri_hash, owl_class, search_score in results:
                if iri_hash in existing_hashes:
                    continue

                rescore = _compute_relevance_score(
                    content_words_set,
                    item_text,
                    owl_class.label or iri_hash,
                    owl_class.definition,
                    owl_class.alternative_labels or [],
                    preferred_label=owl_class.preferred_label,
                )
                score = max(search_score, rescore)

                if iri_hash not in branch_new or score > branch_new[iri_hash][1]:
                    branch_new[iri_hash] = (owl_class, score)

        # Take top candidates per branch
        sorted_new = sorted(branch_new.items(), key=lambda x: x[1][1], reverse=True)
        for iri_hash, (owl_class, score) in sorted_new[:10]:
            branch = get_branch_for_class(folio, iri_hash)
            new_candidates.append(FolioCandidate(
                label=owl_class.label or iri_hash,
                iri=owl_class.iri,
                iri_hash=iri_hash,
                definition=owl_class.definition,
                synonyms=owl_class.alternative_labels or [],
                branch=branch,
                branch_color=get_branch_color(branch),
                hierarchy_path=_build_hierarchy_path(folio, iri_hash),
                score=score,
            ))
            existing_hashes.add(iri_hash)

    return new_candidates


def get_all_branches() -> list[BranchInfo]:
    """Get all available branches with concept counts."""
    folio = get_folio()
    branches_dict = folio.get_folio_branches(max_depth=16)

    result: list[BranchInfo] = []
    for ft_key, classes in branches_dict.items():
        # ft_key is like "FOLIOTypes.ACTOR_PLAYER"
        branch_key = ft_key.name if hasattr(ft_key, "name") else str(ft_key).split(".")[-1]
        display_name = get_branch_display_name(branch_key)
        if display_name in EXCLUDED_BRANCHES:
            continue
        color = get_branch_color(display_name)

        result.append(
            BranchInfo(
                name=display_name,
                color=color,
                concept_count=len(classes),
            )
        )

    result.sort(key=lambda b: b.name)
    return result
