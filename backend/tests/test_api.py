from codecs import BOM_UTF16_LE
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app

FIXTURES_DIR = Path(__file__).parent / "fixtures"
XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.mark.anyio
async def test_health(client: AsyncClient):
    resp = await client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


@pytest.mark.anyio
async def test_parse_text(client: AsyncClient):
    resp = await client.post(
        "/api/parse/text",
        json={"text": "Contract Law\nTort Law\nProperty Law"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["format"] == "text_multi"
    assert data["total_items"] == 3


@pytest.mark.anyio
async def test_parse_text_empty(client: AsyncClient):
    resp = await client.post("/api/parse/text", json={"text": "   "})
    assert resp.status_code == 400


@pytest.mark.anyio
async def test_upload_flat_csv(client: AsyncClient):
    content = (FIXTURES_DIR / "flat.csv").read_bytes()
    resp = await client.post(
        "/api/parse/file",
        files={"file": ("flat.csv", content, "text/csv")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["format"] == "flat"
    assert data["total_items"] == 6


@pytest.mark.anyio
async def test_upload_hierarchical_csv(client: AsyncClient):
    content = (FIXTURES_DIR / "hierarchical.csv").read_bytes()
    resp = await client.post(
        "/api/parse/file",
        files={"file": ("hierarchical.csv", content, "text/csv")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["format"] == "hierarchical"
    assert data["hierarchy"] is not None
    assert len(data["hierarchy"]) == 2


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("extension", "delimiter", "media_type"),
    [("csv", ",", "text/csv"), ("tsv", "\t", "text/tab-separated-values")],
)
async def test_upload_unterminated_quoted_record(client, extension, delimiter, media_type):
    content = f'Topic{delimiter}Code\n"Contract Law\nTort Law{delimiter}2\n'

    resp = await client.post(
        "/api/parse/file",
        files={"file": (f"bad.{extension}", content.encode(), media_type)},
    )

    assert resp.status_code == 400
    assert resp.json() == {
        "detail": f"Invalid {extension.upper()} at line 3: unexpected end of data."
    }


@pytest.mark.anyio
async def test_upload_invalid_utf16(client: AsyncClient):
    resp = await client.post(
        "/api/parse/file",
        files={"file": ("bad.csv", BOM_UTF16_LE + b"A", "text/csv")},
    )
    assert resp.status_code == 400
    assert resp.json() == {"detail": "Unable to decode file with supported encodings"}


@pytest.mark.anyio
async def test_upload_invalid_xlsx(client: AsyncClient, invalid_xlsx: bytes):
    resp = await client.post(
        "/api/parse/file",
        files={"file": ("bad.xlsx", invalid_xlsx, XLSX_CONTENT_TYPE)},
    )
    assert resp.status_code == 400
    assert resp.json() == {
        "detail": "Invalid Excel workbook. Save a new .xlsx copy and try again."
    }


@pytest.mark.anyio
async def test_upload_xlsx_uses_active_sheet(client: AsyncClient, valid_xlsx: bytes):
    resp = await client.post(
        "/api/parse/file",
        files={"file": ("topics.xlsx", valid_xlsx, XLSX_CONTENT_TYPE)},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["format"] == "flat"
    assert data["source_filename"] == "topics.xlsx"
    assert data["total_items"] == 2
    assert [item["text"] for item in data["items"]] == ["Contract Law", "Tort Law"]


@pytest.mark.anyio
async def test_upload_unsupported_type(client: AsyncClient):
    resp = await client.post(
        "/api/parse/file",
        files={"file": ("file.pdf", b"data", "application/pdf")},
    )
    assert resp.status_code == 400
