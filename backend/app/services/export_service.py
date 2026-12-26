"""Export service: generates CSV, Excel, JSON, RDF/Turtle, JSON-LD, Markdown, HTML."""

from __future__ import annotations

import csv
import html as html_mod
import io
import json
import re
from datetime import datetime, timezone
from urllib.parse import quote

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font

from app.models.export_models import ExportConcept, ExportOptions, ExportRequest, ExportRow
from app.services.branch_config import get_branch_color
from app.services.branch_sort import sort_branches
from app.services.export_interactive_html import generate_interactive_html
from app.services.export_scope import ONTOLOGY_ROW_STATUS, SKIPPED, collect_ancestor_metadata
from app.services.export_tree_html import BY_HAND, SKIPPED_BADGE, generate_tree_html_section
from app.services.folio_service import get_folio


# --- Translation support ---

# FOLIO tags translations by region ("es-es"), while users pick a language ("es").
_PREFERRED_REGIONS: dict[str, str] = {"en": "en-us", "es": "es-es", "pt": "pt-br"}


def _translation_tag(translations: dict[str, str], lang: str) -> str | None:
    """Return the tag of a language's label: its exact tag, then its main region."""
    regional = sorted(tag for tag in translations if tag.startswith(f"{lang}-"))
    tags = (lang, _PREFERRED_REGIONS.get(lang), *regional)
    return next((tag for tag in tags if tag and translations.get(tag)), None)


def _pick_translation(translations: dict[str, str], lang: str) -> str:
    """Return the label for a language, or an empty text."""
    tag = _translation_tag(translations, lang)
    return translations[tag] if tag else ""


def get_translations(
    iri_hashes: list[str], languages: list[str]
) -> dict[str, dict[str, str]]:
    """Fetch translations for concepts from FOLIO ontology.

    Returns: { iri_hash: { lang_code: translated_label } }
    """
    folio = get_folio()
    result: dict[str, dict[str, str]] = {}

    for iri_hash in iri_hashes:
        owl_class = folio[iri_hash]
        if not owl_class:
            continue

        translations: dict[str, str] = {}
        owl_translations = getattr(owl_class, "translations", None)
        if owl_translations:
            for lang in languages:
                label = _pick_translation(owl_translations, lang)
                if label:
                    translations[lang] = label

        if translations:
            result[iri_hash] = translations

    return result


# --- Column headers ---

LANG_NAMES: dict[str, str] = {
    "en": "English",
    "es": "Español",
    "fr": "Français",
    "de": "Deutsch",
    "zh": "中文",
    "ja": "日本語",
    "pt": "Português",
    "ar": "العربية",
    "ru": "Русский",
    "hi": "हिन्दी",
}


def _build_headers(options: ExportOptions) -> list[str]:
    headers = ["Source", "Ancestry", "Label", "IRI", "Branch"]
    if options.include_confidence:
        headers.append("Confidence")
    if options.include_notes:
        headers.append("Notes")
    for lang in options.languages:
        headers.append(f"Label ({LANG_NAMES.get(lang, lang)})")
    # Metadata columns (always present)
    headers.extend(["Definition", "Alt Labels", "Examples", "Hierarchy"])
    # Scope-aware columns
    if options.export_scope != "mapped_only":
        headers.extend(["Mapped", "Relationship", "Source Text"])
    # Last, so that the other columns keep their places.
    headers.append("Status")
    return headers


# --- Row flattening (one concept per row) ---


