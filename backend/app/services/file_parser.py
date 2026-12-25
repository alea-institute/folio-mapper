from __future__ import annotations

import csv
import io
from codecs import BOM_UTF16_BE, BOM_UTF16_LE, BOM_UTF32_BE, BOM_UTF32_LE
from collections.abc import Iterable, Sequence
from contextlib import closing
from itertools import islice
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
# Blank formatted cells are skipped, but a sheet made of them must not run without end.
MAX_SCANNED_CELLS = 25_000_000
# Enough rows to tell a delimiter from punctuation inside labels.
_DELIMITER_SAMPLE_ROWS = 1_000


def detect_headers(rows: list[list[str]]) -> tuple[list[str] | None, list[list[str]]]:
    """Heuristic: if the first row has all non-empty cells and the second row
    has a different pattern, treat the first row as headers."""
    if len(rows) < 2:
        return None, rows

    first = rows[0]
    # A spacer row says nothing about the data's shape, so compare with the next filled row.
    second = next((row for row in rows[1:] if any(c.strip() for c in row)), rows[1])

    first_filled = all(c.strip() for c in first)
    second_has_blanks = any(not c.strip() for c in second)
    multi_col = len(first) >= 2

    if first_filled and multi_col and second_has_blanks:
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


def _filled_width(row: Sequence[object]) -> int:
    """Count the columns up to a row's last filled cell."""
    for index in range(len(row) - 1, -1, -1):
        cell = row[index]
        if cell is not None and str(cell).strip():
            return index + 1
    return 0


def _collect_rows(source: Iterable[Sequence[object]]) -> list[list[str]]:
    """Copy rows as text and enforce the limits on filled cells only.

    Spreadsheet programs often save blank, formatted cells far outside the data.
    """
    rows: list[list[str]] = []
    scanned_cells = 0
    for row_number, row in enumerate(source, start=1):
        width = _filled_width(row)
        if width:
            _validate_row_dimensions(row_number, width)
        scanned_cells += len(row)
        if scanned_cells > MAX_SCANNED_CELLS:
            raise _DimensionError(
                "The file has too many blank formatted cells. "
                "Copy the data into a new file and upload it again."
            )
        if row_number <= MAX_ROWS:
            rows.append([str(cell) if cell is not None else "" for cell in row[:MAX_COLUMNS]])
    return rows


def _validate_row_dimensions(row_number: int, column_count: int) -> None:
    if row_number > MAX_ROWS:
        raise _DimensionError(
            f"File has too many rows ({row_number:,}). Maximum is {MAX_ROWS:,}."
        )
    if column_count > MAX_COLUMNS:
        raise _DimensionError(
            f"Row {row_number} has too many columns ({column_count}). Maximum is {MAX_COLUMNS}."
        )


def _unmarked_utf16(content: bytes) -> str | None:
    """Decode UTF-16 that lacks a byte-order mark, or return None for other bytes.

    Such text holds a zero byte beside each basic character, always on the same side.
    """
    zeros = content.count(0)
    if not zeros or len(content) % 2:
        return None
    if zeros < len(content) / 5:
        # Few zeros mean another script, or a stray zero in valid UTF-8.
        try:
            content.decode("utf-8")
            return None
        except UnicodeDecodeError:
            pass
    second_byte_zeros = content[1::2].count(0) / zeros
    if 0.2 < second_byte_zeros < 0.8:
        return None
    try:
        return content.decode("utf-16-le" if second_byte_zeros >= 0.8 else "utf-16-be")
    except UnicodeDecodeError:
        return None


def _decode_text(content: bytes) -> str:
    """Honor a Unicode BOM before trying the legacy text encodings."""
    # The UTF-32 LE BOM begins with the UTF-16 LE BOM, so test the longer one first.
    if content.startswith((BOM_UTF32_LE, BOM_UTF32_BE)):
        try:
            return content.decode("utf-32")
        except UnicodeDecodeError as exc:
            raise ValueError("Unable to decode file with supported encodings") from exc
    if content.startswith((BOM_UTF16_LE, BOM_UTF16_BE)):
        try:
            return content.decode("utf-16")
        except UnicodeDecodeError as exc:
            raise ValueError("Unable to decode file with supported encodings") from exc

    unmarked = _unmarked_utf16(content)
    if unmarked is not None:
        return unmarked

    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError:
        pass
    if 0 in content:
        raise ValueError(
            "This is not a text file. If it is a spreadsheet, save it as .xlsx and upload it again."
        )
    try:
        # Windows programs save curly quotes, dashes, and ellipses in this encoding.
        return content.decode("cp1252")
    except UnicodeDecodeError:
        return content.decode("latin-1")


def _fits(text: str, delimiter: str) -> bool:
    """True if the delimiter splits every sampled row into the same number of columns."""
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)
    try:
        rows = [row for row in islice(reader, _DELIMITER_SAMPLE_ROWS) if any(row)]
    except csv.Error:
        return False
    # Programs write no space after a delimiter. People do, as in "Contracts; general".
    later_cells = [cell for row in rows for cell in row[1:] if cell]
    if delimiter == ";" and later_cells and all(cell[0] == " " for cell in later_cells):
        return False
    widths = {len(row) for row in rows}
    return len(widths) == 1 and widths.pop() > 1


def _csv_delimiter(text: str) -> tuple[str, str]:
    """Return a CSV file's delimiter and its text without Excel's "sep=" line."""
    first, newline, rest = text.partition("\n")
    marker = first.strip()
    if newline and len(marker) == 5 and marker.lower().startswith("sep="):
        return marker[4], rest
    # Excel writes semicolons where the comma is the decimal sign.
    others = [delimiter for delimiter in (";", "\t") if delimiter in text]
    if others and not _fits(text, ","):
        for delimiter in others:
            if _fits(text, delimiter):
                return delimiter, text
    return ",", text


def _read_csv(content: bytes, delimiter: str = ",") -> list[list[str]]:
    """Read CSV/TSV content and validate each row."""
    file_type = "TSV" if delimiter == "\t" else "CSV"
    text = _decode_text(content)
    if file_type == "CSV":
        delimiter, text = _csv_delimiter(text)
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)
    try:
        return _collect_rows(reader)
    except csv.Error as exc:
        location = f" at line {reader.line_num}" if reader.line_num else ""
        raise ValueError(f"Invalid {file_type}{location}: {exc}.") from exc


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
            # Trust the cells, not the saved sheet size, which can cover blank columns.
            sheet.reset_dimensions()
            rows = _collect_rows(sheet.iter_rows(values_only=True))
            width = max((len(row) for row in rows), default=0)
            return [row + [""] * (width - len(row)) for row in rows]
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
        # Imported here because text_parser builds on parse_tabular above.
        from app.services.text_parser import parse_structured_text

        structured = parse_structured_text(_decode_text(content))
        if structured is not None:
            structured.source_filename = filename
            return structured
        rows = _read_text(content)
    else:
        raise ValueError(f"Unsupported file type: {ext}")

    result = parse_tabular(rows, filename=filename)
    return result
