"""An import that holds no items is refused, and the message says why."""

import io

import openpyxl
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.rate_limit import limiter


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(limiter, "enabled", False)
    return TestClient(app)


def _workbook_open_on_an_empty_sheet() -> bytes:
    workbook = openpyxl.Workbook()
    workbook.active.append(["Contract Law"])
    workbook.active = workbook.create_sheet("Notes")
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


@pytest.mark.parametrize("name", ["list.csv", "list.txt", "list.tsv"])
@pytest.mark.parametrize("content", [b"", b"\n  \n\t\n"], ids=["empty", "blank"])
def test_file_without_items_is_refused(client, name, content):
    response = client.post("/api/parse/file", files={"file": (name, content)})
    assert response.status_code == 400
    assert response.json()["detail"] == "This file has no items."


def test_workbook_open_on_an_empty_sheet_says_which_sheet_counts(client):
    response = client.post(
        "/api/parse/file", files={"file": ("list.xlsx", _workbook_open_on_an_empty_sheet())}
    )
    assert response.status_code == 400
    assert response.json()["detail"] == (
        "The open sheet of this workbook has no items. "
        "Open the sheet with your list, save the workbook, and upload it again."
    )


def test_file_with_one_item_is_read(client):
    response = client.post("/api/parse/file", files={"file": ("list.csv", b"\nContract Law\n")})
    assert response.status_code == 200
    assert response.json()["total_items"] == 1
