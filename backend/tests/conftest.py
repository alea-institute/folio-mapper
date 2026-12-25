import os
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import pytest
from openpyxl import Workbook

FIXTURES_DIR = Path(__file__).parent / "fixtures"

# Disable local auth for tests (all tests run without X-Local-Token header)
os.environ["FOLIO_MAPPER_NO_AUTH"] = "true"
# Disable rate limiting for tests
os.environ["FOLIO_MAPPER_NO_RATE_LIMIT"] = "true"


@pytest.fixture(autouse=True)
def no_ontology_download(monkeypatch):
    """Fail a test that would load the real ontology, which needs the network."""

    def refuse(*_args, **_kwargs):
        raise RuntimeError("This test loads the real ontology. Patch get_folio instead.")

    monkeypatch.setattr("folio.FOLIO.__init__", refuse)


@pytest.fixture
def fixtures_dir() -> Path:
    return FIXTURES_DIR


@pytest.fixture(params=["corrupt-zip", "missing-workbook-part", "malformed-workbook-part"])
def invalid_xlsx(request) -> bytes:
    if request.param == "corrupt-zip":
        return b"PK\x03\x04truncated archive"

    content = BytesIO()
    with ZipFile(content, "w") as archive:
        parts = ""
        if request.param == "malformed-workbook-part":
            parts = (
                '<Override PartName="/xl/workbook.xml" ContentType='
                '"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            )
            archive.writestr("xl/workbook.xml", b"<workbook>")
        archive.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            f"{parts}</Types>",
        )
    return content.getvalue()


@pytest.fixture
def valid_xlsx() -> bytes:
    workbook = Workbook()
    workbook.active.append(["First sheet"])
    active = workbook.create_sheet("Active")
    active.append(["Contract Law"])
    active.append(["Tort Law"])
    workbook.active = active

    with BytesIO() as content:
        workbook.save(content)
        return content.getvalue()
