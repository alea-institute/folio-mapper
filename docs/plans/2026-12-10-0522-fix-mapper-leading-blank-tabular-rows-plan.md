---
title: Detect tabular headers after blank opening rows
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Detect tabular headers after blank opening rows

## Goal Capsule

Mapper should recognize the same header and items when a tabular upload starts with empty rows. The worker owns the focused parser change and its offline tests. The orchestrator owns the full repository gates and publication.

## Product Contract

### Summary

Apply the existing header and hierarchy detection rules starting at the first row with a non-whitespace cell.

### Problem Frame

`parse_tabular()` sends the original rows to `detect_headers()`. The heuristic starts at row one, so an empty or whitespace-only opening row can cause the actual header to appear among the items.

### Requirements

- R1. Skip the contiguous blank prefix before header and hierarchy detection. Evaluate the remaining rows with the current heuristics, including any blanks after the first meaningful row.
- R2. Preserve upload row positions in the raw preview for padded inputs and in dimension errors. Preserve the existing parsing and preview behavior for uploads that start with data.
- R3. Exercise in-memory CSV and Excel uploads through `parse_file()`. Assert the header list and the exact ordered item texts.

## Planning Contract

### Key Technical Decisions

- KTD1. **Trim at the detection boundary in `parse_tabular()`.** Both tabular readers validate dimensions before that boundary, and the original rows remain available for the preview. Keep the hierarchy helper's existing preview for ordinary inputs and use the upload rows for a hierarchy with a blank prefix.

## Implementation Units

### U1. Skip the blank prefix during detection

- **Goal** Recognize the expected header and extract only the data items from padded tabular uploads.
- **Requirements** R1, R2, R3.
- **Dependencies** Existing parser and hierarchy detector.
- **Files** `backend/app/services/file_parser.py`, `backend/tests/test_file_parser.py`.
- **Approach** Apply KTD1 at the shared parsing boundary. Use the existing `parse_file()` tests as the pattern for byte inputs and exact outputs.
- **Execution note** Run the new regressions against the base parser before changing production logic.
- **Test scenarios**
  - CSV with an empty row and a whitespace-only row before a two-column header returns the header once, the exact item texts, and the original opening rows in the preview.
  - An in-memory workbook with a blank opening row and the same ordinary header produces the expected header, items, and raw preview.
  - A padded hierarchy preserves indentation and ancestry, excludes the header from items, and previews the original opening rows.
  - A blank-only upload produces no headers or items. A dimension limit still counts blank opening rows.
- **Verification** The header regressions fail against the base parser and the focused parser and hierarchy suites pass after the fix.

## Verification Contract

Run the parser and hierarchy pytest modules serially with the installed backend interpreter pointed at this worktree. The full backend, frontend, lint, typecheck, and browser gates in `README.md` belong to the orchestrator.

## Definition of Done

Confirm the requested behavior through both upload readers, record the test evidence, and commit the plan and verified change by explicit path.
