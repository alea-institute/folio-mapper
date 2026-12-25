"""One item gets the same candidates after every start of the server."""

import json
import os
import subprocess
import sys
from pathlib import Path

SEARCH = """
import json, random
from unittest.mock import patch
from folio import FOLIO
from folio.models import OWLClass
from app.services import folio_service
from app.services.folio_search import SearchableFOLIO

THING = "http://www.w3.org/2002/07/owl#Thing"
WORDS = ("contract tort court superior county claim patent agreement lease vehicle dispute "
    "estate trust license merger appeal hearing motion").split()
rng = random.Random(7)
classes = [OWLClass(iri=f"https://e.org/B{b}", label=f"Branch {b}", sub_class_of=[THING]) for b in range(3)]
for i in range(900):
    parent = f"https://e.org/B{i % 3}" if i < 60 else f"https://e.org/R{rng.randrange(60)}"
    label = " ".join(rng.choices(WORDS, k=rng.randint(1, 3))).title()
    classes.append(OWLClass(iri=f"https://e.org/R{i}", label=label, sub_class_of=[parent]))
folio = SearchableFOLIO.__new__(SearchableFOLIO)
with patch.object(FOLIO, "__init__", lambda self: None):
    folio.__init__()
folio.classes = classes
folio.iri_to_index = {c.iri: i for i, c in enumerate(classes)}
folio.label_to_index, folio.alt_label_to_index = {}, {}
for i, c in enumerate(classes):
    folio.label_to_index.setdefault(c.label, []).append(i)
by_hash = {c.iri.rsplit("/", 1)[1]: c for c in classes}
with (
    patch.object(folio_service, "_folio_instance", folio),
    patch.object(SearchableFOLIO, "__getitem__", 
        lambda self, key: classes[key] if isinstance(key, int) else by_hash.get(key.rsplit("/", 1)[-1])),
    patch.object(SearchableFOLIO, "search_by_prefix",
        lambda self, p: [c for c in classes if c.label.lower().startswith(p.lower())]),
):
    found = folio_service.search_candidates(
        "Lease dispute", max_per_branch=1000, use_bridging=True,
        mandatory_branches=["Branch 0", "Branch 1"])
print(json.dumps([[c.iri_hash, c.score] for c in found]))
"""


def _search(hash_seed: int) -> list:
    result = subprocess.run(
        [sys.executable, "-c", SEARCH],
        env={**os.environ, "PYTHONHASHSEED": str(hash_seed)},
        cwd=Path(__file__).parents[1],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(result.stdout.splitlines()[-1])


def test_the_candidates_do_not_depend_on_the_hash_seed():
    first = _search(1)
    assert first
    for hash_seed in (2, 3, 4):
        assert _search(hash_seed) == first
