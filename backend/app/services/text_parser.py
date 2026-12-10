from __future__ import annotations

import re

from app.models.parse_models import ParseItem, ParseResult
from app.services.file_parser import parse_tabular
from app.services.hierarchy_detector import detect_hierarchy, parse_hierarchical


_MARKDOWN_SEPARATOR = re.compile(r"^[\s|:\-]+$")


def _has_tabs(lines: list[str]) -> bool:
    """Return True if any non-blank line contains a tab character."""
    return any("\t" in line for line in lines if line.strip())


def _is_markdown_separator(line: str) -> bool:
    return "-" in line and _MARKDOWN_SEPARATOR.fullmatch(line) is not None


def _parse_tab_delimited(lines: list[str]) -> list[list[str]]:
    """Split tab-delimited lines into rows of cells."""
    rows: list[list[str]] = []
    for line in lines:
        if not line.strip():
            continue
        cells = line.split("\t")
        # Strip each cell but preserve empty strings (they indicate hierarchy)
        rows.append([cell.strip() for cell in cells])
    return rows


def _expand_multi_value_rows(rows: list[list[str]]) -> list[list[str]]:
    """Expand rows where multiple cells are filled into separate rows.

    In hierarchical Excel paste data, a row like ["Parent", "Child"] means
    the parent is at column 0 and the first child is at column 1. We expand
    this into two rows: ["Parent", ""] and ["", "Child"] so that the tree
    builder processes each value at its correct depth.
    """
    expanded: list[list[str]] = []
    for row in rows:
        filled_indices = [i for i, cell in enumerate(row) if cell.strip()]
        if len(filled_indices) <= 1:
            expanded.append(row)
        else:
            for idx in filled_indices:
                new_row = [""] * len(row)
                new_row[idx] = row[idx]
                expanded.append(new_row)
    return expanded


def _split_markdown_row(line: str) -> list[str]:
    """Split a stripped Markdown row at unescaped pipes and trim its cells."""
    cells: list[str] = []
    cell: list[str] = []
    escaped = False

    for char in line.removeprefix("|"):
        if char == "|":
            if escaped:
                cell[-1] = "|"
            else:
                cells.append("".join(cell).strip())
                cell.clear()
        else:
            cell.append(char)
        escaped = char == "\\" and not escaped

    # An unescaped closing pipe has already finished its cell.
    if cell or not line.endswith("|"):
        cells.append("".join(cell).strip())
    return cells


def _parse_markdown_table(
    lines: list[str],
) -> tuple[list[str] | None, list[list[str]]]:
    """Split a Markdown table into its explicit header and data rows."""
    separator_index = next(
        (
            index
            for index, line in enumerate(lines)
            if "|" in line and _is_markdown_separator(line)
        ),
        None,
    )
    if separator_index is None:
        return None, []

    headers = None
    if separator_index > 0:
        header_line = lines[separator_index - 1]
        if "|" in header_line:
            headers = _split_markdown_row(header_line.strip())

    rows: list[list[str]] = []
    for line in lines[separator_index + 1 :]:
        if "|" not in line or _is_markdown_separator(line):
            continue
        rows.append(_split_markdown_row(line.strip()))
    return headers, rows


def parse_text(text: str) -> ParseResult:
    """Parse free-form text input into items.

    Detects tab-delimited data and markdown tables and delegates to the
    tabular pipeline (with hierarchy detection). Falls back to one-item-per-line
    for plain text.
    """
    lines = text.splitlines()
    non_blank = [line for line in lines if line.strip()]

    if len(non_blank) == 0:
        return ParseResult(
            format="text_single",
            items=[],
            total_items=0,
        )

    # Tab-delimited detection (highest priority)
    if _has_tabs(non_blank):
        rows = _parse_tab_delimited(lines)
        if rows:
            if detect_hierarchy(rows):
                # Expand rows with multiple filled cells so each value
                # gets its own row at the correct depth, then parse
                # directly (skip header detection — text input has no headers)
                expanded = _expand_multi_value_rows(rows)
                return parse_hierarchical(expanded)
            return parse_tabular(rows)

    # Markdown table detection
    headers, rows = _parse_markdown_table(lines)
    if headers is not None or rows:
        if detect_hierarchy(rows):
            rows = _expand_multi_value_rows(rows)
            result = parse_hierarchical(rows)
        else:
            result = parse_tabular(rows, infer_headers=False)
        if headers is not None:
            result.headers = headers
            result.raw_preview = [headers, *rows[:4]]
        return result

    # Plain text fallback
    stripped = [line.strip() for line in lines if line.strip()]

    if len(stripped) == 1:
        return ParseResult(
            format="text_single",
            items=[ParseItem(text=stripped[0], index=0)],
            total_items=1,
        )

    items = [ParseItem(text=line, index=i) for i, line in enumerate(stripped)]
    return ParseResult(
        format="text_multi",
        items=items,
        total_items=len(items),
    )
