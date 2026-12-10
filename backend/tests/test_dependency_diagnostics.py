import json
import subprocess
import sys
from pathlib import Path

import pytest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_dependency_pins.py"


@pytest.fixture
def checkout(tmp_path):
    backend = tmp_path / "backend"
    scripts = backend / "scripts"
    scripts.mkdir(parents=True)
    (backend / "pyproject.toml").write_text(
        '[project]\ndependencies = ["folio-python[search]==1.2.3", "folio-resolve==4.5.6"]\n',
        encoding="utf-8",
    )
    (backend / "uv.lock").write_text(
        '[[package]]\nname = "folio-python"\nversion = "1.2.3"\n'
        'source = { registry = "https://example.invalid/registry" }\n'
        '[[package]]\nname = "folio-resolve"\nversion = "4.5.6"\n',
        encoding="utf-8",
    )
    return backend


def install_metadata(site_packages, name, version, *, direct_url=None):
    dist = site_packages / f"{name.replace('-', '_')}-{version}.dist-info"
    dist.mkdir(parents=True)
    (dist / "METADATA").write_text(
        f"Metadata-Version: 2.1\nName: {name}\nVersion: {version}\n",
        encoding="utf-8",
    )
    if direct_url is not None:
        (dist / "direct_url.json").write_text(json.dumps(direct_url), encoding="utf-8")
    return dist


def run_diagnostic(checkout, site_packages):
    script = checkout / "scripts" / SCRIPT.name
    script.write_bytes(SCRIPT.read_bytes())
    return subprocess.run(
        [sys.executable, "-S", str(script)],
        cwd=checkout.parent,
        env={"PYTHONPATH": str(site_packages)},
        capture_output=True,
        text=True,
        check=False,
    )


def test_matching_pins(checkout, tmp_path):
    install_metadata(tmp_path, "folio-python", "1.2.3")
    install_metadata(
        tmp_path,
        "folio-resolve",
        "4.5.6",
        direct_url={"url": "https://example.invalid/package.whl", "archive_info": {}},
    )
    (tmp_path / "app.py").write_text("raise AssertionError('application imported')\n")

    result = run_diagnostic(checkout, tmp_path)

    assert result.returncode == 0, result.stderr
    assert result.stdout.splitlines() == [
        "folio-python: declared=folio-python[search]==1.2.3 locked=1.2.3 installed=1.2.3 [ok]",
        "folio-resolve: declared=folio-resolve==4.5.6 locked=4.5.6 installed=4.5.6 [ok]",
    ]


def test_same_version_editable_install_is_drift(checkout, tmp_path):
    install_metadata(
        tmp_path,
        "folio-python",
        "1.2.3",
        direct_url={
            "url": "file:///private/sibling-checkout/folio-python",
            "dir_info": {"editable": True},
        },
    )
    install_metadata(tmp_path, "folio-resolve", "4.5.6")

    result = run_diagnostic(checkout, tmp_path)

    assert result.returncode == 1
    assert "locked=1.2.3 installed=1.2.3 [editable install]" in result.stdout
    assert "folio-resolve:" in result.stdout
    assert "sibling-checkout" not in result.stdout + result.stderr


@pytest.mark.parametrize("changed_version", ["installed", "locked"])
def test_version_mismatch_is_drift(checkout, tmp_path, changed_version):
    install_metadata(tmp_path, "folio-python", "1.2.3")
    if changed_version == "locked":
        lock = checkout / "uv.lock"
        lock.write_text(lock.read_text(encoding="utf-8").replace("4.5.6", "4.5.7"), encoding="utf-8")
    install_metadata(tmp_path, "folio-resolve", "4.5.7" if changed_version == "installed" else "4.5.6")

    result = run_diagnostic(checkout, tmp_path)

    assert result.returncode == 1
    assert f"{changed_version} version differs from the pin" in result.stdout
    assert "4.5.7" in result.stdout


@pytest.mark.parametrize("distribution_exists", [False, True])
def test_missing_distribution_metadata_is_drift(checkout, tmp_path, distribution_exists):
    install_metadata(tmp_path, "folio-python", "1.2.3")
    if distribution_exists:
        dist = install_metadata(tmp_path, "folio-resolve", "4.5.6")
        (dist / "METADATA").unlink()

    result = run_diagnostic(checkout, tmp_path)

    assert result.returncode == 1
    assert "folio-python:" in result.stdout
    assert "folio-resolve: declared=folio-resolve==4.5.6 locked=4.5.6 installed=missing" in result.stdout
    assert "missing installed metadata" in result.stdout


def test_direct_requirement_source_is_not_printed(checkout, tmp_path):
    project = checkout / "pyproject.toml"
    project.write_text(
        '[project]\ndependencies = ['
        '"folio-python[search] @ https://example.invalid/package.whl", "folio-resolve==4.5.6"]\n',
        encoding="utf-8",
    )
    install_metadata(tmp_path, "folio-python", "1.2.3")
    install_metadata(tmp_path, "folio-resolve", "4.5.6")

    result = run_diagnostic(checkout, tmp_path)

    assert result.returncode == 1
    assert "expected an exact declared pin" in result.stdout
    assert "example.invalid" not in result.stdout + result.stderr


def test_unpinned_version_range_is_reported(checkout, tmp_path):
    project = checkout / "pyproject.toml"
    project.write_text(
        project.read_text(encoding="utf-8").replace("==1.2.3", ">=1.2.3,<2"),
        encoding="utf-8",
    )
    install_metadata(tmp_path, "folio-python", "1.2.3")
    install_metadata(tmp_path, "folio-resolve", "4.5.6")

    result = run_diagnostic(checkout, tmp_path)

    assert result.returncode == 1
    assert "declared=folio-python[search]>=1.2.3,<2" in result.stdout
    assert "expected an exact declared pin" in result.stdout