def _flatten_rows(
    rows: list[ExportRow], options: ExportOptions
) -> list[list[str]]:
    flat: list[list[str]] = []
    scope = options.export_scope
    for row in rows:
        ancestry_str = " > ".join(row.ancestry) if row.ancestry else ""
        status = "" if row.status == ONTOLOGY_ROW_STATUS else row.status.capitalize()
        if not row.selected_concepts:
            line: list[str] = [row.source_text, ancestry_str, "", "", ""]
            if options.include_confidence:
                line.append("")
            if options.include_notes:
                line.append(row.note or "")
            for _ in options.languages:
                line.append("")
            # Metadata columns
            line.extend(["", "", "", ""])
            if scope != "mapped_only":
                line.extend(["", "", ""])
            line.append(status)
            flat.append(line)
        else:
            for concept in row.selected_concepts:
                if options.iri_format == "hash":
                    iri_display = concept.iri_hash
                elif options.iri_format == "full_url":
                    iri_display = concept.iri
                else:
                    iri_display = f"{concept.iri_hash} ({concept.iri})"

                line = [
                    row.source_text,
                    ancestry_str,
                    concept.label,
                    iri_display,
                    concept.branch,
                ]
                if options.include_confidence:
                    line.append(BY_HAND if concept.score is None else str(round(concept.score, 1)))
                if options.include_notes:
                    line.append(row.note or "")
                for lang in options.languages:
                    line.append(_pick_translation(concept.translations, lang))
                # Metadata columns
                line.append(concept.definition or "")
                line.append("; ".join(concept.alternative_labels))
                line.append("; ".join(concept.examples))
                line.append(" > ".join(concept.hierarchy_path))
                # Scope-aware columns
                if scope != "mapped_only":
                    line.append("Yes" if concept.is_mapped else "No")
                    line.append(concept.relationship or "")
                    line.append(concept.mapping_source_text or "")
                line.append(status)
                flat.append(line)
    return flat


# --- Format generators ---


def generate_csv(request: ExportRequest) -> bytes:
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(_build_headers(request.options))
    writer.writerows(_flatten_rows(request.rows, request.options))
    return output.getvalue().encode("utf-8-sig")  # BOM for Excel compat


def generate_excel(request: ExportRequest) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "FOLIO Mappings"
    headers = _build_headers(request.options)
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True)
    for row_data in _flatten_rows(request.rows, request.options):
        # Excel files cannot hold control characters, which pasted text sometimes has.
        ws.append([ILLEGAL_CHARACTERS_RE.sub("", cell) for cell in row_data])
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            # The library makes "=..." a formula and "#N/A" an error value.
            if cell.data_type in ("f", "e"):
                cell.data_type = "s"
    for col in ws.columns:
        max_len = max(len(str(cell.value or "")) for cell in col)
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 2, 50)
    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()


def _item_count(request: ExportRequest) -> int:
    """Count the user's items, without the rows that the full ontology adds."""
    return sum(row.status != ONTOLOGY_ROW_STATUS for row in request.rows)


def generate_json(request: ExportRequest) -> bytes:
    now = datetime.now(timezone.utc).isoformat()
    options = request.options
    scope = options.export_scope

    def _concept_dict(c: ExportConcept) -> dict:
        d: dict = {
            "label": c.label,
            "iri": c.iri,
            "iri_hash": c.iri_hash,
            "branch": c.branch,
            "score": c.score,
            "chosen_by_hand": c.score is None,
            "definition": c.definition,
            "translations": c.translations,
            "alternative_labels": c.alternative_labels,
            "examples": c.examples,
            "hierarchy_path": c.hierarchy_path,
            "parent_iri_hash": c.parent_iri_hash,
            "see_also": c.see_also,
            "notes": c.notes,
            "deprecated": c.deprecated,
        }
        if not options.include_confidence:
            del d["score"]
        if scope != "mapped_only":
            d["is_mapped"] = c.is_mapped
            d["relationship"] = c.relationship
            d["mapping_source_text"] = c.mapping_source_text
        return d

    def _row_dict(row: ExportRow) -> dict:
        d: dict = {
            "source": row.source_text,
            "ancestry": row.ancestry,
            "status": row.status,
            "note": row.note,
            "concepts": [_concept_dict(c) for c in row.selected_concepts],
        }
        if not options.include_notes:
            del d["note"]
        return d

    data = {
        "exported": now,
        "source_file": request.source_file,
        "total_items": _item_count(request),
        "export_scope": scope,
        "mappings": [_row_dict(row) for row in request.rows],
    }
    return json.dumps(data, indent=2, ensure_ascii=False).encode("utf-8")


