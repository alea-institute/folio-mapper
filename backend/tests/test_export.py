"""Tests for the export service and router."""

from __future__ import annotations

import csv
import io
import json
from unittest.mock import MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient
from openpyxl import load_workbook

from app.main import app
from app.models.export_models import (
    ExportConcept,
    ExportOptions,
    ExportRequest,
    ExportRow,
)
from app.services.export_scope import enrich_concept, expand_scope
from app.services.export_service import (
    generate_csv,
    generate_excel,
    generate_html,
    generate_json,
    generate_json_ld,
    generate_markdown,
    generate_rdf_turtle,
)


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


def _make_concept(**overrides) -> ExportConcept:
    defaults = {
        "label": "Criminal Law",
        "iri": "https://folio.openlegalstandard.org/RCriminalLaw",
        "iri_hash": "RCriminalLaw",
        "branch": "Area of Law",
        "score": 85.0,
        "definition": "Law dealing with crimes and punishments",
        "translations": {"es": "Derecho Penal", "fr": "Droit pénal"},
    }
    defaults.update(overrides)
    return ExportConcept(**defaults)


def _make_row(**overrides) -> ExportRow:
    defaults = {
        "item_index": 0,
        "source_text": "DUI Defense",
        "ancestry": ["Criminal Law"],
        "selected_concepts": [_make_concept()],
        "note": "Reviewed",
        "status": "completed",
    }
    defaults.update(overrides)
    return ExportRow(**defaults)


def _make_options(**overrides) -> ExportOptions:
    defaults = {
        "format": "csv",
        "include_confidence": True,
        "include_notes": True,
        "include_reasoning": False,
        "iri_format": "hash",
        "languages": [],
        "include_hierarchy": True,
    }
    defaults.update(overrides)
    return ExportOptions(**defaults)


def _make_request(**overrides) -> ExportRequest:
    defaults = {
        "rows": [_make_row()],
        "options": _make_options(),
        "source_file": "test.txt",
        "session_created": None,
    }
    defaults.update(overrides)
    return ExportRequest(**defaults)


# --- CSV tests ---


def test_csv_produces_valid_csv_with_bom():
    req = _make_request()
    data = generate_csv(req)
    # UTF-8 BOM
    assert data[:3] == b"\xef\xbb\xbf"
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    assert rows[0] == ["Source", "Ancestry", "Label", "IRI", "Branch", "Confidence", "Notes", "Definition", "Alt Labels", "Examples", "Hierarchy", "Status"]
    assert rows[1][0] == "DUI Defense"
    assert rows[1][1] == "Criminal Law"  # ancestry
    assert rows[1][2] == "Criminal Law"  # concept label
    assert rows[1][3] == "RCriminalLaw"


def test_csv_includes_language_columns():
    req = _make_request(options=_make_options(languages=["es", "fr"]))
    data = generate_csv(req)
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    assert "Label (Español)" in rows[0]
    assert "Label (Français)" in rows[0]
    # Check translation values
    es_idx = rows[0].index("Label (Español)")
    assert rows[1][es_idx] == "Derecho Penal"


def test_csv_empty_selections():
    row = _make_row(selected_concepts=[], note="Skipped")
    req = _make_request(rows=[row])
    data = generate_csv(req)
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    assert len(rows) == 2  # header + 1 row
    assert rows[1][0] == "DUI Defense"
    assert rows[1][1] == "Criminal Law"  # ancestry
    assert rows[1][2] == ""  # empty label


# --- Excel tests ---


def test_excel_produces_valid_workbook():
    req = _make_request()
    data = generate_excel(req)
    wb = load_workbook(io.BytesIO(data))
    ws = wb.active
    assert ws.title == "FOLIO Mappings"
    assert ws.cell(1, 1).value == "Source"
    assert ws.cell(1, 2).value == "Ancestry"
    assert ws.cell(1, 1).font.bold is True
    assert ws.cell(2, 1).value == "DUI Defense"
    assert ws.cell(2, 2).value == "Criminal Law"  # ancestry
    assert ws.cell(2, 3).value == "Criminal Law"  # concept label


# --- JSON tests ---


def test_json_produces_valid_structure():
    req = _make_request()
    data = generate_json(req)
    parsed = json.loads(data)
    assert "exported" in parsed
    assert parsed["source_file"] == "test.txt"
    assert parsed["total_items"] == 1
    assert len(parsed["mappings"]) == 1
    mapping = parsed["mappings"][0]
    assert mapping["source"] == "DUI Defense"
    assert len(mapping["concepts"]) == 1
    assert mapping["concepts"][0]["label"] == "Criminal Law"


def test_json_leaves_out_what_the_user_deselects():
    options = _make_options(format="json", include_notes=False, include_confidence=False)
    mapping = json.loads(generate_json(_make_request(options=options)))["mappings"][0]
    assert "note" not in mapping
    assert "score" not in mapping["concepts"][0]
    assert mapping["source"] == "DUI Defense"
    assert mapping["concepts"][0]["label"] == "Criminal Law"


# --- RDF/Turtle tests ---


def test_rdf_turtle_has_valid_syntax():
    req = _make_request(options=_make_options(format="rdf_turtle"))
    data = generate_rdf_turtle(req)
    text = data.decode("utf-8")
    assert "@prefix folio:" in text
    assert "folio:RCriminalLaw" in text
    assert 'rdfs:label "Criminal Law"' in text
    assert 'dcterms:subject "DUI Defense"' in text


def test_rdf_turtle_includes_the_chosen_languages():
    concept = _make_concept(
        translations={"es-mx": "Penal", "es-es": 'Derecho "Penal"', "fr-fr": "Droit pénal"}
    )
    request = _make_request(
        rows=[_make_row(selected_concepts=[concept])],
        options=_make_options(format="rdf_turtle", languages=["es", "de"]),
    )
    text = generate_rdf_turtle(request).decode("utf-8")
    assert 'skos:altLabel "Derecho \\"Penal\\""@es-es ;' in text
    assert "Droit" not in text  # not chosen
    assert "Penal\"@es-mx" not in text  # one label per language


