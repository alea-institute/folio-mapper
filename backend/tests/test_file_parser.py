import csv
import subprocess
import sys
from codecs import BOM_UTF16_BE, BOM_UTF16_LE
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock
from xml.etree.ElementTree import ParseError
from zipfile import ZipFile

import pytest
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font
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
        "columns": ["Topic", "Code"],
        "label_column": 0,
        "sheets": None,
        "sheet": None,
        "hidden_columns": None,
        "title": None,
        "indented": False,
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


# --- Rows that earlier versions lost, merged, or mangled ---


def _xlsx(rows, format_cell: str | None = None) -> bytes:
    workbook = Workbook()
    for row in rows:
        workbook.active.append(row)
    if format_cell:
        workbook.active[format_cell].font = Font(bold=True)
    with BytesIO() as buffer:
        workbook.save(buffer)
        return buffer.getvalue()


def _texts(result) -> list[str]:
    return [item.text for item in result.items]


@pytest.mark.parametrize("filename", ["areas.md", "areas.txt"])
def test_uploaded_markdown_table_matches_the_pasted_one(filename):
    text = "| Area | Note |\n| --- | --- |\n| Contracts | x |\n| Torts | y |\n"

    result = parse_file(text.encode(), filename)

    assert _texts(result) == ["Contracts", "Torts"]
    assert result.headers == ["Area", "Note"]
    assert result.source_filename == filename


def test_uploaded_indented_text_keeps_its_hierarchy():
    result = parse_file(b"Litigation\n\tTorts\n\tContracts\n\t\tLeases\n", "areas.txt")

    assert result.format == "hierarchical"
    assert result.source_filename == "areas.txt"
    assert result.items[3].ancestry == ["Litigation", "Contracts"]


@pytest.mark.parametrize("filename", ["areas.txt", "areas.csv"])
def test_windows_1252_punctuation_does_not_split_or_garble_rows(filename):
    lines = ["Clients\u2019 rights", "Notice\u2026 waived", "Caf\u00e9 \u2013 lease"]

    result = parse_file("\n".join(lines).encode("cp1252"), filename)

    assert _texts(result) == lines


@pytest.mark.parametrize("encoding", ["utf-32", "utf-32-be"])
def test_utf32_upload_is_decoded(encoding):
    bom = b"\x00\x00\xfe\xff" if encoding == "utf-32-be" else b""

    result = parse_file(bom + "Contracts\nTorts".encode(encoding), "areas.csv")

    assert _texts(result) == ["Contracts", "Torts"]


def test_hierarchical_file_keeps_every_filled_cell():
    result = parse_file(
        b"Area,Topic,Detail\nLitigation,Torts,\n,,Injury\n,,Auto\n,Contracts,\n,,Leases\n",
        "areas.csv",
    )

    assert [(item.text, item.ancestry) for item in result.items] == [
        ("Litigation", []),
        ("Torts", ["Litigation"]),
        ("Injury", ["Litigation", "Torts"]),
        ("Auto", ["Litigation", "Torts"]),
        ("Contracts", ["Litigation"]),
        ("Leases", ["Litigation", "Contracts"]),
    ]


def test_blank_second_row_does_not_turn_the_first_item_into_a_header():
    result = parse_file(_xlsx([["Contracts"], [None], ["Torts"], ["Tax"]]), "areas.xlsx")

    assert result.headers is None
    assert _texts(result) == ["Contracts", "Torts", "Tax"]


@pytest.mark.parametrize("format_cell", ["XFD1", "A1048576"])
def test_blank_formatted_cells_do_not_count_toward_the_limits(format_cell):
    result = parse_file(_xlsx([["Contracts"], ["Torts"]], format_cell), "areas.xlsx")

    assert _texts(result) == ["Contracts", "Torts"]


def test_trailing_blank_csv_columns_do_not_count_toward_the_limits():
    result = parse_file(b"Contracts" + b"," * 60 + b"\nTorts\n", "areas.csv")

    assert _texts(result) == ["Contracts", "Torts"]


