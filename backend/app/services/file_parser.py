from __future__ import annotations

import csv
import io
from codecs import BOM_UTF16_BE, BOM_UTF16_LE, BOM_UTF32_BE, BOM_UTF32_LE
from collections.abc import Iterable, Sequence
from contextlib import closing
from itertools import islice
from pathlib import Path
from typing import NamedTuple
from xml.etree.ElementTree import iterparse
from zipfile import BadZipFile
from zlib import error as ZlibError

from openpyxl import Workbook, load_workbook
from openpyxl.chartsheet import Chartsheet
from openpyxl.utils import get_column_letter, range_boundaries
from openpyxl.utils.exceptions import InvalidFileException
from openpyxl.worksheet._read_only import ReadOnlyWorksheet

from app.models.parse_models import ParseItem, ParseResult
from app.services.hierarchy_detector import (
    is_code,
    opens_with_parent,
    parse_hierarchical,
    read_outline,
)


ALLOWED_EXTENSIONS = {".xlsx", ".csv", ".tsv", ".txt", ".md"}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB
MAX_ROWS = 50_000
MAX_COLUMNS = 50
# Excel's own last row. Blank rows up to here are skipped; no real sheet goes past it.
MAX_SHEET_ROWS = 1_048_576
# Blank formatted cells are skipped, but a sheet made of them must not run without end.
MAX_SCANNED_CELLS = 25_000_000
# Enough rows to tell a delimiter from punctuation inside labels.
_DELIMITER_SAMPLE_ROWS = 1_000


def detect_headers(rows: list[list[str]]) -> tuple[list[str] | None, list[list[str]]]:
    """Heuristic: if the first row has all non-empty cells and the second row
    has a different pattern, treat the first row as headers."""
    if len(rows) < 2 or _starts_with_numbered_row(rows):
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


def _split_title(rows: list[list[str]], *, merged: bool = False) -> tuple[str | None, list[list[str]]]:
    """Take a title off the top of a table: one cell, then a header row with several.

    A lone cell can also be the first item, so it counts as a title only when a blank row
    sets it apart, or when the workbook merges it across columns.
    """
    filled = [i for i, row in enumerate(rows) if any(cell.strip() for cell in row)][:2]
    if len(filled) < 2:
        return None, rows
    first, second = filled
    title = [cell.strip() for cell in rows[first] if cell.strip()]
    if len(title) > 1 or not (merged or second > first + 1):
        return None, rows
    table = rows[second:]
    if detect_headers(table)[0] is None:
        return None, rows
    return title[0], table


def _starts_with_numbered_row(rows: list[list[str]]) -> bool:
    """True if the first row opens with an identifier like every row below it.

    Later columns do not count: a header can hold years or quarters above figures.
    """

    def numbered(cell: str) -> bool:
        return is_code(cell) and any(char.isdigit() for char in cell)

    return all(numbered(row[0]) for row in rows if any(cell.strip() for cell in row))


def _filled_columns(rows: list[list[str]]) -> list[int]:
    width = max((len(row) for row in rows), default=0)
    return [i for i in range(width) if any(i < len(row) and row[i].strip() for row in rows)]


def _guess_label_column(rows: list[list[str]], columns: list[int]) -> int:
    """Return the first column of labels, or the first column if none holds any."""
    for column in columns:
        cells = [row[column] for row in rows if column < len(row) and row[column].strip()]
        if sum(is_code(cell) for cell in cells) <= len(cells) / 2:
            return column
    return columns[0]


def _indented_outline(
    rows: list[list[str]], indents: list[list[int]], column: int
) -> list[list[str]] | None:
    """Read one column's cell indentation as levels, or return None if it shows none.

    Each row of the result holds its label at the position of its level.
    """
    outline: list[list[str]] = []
    levels: list[int] = []
    for row, row_indents in zip(rows, indents):
        filled = [i for i, cell in enumerate(row) if cell.strip()]
        if not filled:
            continue
        # A row without a label keeps its first filled cell, beside the row above it.
        if column in filled:
            source, level = column, row_indents[column]
        else:
            source, level = filled[0], levels[-1] if levels else 0
        levels.append(level)
        outline.append([""] * level + [row[source].strip()])
    # An outline opens with a parent.
    if not levels or levels[0] != min(levels) or len(set(levels)) == 1:
        return None
    return outline


