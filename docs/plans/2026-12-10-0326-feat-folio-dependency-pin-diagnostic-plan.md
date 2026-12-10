---
title: FOLIO Dependency Pin Diagnostic - Plan
type: feat
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# FOLIO Dependency Pin Diagnostic - Plan

## Goal Capsule

Give backend developers a quick way to verify that the active Python environment uses the FOLIO releases pinned by this checkout. The `fm-3` mandate governs the behavior. The worker verifies and commits locally, then hands the branch to the orchestrator for delivery.

## Product Contract

### Summary

Add a backend setup command that compares the declared, locked, and installed versions of `folio-python` and `folio-resolve`.

### Problem Frame

An editable install tracked a sibling checkout even when its version appeared to satisfy the project requirement. The [August 6 transition handoff](../handoffs/2026-08-06-codex-transition.md#the-real-gotcha-editable-installs-hide-version-drift) records the drift that led to commit `53a6120e`.

### Requirements

- R1. Print the declared requirement, including extras, the locked version, and the installed distribution version for each target package.
- R2. Flag version disagreements, editable installs, and missing metadata. Return a nonzero status if either package has drift.
- R3. Read local TOML and distribution metadata using the standard library. Keep application imports, checkout paths, and package source URLs out of the diagnostic.
- R4. Document the invocation beside backend setup in `README.md`.

## Planning Contract

- KTD1. Put the command in `backend/scripts/` and resolve both TOML inputs relative to the script so the active shell directory does not affect the result (R1, R3).
- KTD2. Compare the exact pin with the lock's package version and the active interpreter's distribution version. Treat missing or ambiguous values and declarations without an exact pin as drift. Report unusable declarations without reproducing source references (R1, R2, R3).
- KTD3. Read the editable flag from `direct_url.json`. Use synthetic distribution metadata to cover editable installs at the expected version (R2, R3).

## Implementation Units

### U1. Report dependency drift from the backend interpreter

- **Requirements** R1–R4
- **Files** `backend/scripts/check_dependency_pins.py`, `backend/tests/test_dependency_diagnostics.py`, and `README.md`
- **Approach** Add CLI tests first. Then implement KTD1–KTD3 and put the command beside `uv sync` in the setup instructions.
- **Test scenarios** Verify matching pins, same-version editable installs, installed or locked version mismatch, and missing installed metadata. Check that both package rows print and that source URLs and checkout paths stay out of the output.
- **Verification** Run the diagnostic tests beside `backend/tests/test_folio_resolve_pin.py`, which covers library delegation and golden scoring.

## Verification Contract

Run the adjacent backend tests with the supplied environment. Run the README's pytest and Vitest suites plus lint, typecheck, and browser discovery before committing. Leave browser execution for a host that supports Chromium and record the required command in the worker report.

## Definition of Done

The documented command verifies a matching environment and returns a failure status with an actionable reason for drift. The diff contains the plan, diagnostic, tests, and setup instructions. Record the local commit and gate results in `WORKER-REPORT.md`.
