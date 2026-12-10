---
title: Active Excel chart tab upload error - Plan
type: fix
date: 2026-12-10
product_contract_source: ce-plan-bootstrap
---

# Active Excel chart tab upload error - Plan

## Goal Capsule

Give people uploading an Excel workbook a clear way to recover when the saved active tab is a chart. Use the parser's existing `ValueError` path (KTD1). The worker verifies and commits locally, then the orchestrator owns delivery. Stop if upstream already handles this case.

## Product Contract

### Problem Frame

The Excel parser calls `iter_rows` on the active tab, but an Excel chartsheet has no worksheet rows. Uploads with a saved active chartsheet currently raise an unhandled `AttributeError`.

### Requirements

- R1. When a chartsheet is active, reject the upload with a parse error asking the user to activate a worksheet, save the workbook, and upload it again.
- R2. Read the saved active worksheet, including when it is empty and another worksheet has data.

## Planning Contract

### Key Technical Decisions

- KTD1. Check for openpyxl's `Chartsheet` type inside the existing workbook context manager. Pass a specific `ValueError` subclass through the corrupt-workbook handler using the existing `_DimensionError` pattern. The upload route already returns HTTP 400 with the exception text. Covers R1 and R2.

## Implementation Units

### U1. Handle the active Excel tab

- **Goal** Cover R1 and R2 through `parse_file`.
- **Files** `backend/app/services/file_parser.py` and `backend/tests/test_file_parser.py`.
- **Approach** Apply KTD1 at the active-tab selection before row iteration.
- **Execution note** Write the in-memory workbook regression tests first and confirm the chartsheet case fails on the current parser.
- **Test scenarios** Save a workbook with a populated worksheet and a chartsheet containing a chart based on that worksheet. Assert the actionable `ValueError` with the chart active. Activate the populated worksheet in the same workbook, save, and assert the parsed rows. In a workbook with data on the first tab, activate a second, empty worksheet and assert an empty parse result.
- **Verification** Run `python -m pytest tests/test_file_parser.py` from `backend` with the installed backend interpreter.

## Verification Contract

Run `python -m pytest tests/ -v -ra` from `backend` and `pnpm lint`, `pnpm typecheck`, and `pnpm test` from the root using the installed environments read-only. Leave the browser run for the host using `PLAYWRIGHT_HTML_OPEN=never pnpm test:browser --reporter=list,html`. Compare any local failures against the starting revision.

## Definition of Done

All scenarios have evidence, available checks have been run before committing, and the worker report records the commits and remaining host checks. Remove temporary dependency links and keep generated files out of the commits.
