from __future__ import annotations

import csv
import io
from codecs import BOM_UTF16_BE, BOM_UTF16_LE
from contextlib import closing
from pathlib import Path
from zipfile import BadZipFile
from zlib import error as ZlibError

from openpyxl import load_workbook
from openpyxl.chartsheet import Chartsheet
from openpyxl.utils.exceptions import InvalidFileException

from app.models.parse_models import ParseItem, ParseResult
from app.services.hierarchy_detector import (
    detect_hierarchy,
    parse_hierarchical,
)


ALLOWED_EXTENSIONS = {".xlsx", ".csv", ".tsv", ".txt", ".md"}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB
MAX_ROWS = 50_000
MAX_COLUMNS = 50


def detect_headers(rows: list[list[str]]) -> tuple[list[str] | None, list[list[str]]]:
    """Heuristic: if the first row has all non-empty cells and the second row
    has a different pattern, treat the first row as headers."""
    if len(rows) < 2:
        return None, rows

    first = rows[0]
    second = rows[1]

    first_filled = all(c.strip() for c in first)
    second_has_blanks = any(not c.strip() for c in second)
    multi_col = len(first) >= 2

    if first_filled and second_has_blanks:
        # Hierarchical pattern: header row then indented data
        return [c.strip() for c in first], rows[1:]

    if first_filled and multi_col and len(rows) >= 3:
        # Multi-column flat: check if remaining rows share a consistent column count
        # and first row is plausibly a header (heuristic: all cells are short strings)
        data_rows = rows[1:]
        first_all_short = all(len(c.strip()) < 50 for c in first)
        if first_all_short:
            return [c.strip() for c in first], data_rows

    return None, rows


def parse_tabular(
    rows: list[list[str]], filename: str | None = None, *, infer_headers: bool = True
) -> ParseResult:
    """Extract tabular items, inferring headers when the caller requests it."""
    if not rows:
        return ParseResult(
            format="flat",
            items=[],
            total_items=0,
            source_filename=filename,
        )

    first_meaningful_row = 0
    headers, data_rows = None, rows
    if infer_headers:
        for row in rows:
            if any(cell.strip() for cell in row):
                break
            first_meaningful_row += 1
        detection_rows = rows[first_meaningful_row:] if first_meaningful_row else rows
        headers, data_rows = detect_headers(detection_rows)

    if detect_hierarchy(data_rows):
        result = parse_hierarchical(data_rows, headers=headers, filename=filename)
        if first_meaningful_row:
            result.raw_preview = rows[:5]
        return result

    # Flat: extract items from first non-empty column of each row
    items: list[ParseItem] = []
    for i, row in enumerate(data_rows):
        text = ""
        for cell in row:
            if cell.strip():
                text = cell.strip()
                break
        if text:
            items.append(ParseItem(text=text, index=len(items)))

    raw_preview = rows[:5]

    return ParseResult(
        format="flat",
        items=items,
        total_items=len(items),
        headers=headers,
        source_filename=filename,
        raw_preview=raw_preview,
    )


class _DimensionError(ValueError):
    """A tabular upload exceeded the configured dimensions."""


class _ActiveChartsheetError(ValueError):
    """The workbook opened on a chartsheet."""


def _validate_row_dimensions(row_number: int, column_count: int) -> None:
    if row_number > MAX_ROWS:
        raise _DimensionError(
            f"File has too many rows ({row_number:,}). Maximum is {MAX_ROWS:,}."
        )
    if column_count > MAX_COLUMNS:
        raise _DimensionError(
            f"Row {row_number} has too many columns ({column_count}). Maximum is {MAX_COLUMNS}."
        )


def _decode_text(content: bytes) -> str:
    """Honor a UTF-16 BOM before trying the legacy text encodings."""
    if content.startswith((BOM_UTF16_LE, BOM_UTF16_BE)):
        try:
            return content.decode("utf-16")
        except UnicodeDecodeError as exc:
            raise ValueError("Unable to decode file with supported encodings") from exc

    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError:
        return content.decode("latin-1")


def _read_csv(content: bytes, delimiter: str = ",") -> list[list[str]]:
    """Read CSV/TSV content and validate each row."""
    reader = csv.reader(
        io.StringIO(_decode_text(content), newline=""), delimiter=delimiter, strict=True
    )
    rows: list[list[str]] = []
    try:
        for row_number, row in enumerate(reader, start=1):
            _validate_row_dimensions(row_number, len(row))
            rows.append(row)
    except csv.Error as exc:
        file_type = "TSV" if delimiter == "\t" else "CSV"
        location = f" at line {reader.line_num}" if reader.line_num else ""
        raise ValueError(f"Invalid {file_type}{location}: {exc}.") from exc
    return rows


def _read_excel(content: bytes) -> list[list[str]]:
    """Read rows from the active worksheet of an Excel file."""
    try:
        with io.BytesIO(content) as source, closing(
            load_workbook(filename=source, read_only=True, data_only=True)
        ) as workbook:
            sheet = workbook.active
            if sheet is None:
                return []
            if isinstance(sheet, Chartsheet):
                raise _ActiveChartsheetError(
                    "The active Excel tab is a chart sheet. Activate a worksheet, "
                    "save the workbook, and upload it again."
                )
            rows: list[list[str]] = []
            for row_number, row in enumerate(sheet.iter_rows(values_only=True), start=1):
                _validate_row_dimensions(row_number, len(row))
                rows.append([str(cell) if cell is not None else "" for cell in row])
            return rows
    except (_DimensionError, _ActiveChartsheetError):
        raise
    except (
        BadZipFile,
        ZlibError,
        InvalidFileException,
        OSError,
        KeyError,
        IndexError,
        SyntaxError,  # XML parse errors from both lxml and ElementTree.
        TypeError,
        ValueError,
    ) as exc:
        raise ValueError(
            "Invalid Excel workbook. Save a new .xlsx copy and try again."
        ) from exc


def _read_text(content: bytes) -> list[list[str]]:
    """Read a plain text file as single-column rows."""
    return [[line] for line in _decode_text(content).splitlines() if line.strip()]


def parse_file(content: bytes, filename: str) -> ParseResult:
    """Dispatch file parsing based on extension."""
    ext = Path(filename).suffix.lower()

    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file type: {ext}. "
            f"Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}"
        )

    if len(content) > MAX_FILE_SIZE:
        raise ValueError(f"File too large. Maximum size is {MAX_FILE_SIZE // (1024*1024)}MB.")

    if ext == ".xlsx":
        rows = _read_excel(content)
    elif ext == ".csv":
        rows = _read_csv(content, delimiter=",")
    elif ext == ".tsv":
        rows = _read_csv(content, delimiter="\t")
    elif ext in (".txt", ".md"):
        rows = _read_text(content)
    else:
        raise ValueError(f"Unsupported file type: {ext}")

    result = parse_tabular(rows, filename=filename)
    return result