_TURTLE_LOCAL_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_-]*")


def _escape_turtle(s: str) -> str:
    # JSON string escapes are a subset of Turtle's, control characters included.
    return json.dumps(s, ensure_ascii=False)[1:-1]


def _turtle_iri(iri_hash: str) -> str:
    """Write a FOLIO IRI, in full when its hash is not a valid prefixed name."""
    if _TURTLE_LOCAL_NAME.fullmatch(iri_hash):
        return f"folio:{iri_hash}"
    return f"<https://folio.openlegalstandard.org/{quote(iri_hash)}>"


def _mapped_hashes(request: ExportRequest) -> set[str]:
    """The concepts that at least one item maps to.

    One item can select the parent of another item's concept. RDF readers merge
    everything about a concept, so its nodes must agree on whether it is mapped.
    """
    return {c.iri_hash for row in request.rows for c in row.selected_concepts if c.is_mapped}


def generate_rdf_turtle(request: ExportRequest) -> bytes:
    scope = request.options.export_scope
    mapped = _mapped_hashes(request)
    lines = [
        "@prefix folio: <https://folio.openlegalstandard.org/> .",
        "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .",
        "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
        "@prefix dcterms: <http://purl.org/dc/terms/> .",
        "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .",
        "@prefix folio-mapper: <https://folio.openlegalstandard.org/mapper/> .",
        "",
    ]
    for row in request.rows:
        if row.status == SKIPPED and not row.selected_concepts:
            # No concept carries this item, so a node without a name does.
            lines += [f'[] folio-mapper:skippedSubject "{_escape_turtle(row.source_text)}" .', ""]
        for concept in row.selected_concepts:
            props: list[str] = []
            props.append(f'    rdfs:label "{_escape_turtle(concept.label)}"')
            if concept.definition:
                props.append(f'    skos:definition "{_escape_turtle(concept.definition)}"')
            for alt in concept.alternative_labels:
                props.append(f'    skos:altLabel "{_escape_turtle(alt)}"')
            for lang in request.options.languages:
                if tag := _translation_tag(concept.translations, lang):
                    label = _escape_turtle(concept.translations[tag])
                    props.append(f'    skos:altLabel "{label}"@{tag}')
            for ex in concept.examples:
                props.append(f'    skos:example "{_escape_turtle(ex)}"')
            if concept.parent_iri_hash:
                props.append(f'    skos:broader {_turtle_iri(concept.parent_iri_hash)}')
            for sa in concept.see_also:
                props.append(f'    rdfs:seeAlso {_turtle_iri(sa)}')
            if concept.is_mapped:
                props.append(f'    dcterms:subject "{_escape_turtle(row.source_text)}"')
            if concept.is_mapped and row.status == SKIPPED:
                # Names the item, because other items can map to the same concept.
                props.append(f'    folio-mapper:skippedSubject "{_escape_turtle(row.source_text)}"')
            if scope != "mapped_only":
                mapped_val = "true" if concept.iri_hash in mapped else "false"
                props.append(f'    folio-mapper:isMapped "{mapped_val}"^^xsd:boolean')
                if concept.mapping_source_text:
                    props.append(f'    folio-mapper:mappedFrom "{_escape_turtle(concept.mapping_source_text)}"')
                if concept.relationship:
                    props.append(f'    folio-mapper:relationship "{_escape_turtle(concept.relationship)}"')

            lines.append(_turtle_iri(concept.iri_hash))
            for i, prop in enumerate(props):
                sep = " ." if i == len(props) - 1 else " ;"
                lines.append(f"{prop}{sep}")
            lines.append("")
    return "\n".join(lines).encode("utf-8")


