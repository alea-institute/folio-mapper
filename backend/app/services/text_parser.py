from __future__ import annotations

import csv
import io
import re

from app.models.parse_models import ParseItem, ParseResult
from app.services.file_parser import parse_tabular
from app.services.hierarchy_detector import (
    detect_hierarchy,
    expand_multi_value_rows,
    parse_hierarchical,
)


_MARKDOWN_SEPARATOR = re.compile(r"^[\s|:\-]+$")
# "1.", "(2)", "a)", "iv.", or a bullet, as word processors write list numbers.
_LIST_MARKER = re.compile(r"\(?(?:\d{1,4}|[A-Za-z]|[ivxlc]{1,6})[.)]|[•◦▪·*\-–o]")


def _has_tabs(lines: list[str]) -> bool:
    """Return True if any non-blank line contains a tab character."""
    return any("\t" in line for line in lines if line.strip())


def _is_markdown_separator(line: str) -> bool:
    return "-" in line and _MARKDOWN_SEPARATOR.fullmatch(line) is not None


def _parse_tab_delimited(text: str) -> list[list[str]]:
    """Split tab-delimited text into rows, keeping blank cells (they indicate hierarchy)."""
    rows = _read_quoted_cells(text) or [line.split("\t") for line in text.splitlines()]
    rows = [[cell.strip() for cell in row] for row in rows if any(cell.strip() for cell in row)]
    return _drop_list_markers(rows)


def _drop_list_markers(rows: list[list[str]]) -> list[list[str]]:
    """Remove the number or bullet cell when every row of a pasted list has one."""
    unmarked: list[list[str]] = []
    for row in rows:
        level = next(i for i, cell in enumerate(row) if cell)
        text = row[level + 1 :]
        if not _LIST_MARKER.fullmatch(row[level]) or not any(text):
            return rows
        unmarked.append(row[:level] + text)
    return unmarked


def _read_quoted_cells(text: str) -> list[list[str]] | None:
    """Read a spreadsheet paste whose quoted cells hold line breaks, tabs, or quotes.

    Returns None when the quotes are ordinary text, so that they stay in the item.
    """
    if '"' not in text:
        return None
    try:
        rows = list(csv.reader(io.StringIO(text, newline=""), delimiter="\t", strict=True))
    except csv.Error:
        return None
    # A cell that spans rows and columns comes from two stray quotes, not from a
    # spreadsheet. Reading it as one cell would merge those rows.
    if any("\t" in cell and ("\n" in cell or "\r" in cell) for row in rows for cell in row):
        return None
    escaped = any(char in cell for row in rows for cell in row for char in '\n\r\t"')
    return rows if escaped else None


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
    """Split Markdown tables into the first table's header and all the data rows."""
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
    previous_was_row = True  # The first table's rows start right below its separator.
    starts_block = False
    for line in lines[separator_index + 1 :]:
        if "|" not in line:
            previous_was_row = False
            continue
        if _is_markdown_separator(line):
            # A row right above another separator is a later table's header.
            if previous_was_row and starts_block:
                rows.pop()
            previous_was_row = False
            continue
        starts_block = not previous_was_row
        rows.append(_split_markdown_row(line.strip()))
        previous_was_row = True
    return headers, rows


def parse_structured_text(text: str, column: int | None = None) -> ParseResult | None:
    """Parse a Markdown table or tab-delimited rows, or return None for plain text."""
    lines = text.splitlines()

    # Markdown first: a table can contain tabs, but tabbed rows have no pipe separator.
    headers, rows = _parse_markdown_table(lines)
    if headers is not None or rows:
        if column is None and detect_hierarchy(rows):
            rows = expand_multi_value_rows(rows)
            result = parse_hierarchical(rows, headers=headers)
        else:
            result = parse_tabular(rows, infer_headers=False, headers=headers, column=column)
        if headers is not None:
            result.raw_preview = [headers, *rows[:4]]
        return result

    if _has_tabs(lines):
        rows = _parse_tab_delimited(text)
        if column is None and detect_hierarchy(rows):
            # Skip header detection: indented text input has no headers.
            return parse_hierarchical(rows)
        return parse_tabular(rows, column=column)

    return None


def parse_text(text: str, column: int | None = None) -> ParseResult:
    """Parse free-form text input into items.

    Detects markdown tables and tab-delimited data and delegates to the
    tabular pipeline (with hierarchy detection). Falls back to one-item-per-line
    for plain text.
    """
    stripped = [line.strip() for line in text.splitlines() if line.strip()]

    if not stripped:
        return ParseResult(
            format="text_single",
            items=[],
            total_items=0,
        )

    structured = parse_structured_text(text, column)
    if structured is not None:
        return structured

    # Plain text fallback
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
