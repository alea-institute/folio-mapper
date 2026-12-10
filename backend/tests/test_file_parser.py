import csv
from codecs import BOM_UTF16_BE, BOM_UTF16_LE
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock
from xml.etree.ElementTree import ParseError

import pytest
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference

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


def test_parse_csv_with_header_after_blank_rows():
    content = b"\n , \nTopic,Code\nContract Law,1\nTort Law,2\nProperty Law,3\n"
    result = parse_file(content, "topics.csv")

    assert result.format == "flat"
    assert result.headers == ["Topic", "Code"]
    assert [item.text for item in result.items] == [
        "Contract Law",
        "Tort Law",
        "Property Law",
    ]
    assert result.raw_preview == [
        [],
        [" ", " "],
        ["Topic", "Code"],
        ["Contract Law", "1"],
        ["Tort Law", "2"],
    ]


@pytest.mark.parametrize("opening", [b"", b"\n"], ids=["ordinary", "padded"])
def test_parse_hierarchical_csv_with_header_preview(opening):
    content = opening + b"Topic,Subtopic\nCivil Law,\n,Contracts\n,Torts\n,Property\n"
    result = parse_file(content, "topics.csv")

    assert result.format == "hierarchical"
    assert result.headers == ["Topic", "Subtopic"]
    assert [(item.text, item.ancestry) for item in result.items] == [
        ("Civil Law", []),
        ("Contracts", ["Civil Law"]),
        ("Torts", ["Civil Law"]),
        ("Property", ["Civil Law"]),
    ]
    data_rows = [["Civil Law", ""], ["", "Contracts"], ["", "Torts"], ["", "Property"]]
    assert result.raw_preview == (
        [[], ["Topic", "Subtopic"], *data_rows[:3]] if opening else data_rows
    )


def test_parse_csv_with_only_blank_rows():
    result = parse_file(b"\n , \n,\n", "topics.csv")

    assert result.headers is None
    assert result.items == []
    assert result.raw_preview == [[], [" ", " "], ["", ""]]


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


@pytest.fixture(params=[("csv", ","), ("tsv", "\t")], ids=["csv", "tsv"])
def delimited_format(request):
    return request.param


def test_parse_rejects_unterminated_quoted_record(delimited_format):
    extension, delimiter = delimited_format
    content = f'Topic{delimiter}Code\r\n"Contract Law\r\nTort Law{delimiter}2\r\n'

    message = f"Invalid {extension.upper()} at line 3: unexpected end of data"
    with pytest.raises(ValueError, match=message):
        parse_file(content.encode(), f"topics.{extension}")


def test_parse_reports_oversized_field_at_physical_line(delimited_format):
    extension, delimiter = delimited_format
    large_field = "x" * (csv.field_size_limit() + 1)
    content = (
        f'Topic{delimiter}Code\r\n"Contract\r\nLaw"{delimiter}1\r\n'
        f"{large_field}{delimiter}2\r\n"
    )

    message = f"Invalid {extension.upper()} at line 4: field larger than field limit"
    with pytest.raises(ValueError, match=message):
        parse_file(content.encode(), f"topics.{extension}")


@pytest.mark.parametrize("newline", ["\r\n", "\r"], ids=["crlf", "cr"])
def test_parse_quoted_multiline_field(delimited_format, newline):
    extension, delimiter = delimited_format
    topic = f"Contract{delimiter}Law{newline}Agreements"
    content = newline.join(
        [f"Topic{delimiter}Code", f'"{topic}"{delimiter}1', f"Tort Law{delimiter}2", ""]
    )

    result = parse_file(content.encode(), f"topics.{extension}")

    assert result.headers == ["Topic", "Code"]
    assert [item.text for item in result.items] == [topic, "Tort Law"]


def test_parse_excel_style_utf16_tsv():
    content = BOM_UTF16_LE + (
        "Name\tDescription\r\nDroit civil\tContrats\r\nPénal\tInfractions\r\n"
    ).encode("utf-16-le")

    result = parse_file(content, "topics.tsv")

    assert result.headers == ["Name", "Description"]
    assert [item.text for item in result.items] == ["Droit civil", "Pénal"]


def test_parse_utf16_be_csv():
    content = BOM_UTF16_BE + "García\n陳".encode("utf-16-be")

    result = parse_file(content, "names.csv")

    assert [item.text for item in result.items] == ["García", "陳"]