def test_rdf_turtle_escapes_quotes():
    concept = _make_concept(label='Law of "Torts"', definition=None)
    row = _make_row(selected_concepts=[concept])
    req = _make_request(rows=[row])
    data = generate_rdf_turtle(req)
    text = data.decode("utf-8")
    assert r'Law of \"Torts\"' in text


# --- JSON-LD tests ---


def test_json_ld_has_context_and_graph():
    req = _make_request(options=_make_options(format="json_ld"))
    data = generate_json_ld(req)
    parsed = json.loads(data)
    assert "@context" in parsed
    assert "@graph" in parsed
    assert "folio" in parsed["@context"]
    node = parsed["@graph"][0]
    assert node["@id"] == "folio:RCriminalLaw"
    assert node["rdfs:label"] == "Criminal Law"


def test_json_ld_includes_translations():
    req = _make_request(options=_make_options(format="json_ld"))
    data = generate_json_ld(req)
    parsed = json.loads(data)
    node = parsed["@graph"][0]
    assert "skos:altLabel" in node
    labels = {e["@language"]: e["@value"] for e in node["skos:altLabel"]}
    assert labels["es"] == "Derecho Penal"


# --- Markdown tests ---


def test_markdown_generates_table():
    req = _make_request(options=_make_options(format="markdown"))
    data = generate_markdown(req)
    text = data.decode("utf-8")
    assert "# FOLIO Mapping Results" in text
    assert "| Source | Ancestry | Label | IRI | Branch | Confidence | Notes |" in text
    assert "| DUI Defense | Criminal Law | Criminal Law |" in text


# --- HTML tests ---


def test_html_generates_valid_document():
    req = _make_request(options=_make_options(format="html"))
    data = generate_html(req)
    text = data.decode("utf-8")
    assert "<!DOCTYPE html>" in text
    assert "<title>FOLIO Mapping Report</title>" in text
    assert "DUI Defense" in text
    assert "Criminal Law" in text


def test_html_confidence_color_classes():
    concepts = [
        _make_concept(score=95.0),
        _make_concept(iri_hash="R2", score=78.0),
        _make_concept(iri_hash="R3", score=63.0),
        _make_concept(iri_hash="R4", score=50.0),
        _make_concept(iri_hash="R5", score=30.0),
    ]
    rows = [_make_row(selected_concepts=[c]) for c in concepts]
    req = _make_request(rows=rows, options=_make_options(format="html"))
    data = generate_html(req)
    text = data.decode("utf-8")
    assert 'class="conf-90"' in text
    assert 'class="conf-75"' in text
    assert 'class="conf-60"' in text
    assert 'class="conf-45"' in text
    assert 'class="conf-low"' in text


# --- IRI format tests ---


def test_iri_format_full_url():
    req = _make_request(options=_make_options(iri_format="full_url"))
    data = generate_csv(req)
    text = data.decode("utf-8-sig")
    assert "https://folio.openlegalstandard.org/RCriminalLaw" in text


def test_iri_format_both():
    req = _make_request(options=_make_options(iri_format="both"))
    data = generate_csv(req)
    text = data.decode("utf-8-sig")
    assert "RCriminalLaw (https://folio.openlegalstandard.org/RCriminalLaw)" in text


# --- Column toggle tests ---


def test_exclude_confidence():
    req = _make_request(options=_make_options(include_confidence=False))
    data = generate_csv(req)
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    headers = next(reader)
    assert "Confidence" not in headers


def test_exclude_notes():
    req = _make_request(options=_make_options(include_notes=False))
    data = generate_csv(req)
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    headers = next(reader)
    assert "Notes" not in headers


# --- Preview endpoint tests ---


@pytest.mark.anyio
async def test_preview_endpoint_returns_rows(client: AsyncClient):
    req = _make_request()
    resp = await client.post("/api/export/preview", json=req.model_dump())
    assert resp.status_code == 200
    data = resp.json()
    assert isinstance(data, list)
    assert len(data) == 1
    assert data[0]["source"] == "DUI Defense"
    assert data[0]["label"] == "Criminal Law"


@pytest.mark.anyio
async def test_preview_limits_to_5_rows(client: AsyncClient):
    rows = [_make_row(item_index=i, source_text=f"Item {i}") for i in range(10)]
    req = _make_request(rows=rows)
    resp = await client.post("/api/export/preview", json=req.model_dump())
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) <= 5


# --- Generate endpoint tests ---


@pytest.mark.anyio
async def test_generate_csv_endpoint(client: AsyncClient):
    req = _make_request()
    resp = await client.post("/api/export/generate", json=req.model_dump())
    assert resp.status_code == 200
    assert "text/csv" in resp.headers["content-type"]
    assert "folio-mappings.csv" in resp.headers.get("content-disposition", "")


@pytest.mark.anyio
async def test_generate_unsupported_format(client: AsyncClient):
    req = _make_request(options=_make_options(format="invalid"))
    resp = await client.post("/api/export/generate", json=req.model_dump())
    assert resp.status_code == 400


# --- Translation endpoint test ---


