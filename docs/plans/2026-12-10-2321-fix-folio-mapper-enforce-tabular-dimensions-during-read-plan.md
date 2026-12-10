---
title: Enforce Tabular Dimensions During Read - Plan
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Enforce Tabular Dimensions During Read - Plan

## Goal Capsule

Reject oversize CSV, TSV, and XLSX uploads promptly and explain which limit the upload exceeded. Implement tests first in the assigned worktree. The orchestrator owns host browser verification and publication.

## Product Contract

### Summary

Apply the existing dimension limits as each tabular row arrives.

### Problem Frame

In `backend/app/services/file_parser.py` at `dc4cdcc3`, both tabular readers collect every row before validating dimensions. XLSX dimension errors currently reach the upload route as `ValueError` independently of corrupt-workbook errors.

### Requirements

- R1. Accept files at the configured row and column limits. Stop consuming rows immediately at the first overflow and return the applicable dimension error.
- R2. Close the XLSX workbook on overflow and preserve corrupt-workbook error handling.
- R3. Preserve CSV and TSV decoding, XLSX active-sheet selection and cell conversion, and the existing parse result shape for valid uploads.

## Planning Contract

- KTD1. Check each yielded row before appending it, and before converting XLSX cell values to strings. A shared check retains the current message formats and uses the first observed overflow count.
- KTD2. Distinguish dimension failures by exception type within the existing XLSX cleanup scope so the upload route can keep handling both as `ValueError`.

## Implementation Units

### U1. Enforce limits in the tabular readers

- **Goal** Reject the first over-limit row in any tabular reader. Covers R1–R3.
- **Files** `backend/app/services/file_parser.py` and `backend/tests/test_file_parser.py`.
- **Execution note** Add the boundary and guarded-iterator cases first and demonstrate that the old readers request another row.
- **Approach** Apply KTD1 and KTD2 inside the readers. Keep the existing context managers and tabular parsing entry point.
- **Test scenarios** Exercise real CSV, TSV and XLSX content at the row and column limits and assert the parse result fields. Use guarded CSV/TSV and worksheet iterators that yield an extra row or a later overwide row and fail if polled again. Assert the dimension message and workbook closure. Retain the malformed-workbook tests.
- **Verification** The focused parser suite passes using the installed backend environment.

## Verification Contract

Run the parser acceptance test and the README's backend pytest, frontend Vitest, lint and typecheck gates before each commit. Compare failures with the starting commit. List Playwright tests in the sandbox and record the full browser command for the host.

## Definition of Done

Valid uploads preserve their result, the first overflow ends iteration, and XLSX cleanup and error handling pass. Commit the plan and implementation by explicit path, remove temporary dependency links, and record verification in the untracked worker report.
