#!/usr/bin/env python3
"""Check the backend's FOLIO pins against the active Python environment."""

import json
import re
import tomllib
from importlib import metadata
from pathlib import Path


BACKEND = Path(__file__).resolve().parents[1]
PACKAGES = ("folio-python", "folio-resolve")
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
VERSION = re.compile(r"[0-9][A-Za-z0-9.!+_-]*")
EXACT_PIN = re.compile(
    r"[A-Za-z0-9._-]+[ \t]*(?:\[[A-Za-z0-9._, \t-]+\][ \t]*)?"
    rf"==[ \t]*(?P<version>{VERSION.pattern})"
)
SAFE_REQUIREMENT = re.compile(r"[-A-Za-z0-9._!,<=>~+*\[\] \t]+")


def canonical_name(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def declared_pin(requirements: list[str], name: str) -> tuple[str, str | None, str | None]:
    declarations = []
    for requirement in requirements:
        requirement = requirement.strip()
        match = NAME.match(requirement)
        if match and canonical_name(match[0]) == name:
            declarations.append(requirement)

    if not declarations:
        return "missing", None, "missing declared requirement"
    if len(declarations) > 1:
        return "ambiguous", None, "multiple declared requirements"
    declaration = declarations[0]
    if match := EXACT_PIN.fullmatch(declaration):
        return declaration, match["version"], None
    displayed = declaration if SAFE_REQUIREMENT.fullmatch(declaration) else "unusable"
    return displayed, None, "expected an exact declared pin"


def locked_version(packages: list[dict[str, object]], name: str) -> tuple[str, str | None]:
    entries = [package for package in packages if package.get("name") == name]
    if len(entries) > 1:
        return "ambiguous", "multiple lock entries"
    if entries:
        version = entries[0].get("version")
        if isinstance(version, str) and VERSION.fullmatch(version):
            return version, None
    return "missing", "missing locked version"


def installed_version(name: str) -> tuple[str, list[str]]:
    try:
        dist = metadata.distribution(name)
    except metadata.PackageNotFoundError:
        return "missing", ["missing installed metadata"]

    issues = []
    try:
        version = dist.version
    except (KeyError, OSError, TypeError, ValueError):
        version = None
    if not version or not VERSION.fullmatch(version):
        version = "missing"
        issues.append("missing installed metadata")

    try:
        direct_url = dist.read_text("direct_url.json")
        if direct_url is not None:
            record = json.loads(direct_url)
            if not isinstance(record, dict) or not isinstance(record.get("dir_info", {}), dict):
                raise ValueError
            editable = record.get("dir_info", {}).get("editable", False)
            if not isinstance(editable, bool):
                raise ValueError
            if editable:
                issues.append("editable install")
    except (OSError, ValueError):
        issues.append("unusable direct URL metadata")

    return version, issues


def read_config(filename: str) -> dict:
    try:
        with (BACKEND / filename).open("rb") as source:
            return tomllib.load(source)
    except (OSError, ValueError):
        print(f"Could not read {filename}")
        return {}


def main() -> int:
    requirements = read_config("pyproject.toml").get("project", {}).get("dependencies", [])
    packages = read_config("uv.lock").get("package", [])
    has_drift = False
    for name in PACKAGES:
        declared, pin, declaration_issue = declared_pin(requirements, name)
        locked, lock_issue = locked_version(packages, name)
        installed, install_issues = installed_version(name)
        issues = [issue for issue in (declaration_issue, lock_issue) if issue]
        issues.extend(install_issues)
        if pin and lock_issue is None and locked != pin:
            issues.append("locked version differs from the pin")
        if pin and installed != "missing" and installed != pin:
            issues.append("installed version differs from the pin")
        status = ", ".join(issues) or "ok"
        print(f"{name}: declared={declared} locked={locked} installed={installed} [{status}]")
        has_drift |= bool(issues)
    return int(has_drift)


if __name__ == "__main__":
    raise SystemExit(main())
