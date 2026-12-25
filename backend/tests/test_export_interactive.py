"""Tests for the interactive HTML export section."""

from __future__ import annotations

import json

import pytest

from app.models.export_models import (
    ExportConcept,
    ExportOptions,
    ExportRequest,
    ExportRow,
    InputHierarchyNode,
)
from app.services.export_interactive_html import generate_interactive_html
from app.services.export_service import generate_html


def _make_concept(**overrides) -> ExportConcept:
    defaults = {
        "label": "Criminal Law",
        "iri": "https://folio.openlegalstandard.org/RCriminalLaw",
        "iri_hash": "RCriminalLaw",
        "branch": "Area of Law",
        "score": 85.0,
        "definition": "Law dealing with crimes and punishments",
        "translations": {},
        "alternative_labels": ["Penal Law"],
        "examples": ["Murder", "Theft"],
        "hierarchy_path": ["Area of Law", "Criminal Law"],
    }
    defaults.update(overrides)
    return ExportConcept(**defaults)


def _make_row(**overrides) -> ExportRow:
    defaults = {
        "item_index": 0,
        "source_text": "DUI Defense",
        "ancestry": ["Criminal Law"],
        "selected_concepts": [_make_concept()],
        "note": None,
        "status": "completed",
    }
    defaults.update(overrides)
    return ExportRow(**defaults)


def _make_options(**overrides) -> ExportOptions:
    defaults = {
        "format": "html",
        "include_confidence": True,
        "include_notes": True,
        "include_reasoning": False,
        "iri_format": "hash",
        "languages": [],
        "include_hierarchy": True,
    }
    defaults.update(overrides)
    return ExportOptions(**defaults)


def _make_hierarchy() -> list[InputHierarchyNode]:
    return [
        InputHierarchyNode(
            label="Criminal Law",
            depth=0,
            item_index=None,
            children=[
                InputHierarchyNode(
                    label="DUI Defense",
                    depth=1,
                    item_index=0,
                    children=[],
                ),
                InputHierarchyNode(
                    label="Theft Defense",
                    depth=1,
                    item_index=1,
                    children=[],
                ),
            ],
        ),
    ]


def _make_request(**overrides) -> ExportRequest:
    defaults = {
        "rows": [_make_row()],
        "options": _make_options(),
        "source_file": "test.txt",
        "session_created": None,
        "input_hierarchy": _make_hierarchy(),
    }
    defaults.update(overrides)
    return ExportRequest(**defaults)


def test_three_panels_present():
    """Interactive HTML has left, middle, and right panes."""
    req = _make_request()
    html = generate_interactive_html(req)
    assert 'class="int-left"' in html
    assert 'class="int-middle"' in html
    assert 'class="int-right"' in html


def test_json_data_blocks_embedded():
    """Interactive HTML embeds input, mapping, and metadata JSON blocks."""
    req = _make_request()
    html = generate_interactive_html(req)
    assert 'id="interactive-input-data"' in html
    assert 'id="interactive-mapping-data"' in html
    assert 'id="interactive-concept-metadata"' in html


def test_svg_overlay_present():
    """Interactive HTML includes SVG overlay for bezier lines."""
    req = _make_request()
    html = generate_interactive_html(req)
    assert 'id="int-svg-overlay"' in html
    assert "int-svg-overlay" in html


def test_the_keyboard_reaches_and_presses_each_row():
    html = generate_interactive_html(_make_request())
    # One helper serves the input items and the concepts.
    assert html.count("makeButton(el);") == 2
    assert "el.tabIndex = 0;" in html
    assert "el.addEventListener('keydown'" in html
    assert html.count("setAttribute('aria-label', 'Show or hide ") == 2


def test_the_input_side_marks_a_skipped_item():
    html = generate_interactive_html(_make_request(rows=[_make_row(), _make_row(item_index=1, status="skipped")]))
    data = html.split('id="interactive-input-data" type="application/json">')[1].split("</script>")[0]
    parent = json.loads(data)[0]
    assert [n["skipped"] for n in (parent, *parent["children"])] == [False, False, True]


def test_input_items_with_data_attributes():
    """Input data contains item_index for leaf nodes."""
    req = _make_request()
    html = generate_interactive_html(req)
    # JSON data is raw inside script tags (not HTML-escaped)
    assert '"item_index": 0' in html
    assert '"item_index": 1' in html


def test_folio_concepts_with_data_iri():
    """Mapping data contains concept iri_hash."""
    req = _make_request()
    html = generate_interactive_html(req)
    assert "RCriminalLaw" in html


def test_js_functions_present():
    """Interactive HTML includes core JS functions."""
    req = _make_request()
    html = generate_interactive_html(req)
    assert "renderInputTree" in html
    assert "renderOutputTree" in html
    assert "renderDetail" in html
    assert "drawLines" in html


@pytest.mark.parametrize("path", [["Service"], []])
def test_a_concept_without_a_place_below_its_branch_still_shows(path):
    """The view skips the first entry, so a shorter path left the concept out."""
    service = _make_concept(label="Service", iri_hash="RService", branch="Service", hierarchy_path=path)
    html = generate_interactive_html(_make_request(rows=[_make_row(selected_concepts=[service, _make_concept()])]))
    data = html.split('id="interactive-mapping-data" type="application/json">')[1].split("</script>")[0]
    assert [c["hierarchy_path"][1:] for c in json.loads(data)["0"]] == [["Service"], ["Criminal Law"]]