def parse_tabular(
    rows: list[list[str]],
    filename: str | None = None,
    *,
    infer_headers: bool = True,
    headers: list[str] | None = None,
    column: int | None = None,
    title: str | None = None,
    indents: list[list[int]] | None = None,
) -> ParseResult:
    """Extract tabular items, inferring headers when the caller requests it.

    A chosen column holds the items of a flat table, whatever the table's shape.
    `indents` holds the indentation of each cell, for a workbook that has any.
    """
    if not rows:
        return ParseResult(
            format="flat",
            items=[],
            total_items=0,
            source_filename=filename,
        )

    if infer_headers and title is None:
        title, rows = _split_title(rows)
    first_meaningful_row = 0
    data_rows = rows
    if infer_headers:
        for row in rows:
            if any(cell.strip() for cell in row):
                break
            first_meaningful_row += 1
        detection_rows = rows[first_meaningful_row:] if first_meaningful_row else rows
        headers, data_rows = detect_headers(detection_rows)
        if headers is not None and opens_with_parent(detection_rows):
            headers, data_rows = None, detection_rows

    outline = read_outline(data_rows) if column is None else None
    if outline is not None:
        result = parse_hierarchical(outline, headers=headers, filename=filename)
        result.raw_preview = data_rows[:5]
        if first_meaningful_row:
            result.raw_preview = rows[:5]
        if any(sum(bool(cell.strip()) for cell in row) > 1 for row in data_rows):
            result.columns = _column_names(data_rows, headers)
        result.title = title
        return result

    columns = _filled_columns(data_rows)
    if column is not None and column not in columns:
        raise ValueError(f"The table has no items in column {column + 1}.")
    label_column = column
    if label_column is None and columns:
        label_column = _guess_label_column(data_rows, columns)

    if indents is not None and label_column is not None:
        # Headers and blank rows come off the top only, so the last rows still match.
        indented = _indented_outline(data_rows, indents[len(indents) - len(data_rows) :], label_column)
        if indented is None and infer_headers and headers is not None:
            # Rows that open with a child, as in "Litigation" and then an indented
            # "Appeals", have lost their parent to the column names.
            with_first = _indented_outline(
                detection_rows, indents[len(indents) - len(detection_rows) :], label_column
            )
            if with_first is not None and any(len(row) == len(with_first[0]) for row in with_first[1:]):
                indented, headers, data_rows = with_first, None, detection_rows
        if indented is not None:
            result = parse_hierarchical(indented, headers=headers, filename=filename)
            result.raw_preview = rows[:5]
            if len(columns) > 1:
                result.columns = _column_names(data_rows, headers)
                result.label_column = label_column
            result.title = title
            result.indented = True
            return result

    # Flat: a row without a label keeps its first filled cell, so no row disappears.
    items: list[ParseItem] = []
    for row in data_rows:
        text = ""
        if label_column is not None and label_column < len(row):
            text = row[label_column].strip()
        text = text or next((cell.strip() for cell in row if cell.strip()), "")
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
        columns=_column_names(data_rows, headers) if len(columns) > 1 else None,
        label_column=label_column if len(columns) > 1 else None,
        title=title,
    )


def _column_names(rows: list[list[str]], headers: list[str] | None) -> list[str]:
    """Name every column, so the user can move the items to another one."""
    names = headers or []
    return [
        names[i] if i < len(names) and names[i] else f"Column {get_column_letter(i + 1)}"
        for i in range(max(len(row) for row in rows))
    ]


class _DimensionError(ValueError):
    """A tabular upload exceeded the configured dimensions."""


class _ActiveChartsheetError(ValueError):
    """The workbook opened on a chartsheet."""


class _MissingSheetError(ValueError):
    """The workbook has no visible worksheet of the requested name."""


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
        if row_number > MAX_SHEET_ROWS:
            raise _too_many_rows(row_number)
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


def _too_many_rows(row_number: int) -> _DimensionError:
    return _DimensionError(f"File has too many rows ({row_number:,}). Maximum is {MAX_ROWS:,}.")


def _validate_row_dimensions(row_number: int, column_count: int) -> None:
    if row_number > MAX_ROWS:
        raise _too_many_rows(row_number)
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


class _Sheet(NamedTuple):
    """The rows of one worksheet, and what the user should know about it."""

    rows: list[list[str]]
    sheets: list[str] = []  # Every visible worksheet.
    name: str | None = None
    hidden_columns: list[str] = []
    title: str | None = None
    indents: list[list[int]] | None = None


def _read_indents(workbook: Workbook, sheet: ReadOnlyWorksheet, rows: list[list[str]]) -> list[list[int]] | None:
    """Return the indentation of each cell, or None for a workbook without any."""
    if not any(alignment.indent for alignment in workbook._alignments):
        return None
    width = max((len(row) for row in rows), default=0)
    indents: list[list[int]] = []
    for cells in islice(sheet.iter_rows(max_col=width), len(rows)):
        row = [int(cell.alignment.indent) if cell.value is not None else 0 for cell in cells]
        indents.append(row + [0] * (width - len(row)))
    return indents


def _hidden_columns(sheet: ReadOnlyWorksheet) -> set[int]:
    """Return the positions of hidden columns, which the reader does not expose.

    They stand in the sheet's file ahead of the rows.
    """
    hidden: set[int] = set()
    with closing(sheet._get_source()) as source:
        for _, element in iterparse(source, events=("start",)):
            tag = element.tag.rpartition("}")[2]
            if tag == "sheetData":
                break
            if tag == "col" and element.get("hidden") in ("1", "true"):
                first, last = int(element.get("min")), int(element.get("max"))
                hidden.update(range(first - 1, min(last, MAX_COLUMNS)))
    return hidden


