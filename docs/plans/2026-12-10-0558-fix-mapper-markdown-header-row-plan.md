---
title: Keep pasted Markdown table headers out of Mapper results
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Keep pasted Markdown table headers out of Mapper results

## Goal Capsule

Users who paste a Markdown table should see only its data terms in Mapper results. The worker owns the parser change, focused verification, and local commits. The orchestrator owns the full repository gates and publication.

## Product Contract

### Problem Frame

`parse_text()` currently discards the Markdown separator and includes the header among the rows it sends to the parsers. Flat parsing can treat the heading as a term when there is one data row. Hierarchy detection and tree construction can also use the heading as data.

### Requirements

- R1. Use the pipe-delimited row immediately above the first Markdown separator as the explicit header. Pass only data rows to flat and hierarchy parsing.
- R2. Treat a leading separator as a headerless table and keep its data rows.
- R3. Preserve escaped pipes and the five-row preview. Show the explicit header once in the preview and retain the current hierarchy expansion for data rows.

## Planning Contract

### Key Technical Decisions

- KTD1. Identify the first separator before splitting rows in `backend/app/services/text_parser.py`. Split the header and data with the existing Markdown cell splitter and use only the data for hierarchy detection and expansion.
- KTD2. Let Markdown opt out of header inference in `backend/app/services/file_parser.py`. This preserves the flat extraction logic and prevents it from guessing a second header or consuming the first data row in a headerless paste.

## Implementation Units

### U1. Parse the explicit Markdown header

- **Goal** Return the pasted table header as metadata and extract only data terms.
- **Requirements** R1–R3.
- **Files** `backend/app/services/text_parser.py`, `backend/app/services/file_parser.py`, and `backend/tests/test_text_parser.py`.
- **Approach** Add or strengthen the regressions through `parse_text()` and run them against the unchanged parser first. Implement KTD1 and KTD2, then attach Markdown header metadata and preview rows to the result.
- **Test scenarios** A flat table with one data row returns only its term and keeps the header in the preview. A table with a real hierarchy header returns exact labels and ancestry from its data rows. A leading separator keeps headerless flat and hierarchical data. Existing escaped-pipe cases keep their parsed cells and previews.
- **Verification** Observe the new regressions fail on the base parser, then run the focused text parser, file parser, and hierarchy tests.

## Verification Contract

From `backend/`, run the main checkout's installed interpreter serially with `PYTHONPATH="$PWD" PYTHONDONTWRITEBYTECODE=1`, using `-m pytest -q -p no:cacheprovider` and the focused test modules. The orchestrator runs the full backend, frontend, lint, typecheck, and browser gates in `README.md`.

## Definition of Done

The focused regressions pass, both parser paths exclude header cells from results, and the plan and verified code are committed by explicit path. The untracked worker report records test counts, commit IDs, and pending host checks.