@pytest.mark.parametrize(
    ("filename", "bom", "encoding"),
    [
        ("names.txt", BOM_UTF16_LE, "utf-16-le"),
        ("names.md", BOM_UTF16_BE, "utf-16-be"),
    ],
)
def test_parse_utf16_text(filename, bom, encoding):
    content = bom + "García\n\nŁódź\n".encode(encoding)

    result = parse_file(content, filename)

    assert [item.text for item in result.items] == ["García", "Łódź"]


@pytest.mark.parametrize("filename", ["names.csv", "names.txt"])
@pytest.mark.parametrize("encoding", ["utf-8-sig", "latin-1"])
def test_parse_legacy_text_encodings(filename, encoding):
    result = parse_file("García\nMüller".encode(encoding), filename)

    assert [item.text for item in result.items] == ["García", "Müller"]


@pytest.mark.parametrize("filename", ["bad.csv", "bad.txt"])
@pytest.mark.parametrize(
    "content",
    [BOM_UTF16_LE + b"A", BOM_UTF16_BE + b"\xd8\x00"],
    ids=["truncated-code-unit", "unpaired-surrogate"],
)
def test_parse_rejects_malformed_utf16(filename, content):
    with pytest.raises(ValueError, match="Unable to decode file with supported encodings"):
        parse_file(content, filename)


def test_parse_utf16_tsv_enforces_decoded_column_limit(monkeypatch):
    monkeypatch.setattr(file_parser, "MAX_COLUMNS", 1)
    content = BOM_UTF16_LE + '"Civil\tLaw"\r\nPénal\tExtra\r\n'.encode("utf-16-le")

    with pytest.raises(ValueError) as error:
        parse_file(content, "topics.tsv")

    assert str(error.value) == "Row 2 has too many columns (2). Maximum is 1."


def test_parse_invalid_xlsx(invalid_xlsx: bytes):
    with pytest.raises(ValueError, match=r"Invalid Excel workbook.*\.xlsx"):
        parse_file(invalid_xlsx, "bad.xlsx")


def test_parse_xlsx_rejects_active_chartsheet():
    workbook = Workbook()
    workbook.active.append(["Other worksheet", 0])
    worksheet = workbook.create_sheet("Topics")
    worksheet.append(["Contract Law", 1])
    worksheet.append(["Tort Law", 2])
    chart = BarChart()
    chart.add_data(Reference(worksheet, min_col=2, min_row=1, max_row=2))
    chartsheet = workbook.create_chartsheet("Chart")
    chartsheet.add_chart(chart)
    workbook.active = chartsheet

    with BytesIO() as content:
        workbook.save(content)
        with pytest.raises(ValueError, match="Activate a worksheet"):
            parse_file(content.getvalue(), "topics.xlsx")

    workbook.active = worksheet
    with BytesIO() as content:
        workbook.save(content)
        result = parse_file(content.getvalue(), "topics.xlsx")

    assert result.raw_preview == [["Contract Law", "1"], ["Tort Law", "2"]]
    assert [item.text for item in result.items] == ["Contract Law", "Tort Law"]


def test_parse_xlsx_preserves_empty_active_worksheet():
    workbook = Workbook()
    workbook.active.append(["Other worksheet"])
    workbook.active = workbook.create_sheet("Empty")

    with BytesIO() as content:
        workbook.save(content)
        result = parse_file(content.getvalue(), "topics.xlsx")

    assert result.total_items == 0
    assert result.items == []


def test_parse_xlsx_with_header_after_blank_row():
    workbook = Workbook()
    workbook.active.append([None, None])
    workbook.active.append(["Topic", "Code"])
    workbook.active.append(["Contract Law", 1])
    workbook.active.append(["Tort Law", 2])
    with BytesIO() as content:
        workbook.save(content)
        result = parse_file(content.getvalue(), "topics.xlsx")

    assert result.format == "flat"
    assert result.headers == ["Topic", "Code"]
    assert [item.text for item in result.items] == ["Contract Law", "Tort Law"]
    assert result.raw_preview == [
        ["", ""],
        ["Topic", "Code"],
        ["Contract Law", "1"],
        ["Tort Law", "2"],
    ]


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


@pytest.mark.parametrize(
    ("limit", "message"),
    [
        ("MAX_ROWS", "File has too many rows (2). Maximum is 1."),
        ("MAX_COLUMNS", "Row 2 has too many columns (2). Maximum is 1."),
    ],
    ids=["row-limit", "column-limit"],
)
def test_parse_csv_dimension_error_counts_blank_opening_row(limit, message, monkeypatch):
    monkeypatch.setattr(file_parser, limit, 1)

    with pytest.raises(ValueError) as error:
        parse_file(b"\nTopic,Code\n", "topics.csv")

    assert str(error.value) == message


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