def _has_merged_title(sheet: ReadOnlyWorksheet, rows: list[list[str]]) -> bool:
    """True if the first filled row holds one cell, merged across columns.

    The reader does not expose merged cells. They stand in the sheet's file after the rows.
    """
    first = next((i for i, row in enumerate(rows) if any(cell.strip() for cell in row)), None)
    if first is None or sum(bool(cell.strip()) for cell in rows[first]) > 1:
        return False
    with closing(sheet._get_source()) as source:
        for _, element in iterparse(source):
            tag = element.tag.rpartition("}")[2]
            if tag == "mergeCell":
                left, top, right, bottom = range_boundaries(element.get("ref"))
                if top == bottom == first + 1 and right > left:
                    return True
            elif tag == "row":
                element.clear()
    return False


def _split_hidden(rows: list[list[str]], hidden: set[int]) -> tuple[list[list[str]], list[str]]:
    """Leave hidden columns out, and return their names: the first filled cell of each.

    A sheet whose filled columns are all hidden stays as it is.
    """
    filled = _filled_columns(rows)
    left_out = [i for i in filled if i in hidden]
    if not left_out or len(left_out) == len(filled):
        return rows, []
    names = [next(row[i].strip() for row in rows if i < len(row) and row[i].strip()) for i in left_out]
    return [[cell for i, cell in enumerate(row) if i not in hidden] for row in rows], names


def _visible_sheets(workbook: Workbook) -> list[str]:
    return [sheet.title for sheet in workbook.worksheets if sheet.sheet_state == "visible"]


def _read_excel(content: bytes, sheet_name: str | None = None) -> _Sheet:
    """Read rows from one worksheet of an Excel file: the named one, or the open one.

    Hidden columns are left out.
    """
    try:
        with io.BytesIO(content) as source, closing(
            load_workbook(filename=source, read_only=True, data_only=True)
        ) as workbook:
            if sheet_name is not None and sheet_name not in _visible_sheets(workbook):
                raise _MissingSheetError(f"This workbook has no sheet “{sheet_name}”.")
            sheet = workbook.active if sheet_name is None else workbook[sheet_name]
            if sheet is None:
                return _Sheet([])
            if isinstance(sheet, Chartsheet):
                raise _ActiveChartsheetError(
                    "The active Excel tab is a chart sheet. Activate a worksheet, "
                    "save the workbook, and upload it again."
                )
            # Trust the cells, not the saved sheet size, which can cover blank columns.
            sheet.reset_dimensions()
            rows = _collect_rows(sheet.iter_rows(values_only=True))
            # The title comes off first, because it can stand in a hidden column.
            indents = _read_indents(workbook, sheet, rows)
            title, rows = _split_title(rows, merged=_has_merged_title(sheet, rows))
            hidden = _hidden_columns(sheet)
            rows, left_out = _split_hidden(rows, hidden)
            if indents is not None:
                indents = indents[len(indents) - len(rows) :]
                if left_out:
                    indents = [[n for i, n in enumerate(row) if i not in hidden] for row in indents]
            width = max((len(row) for row in rows), default=0)
            rows = [row + [""] * (width - len(row)) for row in rows]
            return _Sheet(rows, _visible_sheets(workbook), sheet.title, left_out, title, indents)
    except (_DimensionError, _ActiveChartsheetError, _MissingSheetError):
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


def parse_file(
    content: bytes, filename: str, column: int | None = None, sheet: str | None = None
) -> ParseResult:
    """Dispatch file parsing based on extension.

    A chosen column holds the items instead of the one the parser would pick. A chosen
    sheet of a workbook replaces the one that was open when the user saved it.
    """
    ext = Path(filename).suffix.lower()

    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file type: {ext}. "
            f"Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}"
        )

    if len(content) > MAX_FILE_SIZE:
        raise ValueError(f"File too large. Maximum size is {MAX_FILE_SIZE // (1024*1024)}MB.")

    if ext == ".xlsx":
        read = _read_excel(content, sheet)
        result = parse_tabular(
            read.rows, filename=filename, column=column, title=read.title, indents=read.indents
        )
        if sheet is not None and not result.items:
            raise ValueError(f"The sheet “{sheet}” has no items.")
        if len(read.sheets) > 1:
            result.sheets, result.sheet = read.sheets, read.name
        result.hidden_columns = read.hidden_columns or None
        return result
    if ext == ".csv":
        rows = _read_csv(content, delimiter=",")
    elif ext == ".tsv":
        rows = _read_csv(content, delimiter="\t")
    elif ext in (".txt", ".md"):
        # Imported here because text_parser builds on parse_tabular above.
        from app.services.text_parser import parse_structured_text

        structured = parse_structured_text(_decode_text(content), column)
        if structured is not None:
            structured.source_filename = filename
            return structured
        rows = _read_text(content)
    else:
        raise ValueError(f"Unsupported file type: {ext}")

    result = parse_tabular(rows, filename=filename, column=column)
    return result