def test_self_contained_no_external_refs():
    """Interactive HTML has no external script or stylesheet references."""
    req = _make_request()
    html = generate_interactive_html(req)
    assert "src=" not in html.lower().replace('type="application/json"', "")
    assert "href=" not in html.lower()


def test_json_special_characters():
    """Special characters in labels are properly JSON-encoded in script blocks."""
    concept = _make_concept(label='Law of "Torts" & <Liability>')
    row = _make_row(selected_concepts=[concept])
    hierarchy = [
        InputHierarchyNode(
            label='Law of "Torts" & <Liability>',
            depth=0,
            item_index=0,
            children=[],
        ),
    ]
    req = _make_request(rows=[row], input_hierarchy=hierarchy)
    html = generate_interactive_html(req)
    # JSON inside script tags is raw (not HTML-escaped); special chars are JSON-escaped
    assert "Torts" in html
    # Angle brackets are preserved as-is in JSON inside script tags (safe for application/json)
    assert "<Liability>" in html


@pytest.mark.parametrize("label", ["<!--<script>", "</script>", "<b>Bold</b> & more"])
def test_labels_that_look_like_markup_stay_text(label):
    """A browser looks for tags inside a data block before it reads the JSON."""
    html = generate_html(_make_request(
        rows=[_make_row(source_text=label, selected_concepts=[_make_concept(label=label)])],
        input_hierarchy=[InputHierarchyNode(label=label, depth=0, item_index=0)],
    )).decode("utf-8")

    blocks = {}
    for block_id in (
        "interactive-input-data",
        "interactive-mapping-data",
        "interactive-concept-metadata",
        "tree-metadata",
    ):
        tail = html[html.index(">", html.index(f'id="{block_id}"')) + 1:]
        blocks[block_id] = tail[: tail.index("</script>")]
        assert "<!--" not in blocks[block_id]

    assert json.loads(blocks["interactive-input-data"])[0]["label"] == label
    assert json.loads(blocks["interactive-mapping-data"])["0"][0]["label"] == label
    assert json.loads(blocks["interactive-concept-metadata"])["RCriminalLaw"]["label"] == label
    assert json.loads(blocks["tree-metadata"])["RCriminalLaw"]["label"] == label


def test_flat_input_rendering():
    """Flat input (no hierarchy) renders as flat list."""
    flat_hierarchy = [
        InputHierarchyNode(label="Item A", depth=0, item_index=0, children=[]),
        InputHierarchyNode(label="Item B", depth=0, item_index=1, children=[]),
    ]
    concept_a = _make_concept(label="Concept A", iri_hash="RA")
    concept_b = _make_concept(label="Concept B", iri_hash="RB")
    rows = [
        _make_row(item_index=0, source_text="Item A", selected_concepts=[concept_a]),
        _make_row(item_index=1, source_text="Item B", selected_concepts=[concept_b]),
    ]
    req = _make_request(rows=rows, input_hierarchy=flat_hierarchy)
    html = generate_interactive_html(req)
    assert "Item A" in html
    assert "Item B" in html


def test_mapping_count_badges():
    """Mapping data includes concept count per item."""
    concept1 = _make_concept(iri_hash="R1", label="Concept 1")
    concept2 = _make_concept(iri_hash="R2", label="Concept 2")
    concept3 = _make_concept(iri_hash="R3", label="Concept 3")
    row = _make_row(selected_concepts=[concept1, concept2, concept3])
    req = _make_request(rows=[row])
    html = generate_interactive_html(req)
    # JSON data is raw; check mapping data contains 3 concepts for item 0
    assert '"0": [' in html  # item_index 0 has a list of concepts


def test_concept_metadata_includes_all_fields():
    """Concept metadata JSON includes definition, synonyms, examples, hierarchy."""
    req = _make_request()
    html = generate_interactive_html(req)
    assert "Law dealing with crimes and punishments" in html
    assert "Penal Law" in html
    assert "Murder" in html
    assert "Theft" in html


@pytest.mark.parametrize("chosen", [True, False])
def test_html_follows_the_confidence_option(chosen):
    request = _make_request(
        rows=[_make_row(selected_concepts=[_make_concept(score=87.3)])],
        options=_make_options(include_confidence=chosen, include_tree_section=True),
    )
    # The report holds the interactive view, the tree, and the table.
    assert ("87.3" in generate_html(request).decode("utf-8")) is chosen


def test_each_item_keeps_its_own_score_for_a_shared_concept():
    html = generate_interactive_html(_make_request(rows=[
        _make_row(),
        _make_row(item_index=1, selected_concepts=[_make_concept(score=None)]),
    ]))
    data = html.split('id="interactive-mapping-data" type="application/json">')[1].split("</script>")[0]
    scores = {item: (c[0]["score"], c[0]["by_hand"]) for item, c in json.loads(data).items()}
    assert scores == {"0": (85.0, False), "1": (None, True)}


def test_the_report_stacks_its_panes_on_a_phone():
    """Without a viewport line, phones lay the page out 980 pixels wide."""
    text = generate_html(_make_request(options=_make_options(include_tree_section=True))).decode("utf-8")
    assert "<meta name='viewport' content='width=device-width, initial-scale=1'>" in text
    narrow = text.split("@media (max-width: 900px) {")[1:]
    assert len(narrow) == 2
    assert "#interactive-section { flex-direction: column;" in narrow[0]
    assert ".tree-container { flex-direction: column;" in narrow[1]
