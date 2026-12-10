---
title: BOM-aware text imports - Plan
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# BOM-aware text imports - Plan

## Goal Capsule

**Objective.** Users can upload UTF-16 text exports and see their original labels in FOLIO Mapper.

**Means.** Share BOM-aware decoding across text upload formats (KTD1). The task requirements and repository rules govern implementation. An upstream fix ends the work. The worker delivers one local change set and the orchestrator owns publication.

## Product Contract

### Summary

Accept UTF-16 CSV, TSV, TXT, and Markdown uploads when they declare their byte order with a BOM.

### Problem Frame

The CSV and text readers at `b3fe4b2e` fall back to Latin-1 for UTF-16 uploads. This turns labels into garbled text and leaves embedded NUL characters.

### Requirements

**Decoding**

- R1. Read BOM-marked UTF-16 in both byte orders and consume the BOM.
- R2. Keep the existing UTF-8 BOM and Latin-1 decoding behavior.

**Validation**

- R3. Invalid UTF-16 uploads return the existing HTTP 400 input error.
- R4. Enforce the existing tabular dimension limits on decoded fields and rows.

## Planning Contract

### Key Technical Decisions

- KTD1. **Decode before parsing.** One private helper in `backend/app/services/file_parser.py` gives a UTF-16 BOM priority and treats a strict decoding failure as an input error. Other bytes follow the existing UTF-8-sig and Latin-1 path. The CSV reader retains its dimension checks and the upload router retains its `ValueError` handling.

## Implementation Units

### U1. Cover encoding and upload behavior

- **Requirements** R1–R4.
- **Files** `backend/tests/test_file_parser.py` and `backend/tests/test_api.py`.
- **Approach** Exercise `parse_file` and the existing in-process multipart upload harness.
- **Execution note** Run the new cases against the current parser first to confirm the regression.
- **Test scenarios** An Excel-style UTF-16 LE TSV preserves columns and non-ASCII labels. A UTF-16 BE CSV preserves non-ASCII names. Text uploads cover both byte orders, with UTF-8 BOM and Latin-1 compatibility across the readers. Malformed UTF-16 triggers an input error in both readers and HTTP 400 on upload. A decoded TSV with too many columns reports the existing limit.

### U2. Apply the shared decoding policy

- **Requirements** R1–R4.
- **Files** `backend/app/services/file_parser.py`.
- **Approach** Apply KTD1 in both readers once the U1 regression cases are in place.
- **Verification** The U1 cases pass through the existing parser and router entry points.

## Verification Contract

Use the focused parser and upload pytest selection, then the README's full pytest, Vitest, ESLint, and TypeScript checks with the installed environments. Record base comparisons for any failures and leave the Playwright command for a browser-capable host.

## Definition of Done

The focused cases pass, available documented gates have recorded results, and the local commits and remaining host checks are listed in the worker report. Remove temporary test setup from the worktree.