def test_data_past_blank_columns_still_counts_toward_the_limits():
    with pytest.raises(ValueError, match=r"Row 2 has too many columns \(61\)"):
        parse_file(b"Contracts\nTorts" + b"," * 60 + b"x\n", "areas.csv")


def test_scan_of_blank_formatted_cells_is_bounded(monkeypatch):
    monkeypatch.setattr(file_parser, "MAX_SCANNED_CELLS", 100)

    with pytest.raises(ValueError, match="too many blank formatted cells"):
        parse_file(_xlsx([["Contracts"]], "XFD1"), "areas.xlsx")


def _xlsx_with_last_row(row_number: int) -> bytes:
    """Build a workbook with one label and one blank row at a given number."""
    with ZipFile(BytesIO(_xlsx([["Contracts"]]))) as source, BytesIO() as content:
        with ZipFile(content, "w") as target:
            for name in source.namelist():
                part = source.read(name)
                if name == "xl/worksheets/sheet1.xml":
                    part = part.replace(b"</sheetData>", b'<row r="%d"/></sheetData>' % row_number)
                target.writestr(name, part)
        return content.getvalue()


def test_blank_row_at_the_last_excel_row_is_accepted():
    result = parse_file(_xlsx_with_last_row(1_048_576), "areas.xlsx")

    assert _texts(result) == ["Contracts"]


def test_blank_rows_past_the_last_excel_row_are_rejected_in_time(tmp_path):
    workbook = tmp_path / "areas.xlsx"
    workbook.write_bytes(_xlsx_with_last_row(1_000_000_000))
    script = (
        "import sys; from pathlib import Path; from app.services.file_parser import parse_file\n"
        "try: parse_file(Path(sys.argv[1]).read_bytes(), 'areas.xlsx')\n"
        "except ValueError as exc: print(exc)"
    )

    # A separate process, so that the time limit can stop a parser that keeps counting.
    finished = subprocess.run(
        [sys.executable, "-c", script, str(workbook)],
        cwd=Path(__file__).parents[1],
        capture_output=True,
        text=True,
        timeout=20,
    )

    assert finished.stdout.strip() == (
        "File has too many rows (1,048,577). Maximum is 50,000."
    ), finished.stderr


def test_blank_csv_lines_past_the_last_excel_row_are_rejected():
    with pytest.raises(ValueError, match=r"too many rows \(1,048,577\)"):
        parse_file(b"Contracts" + b"\n" * 1_048_578, "areas.csv")


def test_the_user_can_pick_another_sheet_of_a_workbook():
    """People often save a workbook with its cover sheet open."""
    workbook = Workbook()
    workbook.active.title = "Read me"
    workbook.active.append(["Please review the second sheet."])
    practices = workbook.create_sheet("Practices")
    for row in (["Code", "Practice"], ["B1", "Bankruptcy"], ["T1", "Tax Law"]):
        practices.append(row)
    workbook.create_sheet("Blank")
    workbook.create_sheet("Old").sheet_state = "hidden"
    with BytesIO() as buffer:
        workbook.save(buffer)
        content = buffer.getvalue()

    opened = parse_file(content, "list.xlsx")
    assert (opened.sheets, opened.sheet) == (["Read me", "Practices", "Blank"], "Read me")
    chosen = parse_file(content, "list.xlsx", sheet="Practices")
    assert ([item.text for item in chosen.items], chosen.sheet) == (["Bankruptcy", "Tax Law"], "Practices")
    codes = parse_file(content, "list.xlsx", column=0, sheet="Practices")
    assert [item.text for item in codes.items] == ["B1", "T1"]
    with pytest.raises(ValueError, match="The sheet “Blank” has no items."):
        parse_file(content, "list.xlsx", sheet="Blank")
    with pytest.raises(ValueError, match="This workbook has no sheet “Old”."):
        parse_file(content, "list.xlsx", sheet="Old")