def generate_json_ld(request: ExportRequest) -> bytes:
    scope = request.options.export_scope
    mapped = _mapped_hashes(request)
    context: dict = {
        "folio": "https://folio.openlegalstandard.org/",
        "skos": "http://www.w3.org/2004/02/skos/core#",
        "rdfs": "http://www.w3.org/2000/01/rdf-schema#",
        "dcterms": "http://purl.org/dc/terms/",
        "xsd": "http://www.w3.org/2001/XMLSchema#",
    }
    if scope != "mapped_only" or any(row.status == SKIPPED for row in request.rows):
        context["folio-mapper"] = "https://folio.openlegalstandard.org/mapper/"
    doc = {"@context": context, "@graph": []}
    for row in request.rows:
        if row.status == SKIPPED and not row.selected_concepts:
            doc["@graph"].append({"folio-mapper:skippedSubject": row.source_text})
        for concept in row.selected_concepts:
            node: dict = {
                "@id": f"folio:{concept.iri_hash}",
                "rdfs:label": concept.label,
            }
            if concept.is_mapped:
                node["dcterms:subject"] = row.source_text
            if concept.is_mapped and row.status == SKIPPED:
                node["folio-mapper:skippedSubject"] = row.source_text
            if concept.definition:
                node["skos:definition"] = concept.definition
            # Alt labels: translations + alternative_labels
            alt_labels = []
            if concept.translations:
                alt_labels.extend(
                    {"@value": label, "@language": lang}
                    for lang, label in concept.translations.items()
                )
            for alt in concept.alternative_labels:
                alt_labels.append({"@value": alt})
            if alt_labels:
                node["skos:altLabel"] = alt_labels
            for ex in concept.examples:
                node.setdefault("skos:example", []).append(ex)
            if concept.parent_iri_hash:
                node["skos:broader"] = {"@id": f"folio:{concept.parent_iri_hash}"}
            if concept.see_also:
                node["rdfs:seeAlso"] = [{"@id": f"folio:{sa}"} for sa in concept.see_also]
            if scope != "mapped_only":
                node["folio-mapper:isMapped"] = concept.iri_hash in mapped
                if concept.mapping_source_text:
                    node["folio-mapper:mappedFrom"] = concept.mapping_source_text
                if concept.relationship:
                    node["folio-mapper:relationship"] = concept.relationship
            doc["@graph"].append(node)
    return json.dumps(doc, indent=2, ensure_ascii=False).encode("utf-8")


def _markdown_cell(value: str) -> str:
    """Keep a value inside its table cell."""
    # Double the backslashes before a pipe, or they would cancel the pipe's own escape.
    escaped = re.sub(r"(\\*)\|", lambda match: match[1] * 2 + "\\|", value)
    return re.sub(r"\r\n|\r|\n", "<br>", escaped)


def generate_markdown(request: ExportRequest) -> bytes:
    now = datetime.now(timezone.utc).isoformat()
    lines = ["# FOLIO Mapping Results", ""]
    if request.source_file:
        lines.append(f"**Source:** {request.source_file}")
    lines.append(f"**Exported:** {now}")
    lines.append(f"**Total items:** {_item_count(request)}")
    lines.append("")

    headers = _build_headers(request.options)
    lines.append("| " + " | ".join(headers) + " |")
    lines.append("| " + " | ".join(["---"] * len(headers)) + " |")
    for flat_row in _flatten_rows(request.rows, request.options):
        lines.append("| " + " | ".join(_markdown_cell(c) for c in flat_row) + " |")
    lines.append("")
    return "\n".join(lines).encode("utf-8")


def _confidence_css_class(score_str: str) -> str:
    try:
        score = float(score_str)
        if score >= 90:
            return "conf-90"
        if score >= 75:
            return "conf-75"
        if score >= 60:
            return "conf-60"
        if score >= 45:
            return "conf-45"
        return "conf-low"
    except ValueError:
        return ""


