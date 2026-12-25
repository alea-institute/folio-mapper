"""CSV files with other delimiters, and text files without a byte-order mark."""

import io

import pytest
from openpyxl import Workbook

from app.services.file_parser import parse_file

ROWS = [["Name", "Note"], ["Contract Law", "a, b"], ["Tort Law", "c"], ["Property Law", "d"]]


def _texts(content: bytes, name: str = "list.csv") -> list[str]:
    return [item.text for item in parse_file(content, name).items]


@pytest.mark.parametrize("delimiter", [";", "\t"])
def test_csv_with_another_delimiter(delimiter):
    content = "\n".join(delimiter.join(row) for row in ROWS).encode()
    result = parse_file(content, "list.csv")
    assert result.headers == ["Name", "Note"]
    assert [item.text for item in result.items] == ["Contract Law", "Tort Law", "Property Law"]


def test_quoted_semicolon_csv():
    assert _texts(b'"Name";"Note"\n"Contract; general";"x"\n"Tort Law";"y"\n') == [
        "Contract; general",
        "Tort Law",
    ]


@pytest.mark.parametrize("newline", ["\n", "\r\n"])
def test_excel_separator_line_is_not_an_item(newline):
    content = newline.join(["sep=;", "Contract Law;a", "Tort Law;b"]).encode()
    assert _texts(content) == ["Contract Law", "Tort Law"]


def test_semicolon_outline_keeps_its_hierarchy():
    result = parse_file(b"Law;;\n;Contracts;\n;;Formation\n;;Breach\n;Torts;\n", "list.csv")
    assert result.format == "hierarchical"
    assert result.items[2].ancestry == ["Law", "Contracts"]


def test_semicolons_inside_labels_stay():
    assert _texts(b"Contracts; general\nTorts\nProperty; real\n") == [
        "Contracts; general",
        "Torts",
        "Property; real",
    ]


def test_comma_wins_when_both_fit():
    assert _texts(b"Contracts; sales,a\nTorts; other,b\n") == ["Contracts; sales", "Torts; other"]


def test_an_error_in_a_comma_file_is_still_reported():
    with pytest.raises(ValueError, match="Invalid CSV at line"):
        parse_file(b'Contract Law,a\n"Tort Law,b\n', "list.csv")


@pytest.mark.parametrize("encoding", ["utf-16-le", "utf-16-be"])
@pytest.mark.parametrize("filename", ["list.csv", "list.txt"])
@pytest.mark.parametrize("labels", [["Contract Law", "Kündigung"], ["合同法基本原则", "侵权责任法", "物权"]])
def test_utf16_without_a_byte_order_mark(encoding, filename, labels):
    assert _texts("\r\n".join(labels).encode(encoding), filename) == labels


@pytest.mark.parametrize("filename", ["list.csv", "list.txt"])
def test_a_workbook_with_a_text_name_is_rejected(filename):
    workbook = Workbook()
    workbook.active.append(["Contract Law"])
    content = io.BytesIO()
    workbook.save(content)
    with pytest.raises(ValueError, match="not a text file"):
        parse_file(content.getvalue(), filename)


def test_a_stray_nul_does_not_turn_the_text_into_utf16():
    assert _texts(b"Contract Law\x00\nTort Law\n", "list.txt")[1] == "Tort Law"


def test_a_semicolon_inside_every_label_stays():
    labels = ["Contracts; general", "Torts; general", "Property; real"]
    result = parse_file("\n".join(labels).encode(), "list.csv")
    assert result.headers is None
    assert [item.text for item in result.items] == labels
