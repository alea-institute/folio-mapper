"""What still works, and what is said, while the ontology cannot load."""

import asyncio
import time

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.services import folio_service

EXPORT = {
    "rows": [
        {
            "item_index": 0,
            "source_text": "DUI Defense",
            "ancestry": ["Criminal"],
            "selected_concepts": [
                {
                    "label": "Criminal Law",
                    "iri": "https://folio.openlegalstandard.org/RCrim",
                    "iri_hash": "RCrim",
                    "branch": "Area of Law",
                    "score": 91,
                    "definition": "Crimes",
                    "translations": {},
                }
            ],
            "note": "Reviewed",
            "status": "completed",
        }
    ],
    "options": {
        "format": "csv",
        "include_confidence": True,
        "include_notes": True,
        "include_reasoning": False,
        "iri_format": "hash",
        "languages": [],
        "include_hierarchy": True,
        "export_scope": "mapped_only",
    },
    "source_file": "list.csv",
    "session_created": None,
}


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture(autouse=True)
def not_loaded(monkeypatch):
    monkeypatch.setattr(folio_service, "_folio_instance", None)


def _export(**options):
    return {**EXPORT, "options": {**EXPORT["options"], **options}}


@pytest.mark.anyio
@pytest.mark.parametrize(
    "file_format", ["csv", "excel", "json", "rdf_turtle", "json_ld", "markdown", "html"]
)
async def test_finished_mappings_still_export(client, file_format):
    response = await client.post("/api/export/generate", json=_export(format=file_format))
    assert response.status_code == 200
    if file_format != "excel":
        assert "Criminal Law" in response.text


@pytest.mark.anyio
async def test_html_export_does_not_retry_the_download_for_each_concept(client, monkeypatch):
    attempts = []

    def offline(*_args, **_kwargs):
        attempts.append(1)
        raise RuntimeError("offline")

    monkeypatch.setattr("folio.FOLIO.__init__", offline)

    async def attempts_for(count: int) -> int:
        attempts.clear()
        concept = EXPORT["rows"][0]["selected_concepts"][0]
        concepts = [{**concept, "iri_hash": f"R{n}"} for n in range(count)]
        body = {
            **_export(format="html"),
            "rows": [{**EXPORT["rows"][0], "selected_concepts": concepts}],
            "input_hierarchy": [
                {"label": "DUI Defense", "depth": 0, "item_index": 0, "children": []}
            ],
        }
        response = await client.post("/api/export/generate", json=body)
        assert response.status_code == 200
        return len(attempts)

    assert await attempts_for(20) == await attempts_for(1)


@pytest.mark.anyio
async def test_preview_and_tree_still_work(client):
    preview = await client.post("/api/export/preview", json=EXPORT)
    assert preview.json()[0]["label"] == "Criminal Law"
    tree = await client.post("/api/export/tree-data", json=EXPORT)
    assert tree.json()["mapped_count"] == 1


@pytest.mark.anyio
@pytest.mark.parametrize(
    "options",
    [{"export_scope": "full_ontology"}, {"export_scope": "mapped_with_related"}, {"languages": ["es"]}],
)
async def test_an_export_that_needs_the_ontology_says_so(client, options):
    response = await client.post("/api/export/generate", json=_export(**options))
    assert response.status_code == 503
    assert "FOLIO ontology" in response.json()["detail"]


@pytest.mark.anyio
async def test_a_search_says_why_it_failed(client):
    response = await client.post(
        "/api/mapping/candidates", json={"items": [{"text": "DUI", "index": 0, "ancestry": []}]}
    )
    assert response.status_code == 503
    assert "FOLIO ontology" in response.json()["detail"]


@pytest.mark.anyio
async def test_a_slow_load_does_not_stop_other_requests(client, monkeypatch):
    def slow_load():
        time.sleep(0.5)
        raise folio_service.OntologyUnavailableError("offline")

    monkeypatch.setattr("app.services.export_scope.get_folio", slow_load)
    started = time.monotonic()
    export = asyncio.create_task(client.post("/api/export/preview", json=EXPORT))
    await asyncio.sleep(0.05)
    assert (await client.get("/api/health")).status_code == 200
    assert time.monotonic() - started < 0.4
    await export