def _build_branches_data(request: ExportRequest) -> list[dict]:
    """Group concepts by branch for tree rendering, deduplicated by iri_hash."""
    branch_seen: dict[str, dict[str, dict]] = {}  # branch -> {iri_hash -> concept_dict}
    kept = {c.iri_hash for row in request.rows if row.status != SKIPPED for c in row.selected_concepts}
    for row in request.rows:
        for concept in row.selected_concepts:
            d = concept.model_dump()
            d["skipped"] = concept.iri_hash not in kept
            h = concept.iri_hash
            existing = branch_seen.setdefault(concept.branch, {}).get(h)
            if existing is None or (d["score"] or 0) > (existing["score"] or 0):
                branch_seen.setdefault(concept.branch, {})[h] = d

    if not request.options.include_confidence:
        for concepts in branch_seen.values():
            for d in concepts.values():
                del d["score"]

    sorted_names = sort_branches(
        list(branch_seen.keys()),
        mode=request.options.branch_sort_mode,
        custom_order=request.options.custom_branch_order or None,
    )

    return [
        {
            "branch": name,
            "branch_color": get_branch_color(name),
            "concepts": list(branch_seen[name].values()),
        }
        for name in sorted_names
    ]


def generate_html(request: ExportRequest) -> bytes:
    headers = _build_headers(request.options)
    flat = _flatten_rows(request.rows, request.options)
    scope = request.options.export_scope
    now = datetime.now(timezone.utc).isoformat()

    include_tree = request.options.include_tree_section
    include_table = request.options.include_table_section
    include_interactive = request.input_hierarchy is not None

    # For scope exports, track which flat rows are mapped (by "Mapped" column value)
    mapped_col_idx = None
    if scope != "mapped_only" and "Mapped" in headers:
        mapped_col_idx = headers.index("Mapped")

    parts = [
        "<!DOCTYPE html>",
        "<html><head><meta charset='utf-8'>",
        "<meta name='viewport' content='width=device-width, initial-scale=1'>",
        "<title>FOLIO Mapping Report</title>",
        "<style>",
        "  body { font-family: -apple-system, sans-serif; margin: 0 auto; padding: 20px; }",
        "  body.has-table { max-width: 1200px; }",
        "  table { border-collapse: collapse; width: 100%; }",
        "  th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }",
        "  th { background: #f8f9fa; font-weight: 600; }",
        "  .conf-90 { background: #228B22; color: white; }",
        "  .conf-75 { background: #90EE90; }",
        "  .conf-60 { background: #FFD700; }",
        "  .conf-45 { background: #FF8C00; color: white; }",
        "  .conf-low { background: #D3D3D3; }",
        "  .mapped-row { border-left: 3px solid #22c55e; }",
        "  .skipped-item { margin-left: 6px; padding: 1px 6px; border-radius: 9999px; background: #fef3c7; color: #92400e; font-size: 11px; font-weight: 600; white-space: nowrap; }",
        "  .view-toggle { display: flex; gap: 8px; margin: 16px 0; }",
        "  .view-toggle button { padding: 6px 16px; border: 1px solid #d1d5db; border-radius: 6px; background: #f9fafb; cursor: pointer; font-size: 14px; color: #374151; }",
        "  .view-toggle button.active { background: #2563eb; color: white; border-color: #2563eb; }",
        "  .view-toggle button:hover:not(.active) { background: #e5e7eb; }",
        "</style></head>",
    ]

    # Body class: constrain width only when table-only or initial table view
    body_class = ""
    if include_table and not include_tree:
        body_class = ' class="has-table"'
    parts.append(f"<body{body_class}>")

    parts += [
        "<h1>FOLIO Mapping Report</h1>",
        f"<p>Source: {_html_escape(request.source_file or 'N/A')} | "
        f"Items: {_item_count(request)} | Exported: {now}</p>",
    ]

    # Count available sections for toggle bar
    section_count = sum([include_interactive, include_tree, include_table])

    if section_count >= 2:
        parts.append('<div class="view-toggle">')
        if include_interactive:
            # Interactive is default when available
            parts.append('<button class="active" onclick="toggleView(\'interactive\')">Interactive</button>')
        if include_tree:
            active = ' class="active"' if not include_interactive else ""
            parts.append(f'<button{active} onclick="toggleView(\'tree\')">Tree View</button>')
        if include_table:
            parts.append('<button onclick="toggleView(\'table\')">Table View</button>')
        parts.append('</div>')
        parts.append("""<script>
function toggleView(view) {
  var interactive = document.getElementById('interactive-section');
  var tree = document.getElementById('tree-section');
  var table = document.getElementById('table-section');
  var buttons = document.querySelectorAll('.view-toggle button');
  if (interactive) interactive.style.display = 'none';
  if (tree) tree.style.display = 'none';
  if (table) table.style.display = 'none';
  document.body.classList.remove('has-table');
  for (var i = 0; i < buttons.length; i++) buttons[i].className = '';
  if (view === 'interactive' && interactive) {
    interactive.style.display = '';
    for (var i = 0; i < buttons.length; i++) { if (buttons[i].textContent === 'Interactive') buttons[i].className = 'active'; }
  } else if (view === 'tree' && tree) {
    tree.style.display = '';
    for (var i = 0; i < buttons.length; i++) { if (buttons[i].textContent === 'Tree View') buttons[i].className = 'active'; }
  } else if (view === 'table' && table) {
    table.style.display = '';
    document.body.classList.add('has-table');
    for (var i = 0; i < buttons.length; i++) { if (buttons[i].textContent === 'Table View') buttons[i].className = 'active'; }
  }
}
</script>""")

    # Interactive section
    if include_interactive:
        interactive_html = generate_interactive_html(request)
        parts.append(interactive_html)

    # Tree section
    if include_tree:
        branches_data = _build_branches_data(request)
        all_concepts = [
            concept
            for row in request.rows
            for concept in row.selected_concepts
        ]
        ancestor_meta = collect_ancestor_metadata(all_concepts)
        tree_html = generate_tree_html_section(branches_data, ancestor_metadata=ancestor_meta)
        # Hide tree if interactive or another section is the default
        tree_hidden = include_interactive or (section_count >= 2 and not include_interactive)
        if tree_hidden and not include_interactive:
            tree_hidden = False  # Tree is default when no interactive
        if include_interactive:
            parts.append(f'<div id="tree-section" style="display:none">{tree_html}</div>')
        else:
            parts.append(tree_html)

    # Without any other section, the table stays, so the report is never empty.
    has_other_section = include_interactive or include_tree
    if has_other_section and not include_table:
        parts.append("</body></html>")
        return "\n".join(parts).encode("utf-8")

    # Table section — hidden while another section shows first
    table_display = ' style="display:none"' if has_other_section else ""
    parts.append(f'<div id="table-section"{table_display}>')
    parts.append("<table>")
    parts.append(
        "<thead><tr>"
        + "".join(f"<th>{_html_escape(h)}</th>" for h in headers)
        + "</tr></thead>"
    )
    parts.append("<tbody>")
    for row_data in flat:
        row_class = ""
        if mapped_col_idx is not None and mapped_col_idx < len(row_data) and row_data[mapped_col_idx] == "Yes":
            row_class = ' class="mapped-row"'
        parts.append(f"<tr{row_class}>")
        for i, cell in enumerate(row_data):
            css = ""
            if i < len(headers) and headers[i] == "Confidence" and cell:
                cls = _confidence_css_class(cell)
                if cls:
                    css = f' class="{cls}"'
            # The last column can be far off screen, so say it beside the item too.
            badge = SKIPPED_BADGE if i == 0 and row_data[-1] == "Skipped" else ""
            parts.append(f"<td{css}>{_html_escape(str(cell))}{badge}</td>")
        parts.append("</tr>")
    parts.append("</tbody></table>")
    parts.append("</div>")  # table-section

    parts.append("</body></html>")
    return "\n".join(parts).encode("utf-8")


def _html_escape(s: str) -> str:
    return html_mod.escape(s, quote=True)


