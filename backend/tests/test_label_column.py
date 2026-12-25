"""Which column of a flat table holds the items."""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.file_parser import parse_file
from app.services.text_parser import parse_text

LABELS = ["Contract Law", "Tort Law", "Property Law"]


def _table(codes, header="ID,Name,Notes"):
    rows = [f"{code},{label},about it" for code, label in zip(codes, LABELS)]
    return "\n".join([header, *rows]) + "\n"


def _texts(result):
    return [item.text for item in result.items]


@pytest.mark.parametrize(
    "codes",
    [
        ("1", "2", "3"),
        ("1.1", "1.2", "2"),
        ("CON-001", "TOR-002", "PRO-003"),
        ("https://example.org/a", "https://example.org/b", "https://example.org/c"),
    ],
)
def test_identifiers_are_not_items(codes):
    result = parse_file(_table(codes).encode(), "list.csv")
    assert _texts(result) == LABELS
    assert result.columns == ["ID", "Name", "Notes"]
    assert result.label_column == 1


def test_identifiers_without_a_header_are_not_items():
    result = parse_file("1,Contract Law\n2,Tort Law\n".encode(), "list.csv")
    assert _texts(result) == LABELS[:2]
    assert result.columns == ["Column A", "Column B"]


def test_chosen_column_wins():
    content = _table(("1", "2", "3")).encode()
    assert _texts(parse_file(content, "list.csv", column=0)) == ["1", "2", "3"]
    assert parse_file(content, "list.csv", column=2).label_column == 2


def test_blank_cell_in_the_label_column_keeps_its_row():
    result = parse_file(b"ID,Name\n1,Contract Law\nT-2,\n3,Property Law\n", "list.csv")
    assert _texts(result) == ["Contract Law", "T-2", "Property Law"]


def test_first_column_stays_the_default_when_it_holds_words():
    result = parse_file(b"Name,Code\nContract Law,C1\nTort Law,T1\n", "list.csv")
    assert _texts(result) == LABELS[:2]
    assert result.label_column == 0


def test_a_list_of_codes_keeps_its_first_column():
    result = parse_file(b"A1,B1\nA2,B2\nA3,B3\nA4,B4\n", "list.csv")
    assert result.label_column == 0


def test_one_column_needs_no_choice():
    result = parse_file(b"Contract Law\nTort Law\n", "list.csv")
    assert result.columns is None
    assert result.label_column is None


def test_paste_and_upload_agree():
    text = _table(("1", "2", "3")).replace(",", "\t")
    assert _texts(parse_text(text)) == LABELS
    assert _texts(parse_text(text, column=0)) == ["1", "2", "3"]


def test_choosing_a_column_flattens_an_outline():
    result = parse_text("Contracts\tFormation\n\tBreach\n\tDamages\n", column=1)
    assert _texts(result) == ["Formation", "Breach", "Damages"]


def test_api_accepts_the_choice():
    client = TestClient(app)
    upload = client.post(
        "/api/parse/file",
        files={"file": ("list.csv", _table(("1", "2", "3")).encode())},
        data={"column": "2"},
    )
    assert [i["text"] for i in upload.json()["items"]] == ["about it"] * 3
    paste = client.post("/api/parse/text", json={"text": "1\tContract Law\n2\tTort Law", "column": 0})
    assert [i["text"] for i in paste.json()["items"]] == ["1", "2"]


@pytest.mark.parametrize("column", [-1, 9])
def test_api_rejects_a_column_that_does_not_exist(column):
    client = TestClient(app)
    response = client.post(
        "/api/parse/text", json={"text": "1\tContract Law\n2\tTort Law", "column": column}
    )
    assert response.status_code in (400, 422)


def test_numbered_rows_without_a_header_keep_their_first_row():
    result = parse_file(b"1,Contract Law\n2,Tort Law\n3,Property Law\n", "list.csv")
    assert result.headers is None
    assert _texts(result) == LABELS


@pytest.mark.parametrize("header", ["Practice,2023,2024", "Practice,Q1,Q2"])
def test_years_above_figures_stay_column_names(header):
    result = parse_file(f"{header}\nContracts,5,6\nTorts,3,4\nTax,1,2\n".encode(), "list.csv")
    assert result.headers == header.split(",")
    assert _texts(result) == ["Contracts", "Torts", "Tax"]