def _workbook_with_hidden_columns(rows, *letters):
    workbook = Workbook()
    for row in rows:
        workbook.active.append(row)
    for letter in letters:
        workbook.active.column_dimensions[letter].hidden = True
    with BytesIO() as buffer:
        workbook.save(buffer)
        return buffer.getvalue()


def test_hidden_columns_do_not_hold_the_items():
    """People hide old names and codes. The app must read the list that they see."""
    rows = [
        ["ID", "Old name", "Practice", "Lead"],
        [1001, "Creditor work", "Bankruptcy", "A. Lee"],
        [1002, "Revenue", "Tax Law", "R. Rao"],
        [1003, "Domestic", "Family Law", None],
    ]
    result = parse_file(_workbook_with_hidden_columns(rows, "A", "B"), "list.xlsx")

    assert [item.text for item in result.items] == ["Bankruptcy", "Tax Law", "Family Law"]
    assert result.columns == ["Practice", "Lead"]
    assert result.hidden_columns == ["ID", "Old name"]


def test_a_sheet_with_only_hidden_columns_is_still_read():
    result = parse_file(_workbook_with_hidden_columns([["Bankruptcy"], ["Tax Law"]], "A"), "list.xlsx")

    assert [item.text for item in result.items] == ["Bankruptcy", "Tax Law"]
    assert result.hidden_columns is None


@pytest.mark.parametrize("layout", ["blank row", "merged cells", "CSV"])
def test_a_title_above_the_table_is_not_an_item(layout):
    table = [["Practice Area", "Partner"], ["Bankruptcy", "A. Lee"], ["Tax Law", "R. Rao"], ["Antitrust", "M. Wu"]]
    title = ["Lowell LLP Practice Areas", ""]
    if layout == "CSV":
        content = "\n".join(",".join(row) for row in [title, ["", ""], *table]).encode()
        result = parse_file(content, "list.csv")
    else:
        workbook = Workbook()
        for row in [title, *([[]] if layout == "blank row" else []), *table]:
            workbook.active.append([cell or None for cell in row])
        if layout == "merged cells":
            workbook.active.merge_cells("A1:B1")
        with BytesIO() as buffer:
            workbook.save(buffer)
            result = parse_file(buffer.getvalue(), "list.xlsx")

    assert [item.text for item in result.items] == ["Bankruptcy", "Tax Law", "Antitrust"]
    assert (result.title, result.headers) == ("Lowell LLP Practice Areas", ["Practice Area", "Partner"])


@pytest.mark.parametrize(
    ("rows", "items"),
    [
        ("Bankruptcy,\nTax Law,R. Rao\nAntitrust,M. Wu\nAppeals,A. Lee", ["Bankruptcy", "Tax Law", "Antitrust", "Appeals"]),
        ("Bankruptcy\n\nTax Law\nAntitrust\nAppeals", ["Bankruptcy", "Tax Law", "Antitrust", "Appeals"]),
    ],
    ids=["no blank row", "one column"],
)
def test_a_lone_first_cell_without_a_table_stays_an_item(rows, items):
    result = parse_file(rows.encode(), "list.csv")
    assert ([item.text for item in result.items], result.title) == (items, None)


def test_a_title_over_a_hidden_column_is_not_its_name():
    rows = [["Practice Areas"], ["ID", "Practice", "Lead"], [1, "Bankruptcy", "A. Lee"], [2, "Tax Law", "R. Rao"]]
    workbook = Workbook()
    for row in rows:
        workbook.active.append(row)
    workbook.active.merge_cells("A1:C1")
    workbook.active.column_dimensions["A"].hidden = True
    with BytesIO() as buffer:
        workbook.save(buffer)
        result = parse_file(buffer.getvalue(), "list.xlsx")

    assert [item.text for item in result.items] == ["Bankruptcy", "Tax Law"]
    assert (result.title, result.hidden_columns) == ("Practice Areas", ["ID"])


