from io import BytesIO
from pathlib import Path
from unittest.mock import Mock
from xml.etree.ElementTree import ParseError

import pytest
from openpyxl import Workbook

from app.services import file_parser
from app.services.file_parser import parse_file


def test_parse_flat_csv(fixtures_dir: Path):
    content = (fixtures_dir / "flat.csv").read_bytes()
    result = parse_file(content, "flat.csv")
    assert result.format == "flat"
    assert result.total_items == 6
    assert result.items[0].text == "Contract Law"
    assert result.items[5].text == "Administrative Law"
    assert result.source_filename == "flat.csv"


def test_parse_hierarchical_csv(fixtures_dir: Path):
    content = (fixtures_dir / "hierarchical.csv").read_bytes()
    result = parse_file(content, "hierarchical.csv")
    assert result.format == "hierarchical"
    assert result.hierarchy is not None
    assert len(result.hierarchy) == 2  # Litigation + Transactional
    assert result.hierarchy[0].label == "Litigation"
    assert result.hierarchy[1].label == "Transactional"
    # Leaf nodes
    leaf_texts = [item.text for item in result.items]
    assert "Securities" in leaf_texts
    assert "Consumer Protection" in leaf_texts
    assert "Due Diligence" in leaf_texts


def test_parse_csv_with_header(fixtures_dir: Path):
    content = (fixtures_dir / "flat_with_header.csv").read_bytes()
    result = parse_file(content, "flat_with_header.csv")
    assert result.format == "flat"
    assert result.headers == ["Practice Area", "Description"]
    assert result.total_items == 3
    assert result.items[0].text == "Contract Law"


def test_parse_text_file():
    content = b"Contract Law\nTort Law\nProperty Law"
    result = parse_file(content, "items.txt")
    assert result.format == "flat"
    assert result.total_items == 3


def test_unsupported_extension():
    try:
        parse_file(b"data", "file.pdf")
        assert False, "Should have raised ValueError"
    except ValueError as e:
        assert "Unsupported file type" in str(e)


def test_file_too_large():
    content = b"x" * (11 * 1024 * 1024)
    try:
        parse_file(content, "big.csv")
        assert False, "Should have raised ValueError"
    except ValueError as e:
        assert "too large" in str(e)


def test_parse_tsv():
    content = b"Name\tDescription\nContract Law\tDeals with agreements\nTort Law\tDeals with civil wrongs"
    result = parse_file(content, "items.tsv")
    assert result.format == "flat"
    assert result.headers == ["Name", "Description"]
    assert result.total_items == 2
    assert result.items[0].text == "Contract Law"


def test_parse_invalid_xlsx(invalid_xlsx: bytes):
    with pytest.raises(ValueError, match=r"Invalid Excel workbook.*\.xlsx"):
        parse_file(invalid_xlsx, "bad.xlsx")


def test_parse_xlsx_closes_workbook_on_iteration_error(monkeypatch):
    def broken_rows(*, values_only):
        yield ("Contract Law",)
        raise ParseError("Malformed worksheet XML")

    workbook = Mock()
    workbook.active.iter_rows.side_effect = broken_rows
    monkeypatch.setattr("app.services.file_parser.load_workbook", lambda **kwargs: workbook)

    try:
        with pytest.raises(ValueError, match="Invalid Excel workbook"):
            parse_file(b"", "bad.xlsx")
    finally:
        workbook.close.assert_called_once_with()


def test_parse_xlsx_preserves_dimension_error(valid_xlsx: bytes, monkeypatch):
    monkeypatch.setattr("app.services.file_parser.MAX_ROWS", 1)

    with pytest.raises(ValueError, match=r"File has too many rows \(2\). Maximum is 1."):
        parse_file(valid_xlsx, "topics.xlsx")


@pytest.mark.parametrize("extension", ["csv", "tsv", "xlsx"])
def test_parse_at_tabular_dimension_limits(extension, monkeypatch):
    monkeypatch.setattr(file_parser, "MAX_ROWS", 3)
    monkeypatch.setattr(file_parser, "MAX_COLUMNS", 2)
    preview = [["Topic", "Code"], ["Contract Law", "1"], ["Tort Law", ""]]
    filename = f"topics.{extension}"

    if extension == "xlsx":
        workbook = Workbook()
        workbook.active.append(["Topic", "Code"])
        workbook.active.append(["Contract Law", 1])
        workbook.active.append(["Tort Law", None])
        with BytesIO() as buffer:
            workbook.save(buffer)
            content = buffer.getvalue()
    else:
        delimiter = "," if extension == "csv" else "\t"
        content = "\n".join(delimiter.join(row) for row in preview).encode()

    assert parse_file(content, filename).model_dump() == {
        "format": "flat",
        "items": [
            {"text": "Contract Law", "index": 0, "ancestry": []},
            {"text": "Tort Law", "index": 1, "ancestry": []},
        ],
        "hierarchy": None,
        "total_items": 2,
        "headers": ["Topic", "Code"],
        "source_filename": filename,
        "raw_preview": preview,
    }


@pytest.mark.parametrize("extension", ["csv", "tsv", "xlsx"])
@pytest.mark.parametrize(
    ("max_rows", "overflow_row", "message"),
    [
        (1, ["Tort Law"], "File has too many rows (2). Maximum is 1."),
        (2, ["Tort Law", "Extra"], "Row 2 has too many columns (2). Maximum is 1."),
    ],
    ids=["row-limit", "column-limit"],
)
def test_parse_stops_at_first_tabular_overflow(
    extension, max_rows, overflow_row, message, monkeypatch
):
    monkeypatch.setattr(file_parser, "MAX_ROWS", max_rows)
    monkeypatch.setattr(file_parser, "MAX_COLUMNS", 1)

    def rows():
        yield ["Contract Law"]
        yield overflow_row
        pytest.fail("The parser requested a row after the dimension overflow")

    if extension == "xlsx":
        workbook = Mock()
        workbook.active.iter_rows.return_value = rows()
        monkeypatch.setattr(file_parser, "load_workbook", lambda **kwargs: workbook)
    else:
        monkeypatch.setattr(file_parser.csv, "reader", lambda *args, **kwargs: rows())

    with pytest.raises(ValueError) as error:
        parse_file(b"", f"topics.{extension}")

    assert str(error.value) == message
    if extension == "xlsx":
        workbook.close.assert_called_once_with()