@pytest.mark.anyio
async def test_translations_endpoint(client: AsyncClient):
    mock_folio = MagicMock()
    mock_class = MagicMock()
    mock_class.translations = {"es": "Derecho Penal"}
    mock_folio.__getitem__ = MagicMock(return_value=mock_class)

    with patch("app.services.export_service.get_folio", return_value=mock_folio):
        resp = await client.post(
            "/api/export/translations",
            json={"iri_hashes": ["RCriminalLaw"], "languages": ["es"]},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["RCriminalLaw"]["es"] == "Derecho Penal"


# --- Export scope tests ---


def _mock_owl_class(
    iri_hash: str = "RCriminalLaw",
    label: str = "Criminal Law",
    definition: str | None = "Law dealing with crimes",
    sub_class_of: list[str] | None = None,
    parent_class_of: list[str] | None = None,
    alternative_labels: list[str] | None = None,
    examples: list[str] | None = None,
    translations: dict | None = None,
    see_also: list[str] | None = None,
    deprecated: bool = False,
) -> MagicMock:
    cls = MagicMock()
    cls.iri = f"https://folio.openlegalstandard.org/{iri_hash}"
    cls.label = label
    cls.definition = definition
    cls.sub_class_of = sub_class_of or ["http://www.w3.org/2002/07/owl#Thing"]
    cls.parent_class_of = parent_class_of
    cls.alternative_labels = alternative_labels or []
    cls.examples = examples or []
    cls.translations = translations or {}
    cls.see_also = see_also
    cls.editorial_note = None
    cls.history_note = None
    cls.deprecated = deprecated
    return cls


def _make_mock_folio(classes_map: dict[str, MagicMock]) -> MagicMock:
    """Create a mock FOLIO that can look up classes by iri_hash."""
    folio = MagicMock()
    folio.__getitem__ = MagicMock(side_effect=lambda h: classes_map.get(h))
    folio.classes = [classes_map[h] for h in classes_map]
    return folio


def test_enrich_concept_basic():
    """enrich_concept returns full metadata for a known class."""
    owl = _mock_owl_class(
        alternative_labels=["Penal Law"],
        examples=["Murder", "Theft"],
        translations={"es": "Derecho Penal"},
    )
    folio = _make_mock_folio({"RCriminalLaw": owl})

    with patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"):
        result = enrich_concept(
            folio, "RCriminalLaw",
            score=85.0, is_mapped=True,
            mapping_source_text="DUI Defense",
            relationship="direct",
        )

    assert result is not None
    assert result.label == "Criminal Law"
    assert result.iri_hash == "RCriminalLaw"
    assert result.alternative_labels == ["Penal Law"]
    assert result.examples == ["Murder", "Theft"]
    assert result.translations == {"es": "Derecho Penal"}
    assert result.is_mapped is True
    assert result.relationship == "direct"
    assert result.mapping_source_text == "DUI Defense"
    assert result.score == 85.0
    assert result.branch == "Area of Law"


def test_enrich_concept_returns_none_for_unknown():
    """enrich_concept returns None if iri_hash not found."""
    folio = _make_mock_folio({})

    with patch("app.services.export_scope.get_branch_for_class", return_value="Unknown"):
        result = enrich_concept(folio, "RDoesNotExist")

    assert result is None


def test_enrich_concept_hierarchy_path():
    """enrich_concept builds hierarchy path from parent chain."""
    parent = _mock_owl_class(
        iri_hash="RAreaOfLaw", label="Area of Law",
        sub_class_of=["http://www.w3.org/2002/07/owl#Thing"],
    )
    child = _mock_owl_class(
        iri_hash="RCriminalLaw", label="Criminal Law",
        sub_class_of=["https://folio.openlegalstandard.org/RAreaOfLaw"],
    )
    folio = _make_mock_folio({"RCriminalLaw": child, "RAreaOfLaw": parent})

    with patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"):
        result = enrich_concept(folio, "RCriminalLaw", score=85.0)

    assert result is not None
    assert result.hierarchy_path == ["Area of Law", "Criminal Law"]


def test_enrich_concept_deprecated_flag():
    """enrich_concept picks up the deprecated flag."""
    owl = _mock_owl_class(deprecated=True)
    folio = _make_mock_folio({"RCriminalLaw": owl})

    with patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"):
        result = enrich_concept(folio, "RCriminalLaw", score=0.0)

    assert result is not None
    assert result.deprecated is True


def test_expand_scope_mapped_only_enriches():
    """mapped_only scope enriches concepts with full metadata."""
    owl = _mock_owl_class(alternative_labels=["Penal Law"])
    folio = _make_mock_folio({"RCriminalLaw": owl})
    req = _make_request(options=_make_options(export_scope="mapped_only"))

    with (
        patch("app.services.export_scope.get_folio", return_value=folio),
        patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"),
    ):
        result = expand_scope(req)

    assert len(result.rows) == 1
    concept = result.rows[0].selected_concepts[0]
    assert concept.is_mapped is True
    assert concept.relationship == "direct"
    assert concept.alternative_labels == ["Penal Law"]


def test_expand_scope_mapped_with_related_adds_descendants():
    """mapped_with_related scope adds direct descendants of mapped concepts."""
    parent = _mock_owl_class(
        iri_hash="RAreaOfLaw", label="Area of Law",
        sub_class_of=["http://www.w3.org/2002/07/owl#Thing"],
        parent_class_of=[
            "https://folio.openlegalstandard.org/RCriminalLaw",
        ],
    )
    criminal = _mock_owl_class(
        iri_hash="RCriminalLaw", label="Criminal Law",
        sub_class_of=["https://folio.openlegalstandard.org/RAreaOfLaw"],
        parent_class_of=[
            "https://folio.openlegalstandard.org/RDUILaw",
            "https://folio.openlegalstandard.org/RTheftLaw",
        ],
    )
    dui = _mock_owl_class(
        iri_hash="RDUILaw", label="DUI Law",
        sub_class_of=["https://folio.openlegalstandard.org/RCriminalLaw"],
    )
    theft = _mock_owl_class(
        iri_hash="RTheftLaw", label="Theft Law",
        sub_class_of=["https://folio.openlegalstandard.org/RCriminalLaw"],
    )
    folio = _make_mock_folio({
        "RCriminalLaw": criminal, "RDUILaw": dui, "RTheftLaw": theft, "RAreaOfLaw": parent,
    })
    req = _make_request(options=_make_options(export_scope="mapped_with_related"))

    with (
        patch("app.services.export_scope.get_folio", return_value=folio),
        patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"),
    ):
        result = expand_scope(req)

    concepts = result.rows[0].selected_concepts
    hashes = [c.iri_hash for c in concepts]
    assert "RCriminalLaw" in hashes  # mapped concept
    assert "RDUILaw" in hashes  # direct child
    assert "RTheftLaw" in hashes  # direct child

    direct = next(c for c in concepts if c.iri_hash == "RCriminalLaw")
    assert direct.is_mapped is True
    assert direct.relationship == "direct"

    child = next(c for c in concepts if c.iri_hash == "RDUILaw")
    assert child.is_mapped is False
    assert child.relationship == "child"


def test_expand_scope_mapped_with_related_adds_ancestors():
    """mapped_with_related scope adds ancestors up to branch root."""
    grandparent = _mock_owl_class(
        iri_hash="RAreaOfLaw", label="Area of Law",
        sub_class_of=["http://www.w3.org/2002/07/owl#Thing"],
        parent_class_of=["https://folio.openlegalstandard.org/RCriminalLaw"],
    )
    parent_cls = _mock_owl_class(
        iri_hash="RCriminalLaw", label="Criminal Law",
        sub_class_of=["https://folio.openlegalstandard.org/RAreaOfLaw"],
        parent_class_of=["https://folio.openlegalstandard.org/RDUILaw"],
    )
    child = _mock_owl_class(
        iri_hash="RDUILaw", label="DUI Law",
        sub_class_of=["https://folio.openlegalstandard.org/RCriminalLaw"],
    )
    folio = _make_mock_folio({
        "RDUILaw": child, "RCriminalLaw": parent_cls, "RAreaOfLaw": grandparent,
    })
    concept = _make_concept(iri_hash="RDUILaw", label="DUI Law")
    row = _make_row(selected_concepts=[concept])
    req = _make_request(rows=[row], options=_make_options(export_scope="mapped_with_related"))

    with (
        patch("app.services.export_scope.get_folio", return_value=folio),
        patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"),
    ):
        result = expand_scope(req)

    concepts = result.rows[0].selected_concepts
    hashes = [c.iri_hash for c in concepts]
    # Should have the mapped concept + ancestor (Criminal Law)
    # RAreaOfLaw's parent is owl:Thing so ancestor walk stops before it
    assert "RDUILaw" in hashes
    assert "RCriminalLaw" in hashes
    ancestor = next(c for c in concepts if c.iri_hash == "RCriminalLaw")
    assert ancestor.relationship == "ancestor"
    assert ancestor.is_mapped is False


def test_expand_scope_mapped_with_related_deduplicates():
    """mapped_with_related scope deduplicates by iri_hash within a row."""
    parent = _mock_owl_class(
        iri_hash="RAreaOfLaw", label="Area of Law",
        sub_class_of=["http://www.w3.org/2002/07/owl#Thing"],
        parent_class_of=["https://folio.openlegalstandard.org/RCriminalLaw"],
    )
    criminal = _mock_owl_class(
        iri_hash="RCriminalLaw", label="Criminal Law",
        sub_class_of=["https://folio.openlegalstandard.org/RAreaOfLaw"],
    )
    folio = _make_mock_folio({"RCriminalLaw": criminal, "RAreaOfLaw": parent})
    req = _make_request(options=_make_options(export_scope="mapped_with_related"))

    with (
        patch("app.services.export_scope.get_folio", return_value=folio),
        patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"),
    ):
        result = expand_scope(req)

    hashes = [c.iri_hash for c in result.rows[0].selected_concepts]
    assert hashes.count("RCriminalLaw") == 1


@pytest.fixture
def related_export_folio(monkeypatch):
    classes = {
        "RBranch": _mock_owl_class("RBranch"),
        "RAncestor": _mock_owl_class("RAncestor", sub_class_of=["RBranch"]),
        "RParent": _mock_owl_class(
            "RParent", sub_class_of=["RAncestor"], parent_class_of=["RChild", "RSibling"],
        ),
        "RChild": _mock_owl_class(
            "RChild", sub_class_of=["RParent"], parent_class_of=["RGrandchild"],
        ),
        "RSibling": _mock_owl_class("RSibling", sub_class_of=["RParent"]),
        "RGrandchild": _mock_owl_class("RGrandchild", sub_class_of=["RChild"]),
    }
    folio = _make_mock_folio(classes)
    monkeypatch.setattr("app.services.export_scope.get_folio", lambda: folio)
    monkeypatch.setattr(
        "app.services.export_scope.get_branch_for_class", lambda *_: "Area of Law",
    )


@pytest.mark.parametrize(
    ("selected_hashes", "expected_relatives"),
    [
        (
            ["RParent", "RChild"],
            [("RSibling", "child"), ("RAncestor", "ancestor"), ("RGrandchild", "child")],
        ),
        (
            ["RChild", "RParent"],
            [("RGrandchild", "child"), ("RAncestor", "ancestor"), ("RSibling", "child")],
        ),
    ],
)
def test_direct_selections_keep_mapping_fields_in_csv(
    related_export_folio, selected_hashes, expected_relatives,
):
    scores = {"RParent": 88.5, "RChild": 72.1}
    row = _make_row(selected_concepts=[
        _make_concept(iri_hash=iri_hash, score=scores[iri_hash]) for iri_hash in selected_hashes
    ])
    request = _make_request(rows=[row], options=_make_options(export_scope="mapped_with_related"))

    csv_text = generate_csv(expand_scope(request)).decode("utf-8-sig")
    csv_rows = list(csv.DictReader(io.StringIO(csv_text)))

    direct = [(iri_hash, "Yes", "direct", str(scores[iri_hash])) for iri_hash in selected_hashes]
    inferred = [(iri_hash, "No", role, "0.0") for iri_hash, role in expected_relatives]
    assert [
        (entry["IRI"], entry["Mapped"], entry["Relationship"], entry["Confidence"])
        for entry in csv_rows
    ] == direct + inferred
    assert all(entry["Source Text"] == row.source_text for entry in csv_rows)


def test_expand_scope_deduplicates_shared_ancestors(related_export_folio):
    row = _make_row(selected_concepts=[
        _make_concept(iri_hash="RChild"),
        _make_concept(iri_hash="RSibling"),
    ])
    request = _make_request(rows=[row], options=_make_options(export_scope="mapped_with_related"))

    expanded = expand_scope(request).rows[0].selected_concepts

    assert [(c.iri_hash, c.relationship, c.is_mapped) for c in expanded] == [
        ("RChild", "direct", True),
        ("RSibling", "direct", True),
        ("RGrandchild", "child", False),
        ("RParent", "ancestor", False),
        ("RAncestor", "ancestor", False),
    ]


@pytest.mark.parametrize("enrichment_raises", [False, True], ids=["missing", "error"])
@pytest.mark.parametrize("first_scope", ["mapped_only", "mapped_with_related"])
def test_direct_selection_fallback_allows_request_reuse(monkeypatch, enrichment_raises, first_scope):
    original = _make_concept(is_mapped=False, mapping_source_text="Saved value", relationship="child")
    row = _make_row(selected_concepts=[original])
    request = _make_request(rows=[row])
    classes = {original.iri_hash: _mock_owl_class()} if enrichment_raises else {}
    folio = _make_mock_folio(classes)
    monkeypatch.setattr("app.services.export_scope.get_folio", lambda: folio)
    monkeypatch.setattr(
        "app.services.export_scope.get_branch_for_class",
        MagicMock(side_effect=ValueError("Metadata unavailable")),
    )
    second_scope = "mapped_with_related" if first_scope == "mapped_only" else "mapped_only"

    for scope in (first_scope, second_scope):
        request.options.export_scope = scope
        before = request.model_dump()
        concepts = expand_scope(request).rows[0].selected_concepts

        assert [concept.model_dump() for concept in concepts] == [{
            **before["rows"][0]["selected_concepts"][0],
            "is_mapped": True,
            "mapping_source_text": row.source_text,
            "relationship": "direct",
        }]
        assert request.model_dump() == before


def test_expand_scope_full_ontology():
    """full_ontology scope includes all classes with mapped flagging."""
    criminal = _mock_owl_class(iri_hash="RCriminalLaw", label="Criminal Law")
    civil = _mock_owl_class(iri_hash="RCivilLaw", label="Civil Law")
    folio = _make_mock_folio({"RCriminalLaw": criminal, "RCivilLaw": civil})
    req = _make_request(options=_make_options(export_scope="full_ontology"))

    with (
        patch("app.services.export_scope.get_folio", return_value=folio),
        patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"),
    ):
        result = expand_scope(req)

    # Should have rows for all classes
    all_hashes = set()
    for row in result.rows:
        for c in row.selected_concepts:
            all_hashes.add(c.iri_hash)
    assert "RCriminalLaw" in all_hashes
    assert "RCivilLaw" in all_hashes

    # RCriminalLaw was in the original request, so it should be mapped
    for row in result.rows:
        for c in row.selected_concepts:
            if c.iri_hash == "RCriminalLaw":
                assert c.is_mapped is True
                assert c.relationship == "direct"
            elif c.iri_hash == "RCivilLaw":
                assert c.is_mapped is False
                assert c.relationship == "ontology"


# --- Format tests with scope columns ---


def _make_enriched_concept(**overrides) -> ExportConcept:
    """Create an ExportConcept with all metadata fields populated."""
    defaults = {
        "label": "Criminal Law",
        "iri": "https://folio.openlegalstandard.org/RCriminalLaw",
        "iri_hash": "RCriminalLaw",
        "branch": "Area of Law",
        "score": 85.0,
        "definition": "Law dealing with crimes and punishments",
        "translations": {"es": "Derecho Penal"},
        "alternative_labels": ["Penal Law"],
        "examples": ["Murder", "Theft"],
        "hierarchy_path": ["Area of Law", "Criminal Law"],
        "parent_iri_hash": "RAreaOfLaw",
        "see_also": ["RCivilLaw"],
        "notes": None,
        "deprecated": False,
        "is_mapped": True,
        "mapping_source_text": "DUI Defense",
        "relationship": "direct",
    }
    defaults.update(overrides)
    return ExportConcept(**defaults)


def _make_scope_request(scope: str = "mapped_only", **overrides) -> ExportRequest:
    """Create a request with enriched concepts for testing format output."""
    concept = _make_enriched_concept()
    row = ExportRow(
        item_index=0,
        source_text="DUI Defense",
        ancestry=["Criminal Law"],
        selected_concepts=[concept],
        note="Reviewed",
        status="completed",
    )
    defaults = {
        "rows": [row],
        "options": _make_options(export_scope=scope),
        "source_file": "test.txt",
        "session_created": None,
    }
    defaults.update(overrides)
    return ExportRequest(**defaults)


def test_csv_metadata_columns_mapped_only():
    """CSV includes metadata columns (Definition, Alt Labels, etc.) for mapped_only."""
    req = _make_scope_request("mapped_only")
    data = generate_csv(req)
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    headers = rows[0]
    assert "Ancestry" in headers
    assert "Definition" in headers
    assert "Alt Labels" in headers
    assert "Examples" in headers
    assert "Hierarchy" in headers
    # mapped_only should NOT have scope columns
    assert "Mapped" not in headers
    assert "Relationship" not in headers
    # Check data values
    def_idx = headers.index("Definition")
    assert rows[1][def_idx] == "Law dealing with crimes and punishments"
    alt_idx = headers.index("Alt Labels")
    assert rows[1][alt_idx] == "Penal Law"
    hier_idx = headers.index("Hierarchy")
    assert rows[1][hier_idx] == "Area of Law > Criminal Law"


def test_csv_scope_columns_mapped_with_related():
    """CSV includes Mapped/Relationship/Source Text columns for non-mapped_only scopes."""
    req = _make_scope_request("mapped_with_related")
    data = generate_csv(req)
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    headers = rows[0]
    assert "Mapped" in headers
    assert "Relationship" in headers
    assert "Source Text" in headers
    mapped_idx = headers.index("Mapped")
    assert rows[1][mapped_idx] == "Yes"
    rel_idx = headers.index("Relationship")
    assert rows[1][rel_idx] == "direct"


def test_json_includes_all_metadata():
    """JSON output includes all enriched metadata fields."""
    req = _make_scope_request("mapped_only")
    data = generate_json(req)
    parsed = json.loads(data)
    concept = parsed["mappings"][0]["concepts"][0]
    assert concept["alternative_labels"] == ["Penal Law"]
    assert concept["examples"] == ["Murder", "Theft"]
    assert concept["hierarchy_path"] == ["Area of Law", "Criminal Law"]
    assert concept["parent_iri_hash"] == "RAreaOfLaw"
    assert concept["see_also"] == ["RCivilLaw"]
    assert parsed["export_scope"] == "mapped_only"


def test_json_scope_columns_for_related():
    """JSON includes is_mapped/relationship for non-mapped_only scope."""
    req = _make_scope_request("mapped_with_related")
    data = generate_json(req)
    parsed = json.loads(data)
    concept = parsed["mappings"][0]["concepts"][0]
    assert concept["is_mapped"] is True
    assert concept["relationship"] == "direct"
    assert concept["mapping_source_text"] == "DUI Defense"


def test_json_no_scope_columns_for_mapped_only():
    """JSON omits is_mapped/relationship for mapped_only scope."""
    req = _make_scope_request("mapped_only")
    data = generate_json(req)
    parsed = json.loads(data)
    concept = parsed["mappings"][0]["concepts"][0]
    assert "is_mapped" not in concept
    assert "relationship" not in concept


def test_rdf_turtle_includes_metadata():
    """RDF/Turtle includes altLabel, example, broader, seeAlso."""
    req = _make_scope_request("mapped_only", options=_make_options(format="rdf_turtle"))
    data = generate_rdf_turtle(req)
    text = data.decode("utf-8")
    assert 'skos:altLabel "Penal Law"' in text
    assert 'skos:example "Murder"' in text
    assert "skos:broader folio:RAreaOfLaw" in text
    assert "rdfs:seeAlso folio:RCivilLaw" in text


def test_rdf_turtle_scope_annotations():
    """RDF/Turtle includes isMapped annotation for non-mapped_only."""
    req = _make_scope_request(
        "mapped_with_related",
        options=_make_options(format="rdf_turtle", export_scope="mapped_with_related"),
    )
    data = generate_rdf_turtle(req)
    text = data.decode("utf-8")
    assert 'folio-mapper:isMapped "true"' in text
    assert 'folio-mapper:mappedFrom "DUI Defense"' in text


def test_rdf_turtle_no_scope_annotations_mapped_only():
    """RDF/Turtle omits scope annotations for mapped_only."""
    req = _make_scope_request("mapped_only", options=_make_options(format="rdf_turtle"))
    data = generate_rdf_turtle(req)
    text = data.decode("utf-8")
    assert "folio-mapper:isMapped" not in text


def test_json_ld_includes_metadata():
    """JSON-LD includes broader, seeAlso, altLabel for enriched concepts."""
    req = _make_scope_request("mapped_only", options=_make_options(format="json_ld"))
    data = generate_json_ld(req)
    parsed = json.loads(data)
    node = parsed["@graph"][0]
    assert node["skos:broader"] == {"@id": "folio:RAreaOfLaw"}
    assert {"@id": "folio:RCivilLaw"} in node["rdfs:seeAlso"]
    # Alt labels include translations + alternative_labels
    alt_values = [a.get("@value") for a in node["skos:altLabel"]]
    assert "Penal Law" in alt_values
    assert "Derecho Penal" in alt_values


def test_json_ld_scope_annotations():
    """JSON-LD includes folio-mapper:isMapped for non-mapped_only."""
    req = _make_scope_request(
        "full_ontology",
        options=_make_options(format="json_ld", export_scope="full_ontology"),
    )
    data = generate_json_ld(req)
    parsed = json.loads(data)
    assert "folio-mapper" in parsed["@context"]
    node = parsed["@graph"][0]
    assert node["folio-mapper:isMapped"] is True


def _shared_parent_request() -> ExportRequest:
    """"Item A" maps to a concept that comes along as the parent of "Item B"'s."""
    parent = _make_enriched_concept(iri_hash="RParent", label="Parent")
    child = _make_enriched_concept(iri_hash="RChild", label="Child")
    related = {"is_mapped": False, "relationship": "ancestor", "mapping_source_text": "Item B"}
    return _make_request(
        rows=[
            _make_row(item_index=0, source_text="Item A", selected_concepts=[parent]),
            _make_row(
                item_index=1,
                source_text="Item B",
                status="skipped",
                selected_concepts=[child, parent.model_copy(update=related)],
            ),
        ],
        options=_make_options(export_scope="mapped_with_related"),
    )


def test_rdf_turtle_names_only_the_items_that_map_to_a_concept():
    text = generate_rdf_turtle(_shared_parent_request()).decode("utf-8")
    parents = [block for block in text.split("\n\n") if block.startswith("folio:RParent")]
    assert len(parents) == 2
    assert 'dcterms:subject "Item A"' in parents[0]
    assert "dcterms:subject" not in parents[1]
    assert "skippedSubject" not in parents[1]
    assert 'folio-mapper:mappedFrom "Item B"' in parents[1]
    assert all('folio-mapper:isMapped "true"' in block for block in parents)


def test_json_ld_names_only_the_items_that_map_to_a_concept():
    graph = json.loads(generate_json_ld(_shared_parent_request()))["@graph"]
    parents = [node for node in graph if node["@id"] == "folio:RParent"]
    assert [node.get("dcterms:subject") for node in parents] == ["Item A", None]
    assert [node.get("folio-mapper:skippedSubject") for node in parents] == [None, None]
    assert [node["folio-mapper:isMapped"] for node in parents] == [True, True]


def test_html_mapped_row_border():
    """HTML adds mapped-row class to mapped rows for non-mapped_only scopes."""
    concept_mapped = _make_enriched_concept(is_mapped=True, relationship="direct")
    concept_unmapped = _make_enriched_concept(
        iri_hash="RCivilLaw", label="Civil Law",
        is_mapped=False, relationship="sibling",
    )
    rows = [
        ExportRow(
            item_index=0, source_text="DUI Defense", ancestry=[],
            selected_concepts=[concept_mapped], note=None, status="completed",
        ),
        ExportRow(
            item_index=1, source_text="", ancestry=[],
            selected_concepts=[concept_unmapped], note=None, status="completed",
        ),
    ]
    req = ExportRequest(
        rows=rows,
        options=_make_options(format="html", export_scope="mapped_with_related"),
        source_file="test.txt",
        session_created=None,
    )
    data = generate_html(req)
    text = data.decode("utf-8")
    assert 'class="mapped-row"' in text
    assert ".mapped-row { border-left: 3px solid #22c55e; }" in text


def test_excel_metadata_columns():
    """Excel includes metadata columns."""
    req = _make_scope_request("mapped_only")
    data = generate_excel(req)
    wb = load_workbook(io.BytesIO(data))
    ws = wb.active
    headers = [ws.cell(1, i + 1).value for i in range(ws.max_column)]
    assert "Definition" in headers
    assert "Alt Labels" in headers
    assert "Examples" in headers
    assert "Hierarchy" in headers


# --- Ancestry column tests ---


def test_csv_includes_ancestry_column():
    """CSV includes Ancestry column with joined ancestry path."""
    row = _make_row(ancestry=["Criminal Law", "DUI"])
    req = _make_request(rows=[row])
    data = generate_csv(req)
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    assert "Ancestry" in rows[0]
    ancestry_idx = rows[0].index("Ancestry")
    assert rows[1][ancestry_idx] == "Criminal Law > DUI"


def test_excel_includes_ancestry_column():
    """Excel includes Ancestry column."""
    row = _make_row(ancestry=["Criminal Law", "DUI"])
    req = _make_request(rows=[row])
    data = generate_excel(req)
    wb = load_workbook(io.BytesIO(data))
    ws = wb.active
    headers = [ws.cell(1, i + 1).value for i in range(ws.max_column)]
    assert "Ancestry" in headers
    ancestry_idx = headers.index("Ancestry") + 1
    assert ws.cell(2, ancestry_idx).value == "Criminal Law > DUI"


# --- Rows and labels that earlier versions lost or corrupted ---


def _full_ontology(rows):
    folio = _make_mock_folio({
        iri_hash: _mock_owl_class(iri_hash=iri_hash, label=iri_hash[1:])
        for iri_hash in ("RCriminalLaw", "RCivilLaw", "RTaxLaw")
    })
    req = _make_request(
        rows=rows,
        options=_make_options(export_scope="full_ontology"),
        input_hierarchy=[{"label": row.source_text, "depth": 0, "item_index": row.item_index} for row in rows],
    )
    with (
        patch("app.services.export_scope.get_folio", return_value=folio),
        patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"),
    ):
        return expand_scope(req)


def test_full_ontology_keeps_every_input_row():
    """Shared concepts, unmapped rows, and retired concepts all keep their source row."""
    retired = _make_concept(label="Retired", iri_hash="RRetired")
    rows = [
        _make_row(item_index=0, source_text="DUI", note="first"),
        _make_row(item_index=1, source_text="Theft", ancestry=["Crimes"], note="second"),
        _make_row(item_index=2, source_text="Unmapped", selected_concepts=[], note="third", status="skipped"),
        _make_row(item_index=3, source_text="Old term", selected_concepts=[retired], note=None),
    ]

    result = _full_ontology(rows)

    kept = [
        (r.item_index, r.source_text, r.ancestry, r.note, r.status, [c.iri_hash for c in r.selected_concepts])
        for r in result.rows[:4]
    ]
    assert kept == [
        (0, "DUI", ["Criminal Law"], "first", "completed", ["RCriminalLaw"]),
        (1, "Theft", ["Crimes"], "second", "completed", ["RCriminalLaw"]),
        (2, "Unmapped", ["Criminal Law"], "third", "skipped", []),
        (3, "Old term", ["Criminal Law"], None, "completed", ["RRetired"]),
    ]
    others = result.rows[4:]
    assert [c.iri_hash for r in others for c in r.selected_concepts] == ["RCivilLaw", "RTaxLaw"]
    assert [r.item_index for r in others] == [4, 5]


def test_a_concept_chosen_by_hand_shows_no_score():
    """Nothing scored it, so "0" would read as the worst match."""
    req = _make_request(rows=[_make_row(selected_concepts=[_make_concept(score=None)])])

    table = list(csv.DictReader(io.StringIO(generate_csv(req).decode("utf-8-sig"))))
    assert table[0]["Confidence"] == "By hand"
    sheet = load_workbook(io.BytesIO(generate_excel(req))).active
    assert "By hand" in [cell.value for cell in sheet[2]]
    assert "| By hand |" in generate_markdown(req).decode("utf-8")
    concept = json.loads(generate_json(req))["mappings"][0]["concepts"][0]
    assert (concept["score"], concept["chosen_by_hand"]) == (None, True)
    page = generate_html(req).decode("utf-8")
    assert "<td>By hand</td>" in page
    assert ">By hand</span></div>" in page  # tree row

    without = _make_request(rows=req.rows, options=_make_options(include_confidence=False))
    assert "By hand" not in generate_csv(without).decode("utf-8-sig")


def test_full_ontology_does_not_count_its_own_rows_as_items():
    result = _full_ontology([_make_row(source_text="DUI")])
    assert len(result.rows) == 3

    assert json.loads(generate_json(result))["total_items"] == 1
    assert "**Total items:** 1\n" in generate_markdown(result).decode("utf-8")
    assert "Items: 1 |" in generate_html(result).decode("utf-8")


def test_every_format_names_the_skipped_items():
    """A skipped item keeps its concepts, so a reader must see that it was skipped."""
    shared = _make_concept()
    own = _make_concept(label="Tax Law", iri_hash="RTaxLaw", iri="https://folio.openlegalstandard.org/RTaxLaw")
    req = _make_request(rows=[
        _make_row(item_index=0, source_text="DUI", selected_concepts=[shared]),
        _make_row(item_index=1, source_text="Tax", selected_concepts=[shared, own], status="skipped"),
        _make_row(item_index=2, source_text="Other", selected_concepts=[], status="skipped"),
    ])

    table = csv.DictReader(io.StringIO(generate_csv(req).decode("utf-8-sig")))
    assert [(r["Source"], r["Label"], r["Status"]) for r in table] == [
        ("DUI", "Criminal Law", "Completed"),
        ("Tax", "Criminal Law", "Skipped"),
        ("Tax", "Tax Law", "Skipped"),
        ("Other", "", "Skipped"),
    ]
    sheet = load_workbook(io.BytesIO(generate_excel(req))).active
    assert [row[-1].value for row in sheet] == ["Status", "Completed", "Skipped", "Skipped", "Skipped"]
    assert generate_markdown(req).decode("utf-8").count("| Skipped |") == 3
    assert [m["status"] for m in json.loads(generate_json(req))["mappings"]] == ["completed", "skipped", "skipped"]

    turtle = generate_rdf_turtle(req).decode("utf-8")
    assert turtle.count('folio-mapper:skippedSubject "Tax"') == 2
    assert 'skippedSubject "DUI"' not in turtle
    # Nothing was selected for this item, so no concept can carry it.
    assert '[] folio-mapper:skippedSubject "Other" .' in turtle
    graph = json.loads(generate_json_ld(req))
    assert [n.get("folio-mapper:skippedSubject") for n in graph["@graph"]] == [None, "Tax", "Tax", "Other"]
    assert "folio-mapper" in graph["@context"]

    page = generate_html(req).decode("utf-8")
    tree, listing = page.split('<div id="table-section"')
    # A concept that a finished item shares is not a skipped one.
    assert '<span class="tree-label">Tax Law</span><span class="conf-badge"' in tree
    assert tree.count('<span class="skipped-item">Skipped</span>') == 1
    assert listing.count('<span class="skipped-item">Skipped</span>') == 3


def test_full_ontology_interactive_view_shows_only_input_rows():
    """An ontology row must not take over an input item's place in the view."""
    from app.services.export_interactive_html import generate_interactive_html

    result = _full_ontology([_make_row(selected_concepts=[], source_text="Unmapped")])
    with patch("app.services.export_interactive_html.build_entity_graph") as build_graph:
        html = generate_interactive_html(result)

    build_graph.assert_not_called()
    payload = html.split('id="interactive-mapping-data" type="application/json">')[1].split("</script>")[0]
    assert json.loads(payload) == {"0": []}


@pytest.mark.parametrize(
    ("lang", "expected"),
    [("es", "Ley (ES)"), ("pt", "Lei"), ("de", "Recht"), ("en", "Law (US)"), ("fr", "Droit"), ("ar", "")],
)
def test_language_columns_match_regional_folio_tags(lang, expected):
    translations = {
        "es-mx": "Ley (MX)", "es-es": "Ley (ES)", "pt-br": "Lei", "de-de": "Recht",
        "en-gb": "Law (GB)", "en-us": "Law (US)", "fr": "Droit", "fr-fr": "Droit (FR)",
    }
    req = _make_request(
        rows=[_make_row(selected_concepts=[_make_concept(translations=translations)])],
        options=_make_options(languages=[lang]),
    )

    header, row = csv.reader(io.StringIO(generate_csv(req).decode("utf-8-sig")))

    assert row[next(i for i, name in enumerate(header) if name.startswith("Label ("))] == expected


def test_translations_endpoint_helper_matches_regional_folio_tags():
    from app.services.export_service import get_translations

    folio = {"RLaw": MagicMock(translations={"es-es": "Ley", "de-de": "Recht"})}
    with patch("app.services.export_service.get_folio", return_value=folio):
        assert get_translations(["RLaw"], ["es", "de", "ja"]) == {"RLaw": {"es": "Ley", "de": "Recht"}}


def test_markdown_cells_survive_a_round_trip():
    """Pipes and line breaks stay inside their cell when the table is read back."""
    from app.services.text_parser import parse_text

    req = _make_request(rows=[
        _make_row(source_text="Lease | Sublease", note="line one\r\nline two"),
        _make_row(item_index=1, source_text="Tort\nLaw"),
    ])

    result = parse_text(generate_markdown(req).decode())

    assert [item.text for item in result.items] == ["Lease | Sublease", "Tort<br>Law"]
    assert "line one<br>line two" in result.raw_preview[1]


@pytest.mark.parametrize("backslashes", [0, 1, 2, 3])
def test_backslashes_before_a_pipe_do_not_split_the_markdown_cell(backslashes):
    from app.services.text_parser import _split_markdown_row

    text = "Lease " + "\\" * backslashes + "| Sublease"
    lines = generate_markdown(_make_request(rows=[_make_row(source_text=text)])).decode().splitlines()
    header, _, row = [_split_markdown_row(line) for line in lines if line.startswith("|")]

    assert len(row) == len(header)
    assert row[0].startswith("Lease ") and row[0].endswith("| Sublease")
    assert row[1] == "Criminal Law"


def test_turtle_escapes_control_characters_and_unusual_hashes():
    concept = _make_concept(iri_hash="-AKi-qd", parent_iri_hash="-Cm9mv", see_also=["-G8i", "RCivilLaw"])
    req = _make_request(rows=[_make_row(source_text='Two\r\n"lines"\tand \\ more', selected_concepts=[concept])])

    text = generate_rdf_turtle(req).decode()

    assert '"Two\\r\\n\\"lines\\"\\tand \\\\ more"' in text
    assert "\n<https://folio.openlegalstandard.org/-AKi-qd>\n" in text
    assert "skos:broader <https://folio.openlegalstandard.org/-Cm9mv>" in text
    assert "rdfs:seeAlso <https://folio.openlegalstandard.org/-G8i>" in text
    assert "rdfs:seeAlso folio:RCivilLaw" in text


def test_excel_export_accepts_pasted_control_characters():
    req = _make_request(rows=[_make_row(source_text="Tort\x0bLaw", note="see\x07 below")])

    sheet = load_workbook(io.BytesIO(generate_excel(req))).active

    assert sheet["A2"].value == "TortLaw"
    assert sheet["G2"].value == "see below"


def test_see_also_prose_is_not_exported_as_a_reference():
    owl_class = _mock_owl_class(
        iri_hash="RCriminalLaw", label="Criminal Law",
        see_also=["A lease is a contract.", "https://folio.openlegalstandard.org/RCivilLaw"],
    )
    folio = _make_mock_folio({"RCriminalLaw": owl_class})
    with patch("app.services.export_scope.get_branch_for_class", return_value="Area of Law"):
        assert enrich_concept(folio, "RCriminalLaw").see_also == ["RCivilLaw"]


@pytest.mark.parametrize("text", ["=Contracts & Torts", "=SUM(A1:A2)", "#N/A", "#REF!"])
def test_excel_keeps_text_that_looks_like_a_formula_or_an_error(text):
    row = _make_row(source_text=text, note=text)
    sheet = load_workbook(io.BytesIO(generate_excel(_make_request(rows=[row])))).active
    cells = {header.value: cell for header, cell in zip(sheet[1], sheet[2])}
    for column in ("Source", "Notes"):
        assert (cells[column].value, cells[column].data_type) == (text, "s")