def _indented_workbook(rows, indents, column=1):
    workbook = Workbook()
    for number, (row, indent) in enumerate(zip(rows, indents), start=1):
        workbook.active.append(row)
        if indent:
            workbook.active.cell(number, column).alignment = Alignment(indent=indent)
    with BytesIO() as buffer:
        workbook.save(buffer)
        return buffer.getvalue()


OUTLINE = ["Litigation", "Appeals", "Class Actions", "Securities", "Corporate", "Mergers"]
ANCESTRY = [[], ["Litigation"], ["Litigation"], ["Litigation", "Class Actions"], [], ["Corporate"]]


def test_cell_indentation_gives_the_levels():
    """Excel's "Increase Indent" is a format, so the text alone does not show it."""
    content = _indented_workbook([[label] for label in OUTLINE], [0, 1, 1, 2, 0, 1])
    result = parse_file(content, "list.xlsx")

    assert [(item.text, item.ancestry) for item in result.items] == list(zip(OUTLINE, ANCESTRY))
    assert (result.format, result.indented) == ("hierarchical", True)


def test_indentation_is_read_beside_a_title_headers_and_hidden_columns():
    rows = [["Practice Areas"], [None], ["ID", "Practice", "Lead"]]
    rows += [[number, label, "A. Lee"] for number, label in enumerate(OUTLINE)]
    content = _indented_workbook(rows, [0, 0, 0, 0, 2, 2, 4, 0, 2], column=2)
    workbook = load_workbook(BytesIO(content))
    workbook.active.column_dimensions["A"].hidden = True
    with BytesIO() as buffer:
        workbook.save(buffer)
        content = buffer.getvalue()

    result = parse_file(content, "list.xlsx")
    assert [(item.text, item.ancestry) for item in result.items] == list(zip(OUTLINE, ANCESTRY))
    assert (result.columns, result.label_column) == (["Practice", "Lead"], 0)
    # Another column holds no indentation, so it gives a flat list.
    leads = parse_file(content, "list.xlsx", column=1)
    assert (leads.format, leads.indented) == ("flat", False)


LEADS = ["A. Lee", "B. Kim", "C. Roe", "D. Poe", "E. Fox", "F. Orr"]


def test_the_first_parent_of_an_indented_table_is_no_column_name():
    rows = [list(row) for row in zip(OUTLINE, LEADS)]
    result = parse_file(_indented_workbook(rows, [0, 1, 1, 2, 0, 1]), "list.xlsx")

    assert [(item.text, item.ancestry) for item in result.items] == list(zip(OUTLINE, ANCESTRY))
    assert (result.headers, result.indented) == (None, True)


@pytest.mark.parametrize("indents", [[0, 0, 1, 1, 2, 0, 1], [2, 0, 1, 1, 2, 0, 1], [0, 1, 2, 2, 3, 1, 2]])
def test_an_indented_table_keeps_its_column_names(indents):
    rows = [["Practice", "Lead"], *(list(row) for row in zip(OUTLINE, LEADS))]
    result = parse_file(_indented_workbook(rows, indents), "list.xlsx")

    assert [(item.text, item.ancestry) for item in result.items] == list(zip(OUTLINE, ANCESTRY))
    assert (result.headers, result.indented) == (["Practice", "Lead"], True)


def test_items_that_all_stand_below_the_column_name_have_no_levels():
    rows = [["Practice", "Lead"], *(list(row) for row in zip(OUTLINE, LEADS))]
    result = parse_file(_indented_workbook(rows, [0, 1, 1, 1, 1, 1, 1]), "list.xlsx")

    assert [item.text for item in result.items] == OUTLINE
    assert (result.headers, result.indented) == (["Practice", "Lead"], False)


@pytest.mark.parametrize("indents", [[1, 1, 1, 1, 1, 1], [2, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]])
def test_indentation_without_levels_keeps_a_flat_list(indents):
    result = parse_file(_indented_workbook([[label] for label in OUTLINE], indents), "list.xlsx")
    assert [item.text for item in result.items] == OUTLINE
    assert (result.format, result.indented) == ("flat", False)
