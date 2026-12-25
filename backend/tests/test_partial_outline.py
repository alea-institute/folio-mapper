"""Outlines whose rows hold a parent and a child, or that have few indented rows."""

import io

import pytest
from openpyxl import Workbook

from app.services.file_parser import parse_file
from app.services.text_parser import parse_text

CONTRACTS = [
    ("Contracts", []),
    ("Formation", ["Contracts"]),
    ("Breach", ["Contracts"]),
    ("Damages", ["Contracts"]),
]


def _csv(text: str):
    return parse_file(text.encode(), "outline.csv")


def _labels(result):
    return [(item.text, item.ancestry) for item in result.items]


def test_parent_on_its_first_childs_row_keeps_every_label():
    result = _csv("Contracts,Formation\n,Breach\n,Damages\n")
    assert result.format == "hierarchical"
    assert result.headers is None
    assert _labels(result) == CONTRACTS


def test_header_above_a_partial_outline_stays_a_header():
    result = _csv("Area,Topic\nContracts,Formation\n,Breach\nTorts,Negligence\n,Defamation\n")
    assert result.headers == ["Area", "Topic"]
    assert _labels(result) == [
        ("Contracts", []),
        ("Formation", ["Contracts"]),
        ("Breach", ["Contracts"]),
        ("Torts", []),
        ("Negligence", ["Torts"]),
        ("Defamation", ["Torts"]),
    ]


def test_fewer_than_three_indented_rows_keep_their_parent():
    result = _csv("Contracts\n,Formation\n,Breach\n")
    assert _labels(result) == CONTRACTS[:3]


def test_long_outline_with_a_parent_on_each_childs_row_is_read_in_full():
    rows = [f"Area {n},Topic {n}a\n,Topic {n}b\n" for n in range(40)]
    result = _csv("".join(rows))
    assert result.total_items == 120


def test_outline_after_twenty_top_level_rows_is_found():
    rows = [f"Area {n}\n" for n in range(20)] + ["Contracts\n"] + [f",Topic {n}\n" for n in range(20)]
    result = _csv("".join(rows))
    assert result.items[-1].ancestry == ["Contracts"]


def test_merged_parent_cells_keep_every_label():
    workbook = Workbook()
    sheet = workbook.active
    for row in (["Contracts", "Formation"], [None, "Breach"], [None, "Damages"]):
        sheet.append(row)
    sheet.merge_cells("A1:A3")
    content = io.BytesIO()
    workbook.save(content)
    assert _labels(parse_file(content.getvalue(), "merged.xlsx")) == CONTRACTS


@pytest.mark.parametrize("header", ["", "Level 1,Level 2,Level 3\n"])
def test_repeated_parents_become_one_parent(header):
    result = _csv(
        header + "Law,Contracts,Formation\nLaw,Contracts,Breach\nLaw,Torts,Negligence\n"
    )
    assert (result.headers is None) == (header == "")
    assert _labels(result) == [
        ("Law", []),
        ("Contracts", ["Law"]),
        ("Formation", ["Law", "Contracts"]),
        ("Breach", ["Law", "Contracts"]),
        ("Torts", ["Law"]),
        ("Negligence", ["Law", "Torts"]),
    ]


def test_short_labels_in_other_scripts_count_as_parents():
    assert _labels(_csv("合同,成立\n,违约\n")) == [("合同", []), ("成立", ["合同"]), ("违约", ["合同"])]


def test_same_child_under_another_parent_is_kept():
    result = _csv("Law,Contracts,Appeals\nLaw,Torts,Appeals\nTax,Torts,Appeals\n")
    assert _labels(result)[-3:] == [
        ("Tax", []),
        ("Torts", ["Tax"]),
        ("Appeals", ["Tax", "Torts"]),
    ]


def test_pasted_partial_outline_matches_the_uploaded_one():
    result = parse_text("Contracts\tFormation\n\tBreach\n\tDamages\n")
    assert _labels(result) == CONTRACTS


def test_markdown_partial_outline_keeps_every_label():
    result = parse_text(
        "| Area | Topic |\n| --- | --- |\n| Contracts | Formation |\n| | Breach |\n| | Damages |\n"
    )
    assert result.headers == ["Area", "Topic"]
    assert _labels(result) == CONTRACTS


# Tables that must stay flat.


def test_description_column_does_not_become_items():
    result = _csv(
        "Name,Description\nContract Law,About agreements\nTort Law,About wrongs\nTax Law,About tax\n"
    )
    assert result.format == "flat"
    assert [i.text for i in result.items] == ["Contract Law", "Tort Law", "Tax Law"]


def test_a_few_missing_names_do_not_make_an_outline():
    rows = [f"Topic {n},Note {n}\n" if n % 5 else f",Note {n}\n" for n in range(1, 21)]
    assert _csv("Name,Note\n" + "".join(rows)).format == "flat"


def test_missing_identifiers_do_not_make_an_outline():
    result = _csv("ID,Name\n1,Contract Law\n,Tort Law\n3,Property Law\n,Tax Law\n")
    assert result.format == "flat"


def test_a_blank_first_column_does_not_make_an_outline():
    result = _csv(",Contract Law,a\n,Tort Law,b\n,Property Law,c\n")
    assert result.format == "flat"


@pytest.mark.parametrize(
    "header", ["FOLIO ID,Name", "Notes,Practice Area", "Selected,Topic", "ID,Label"]
)
def test_a_header_above_an_unfilled_column_is_not_a_parent(header):
    result = _csv(f"{header}\n,Contract Law\n,Tort Law\n,Property Law\n")
    assert result.format == "flat"
    assert result.headers == header.split(",")
    assert [i.text for i in result.items] == ["Contract Law", "Tort Law", "Property Law"]
