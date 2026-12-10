---
title: Report unreadable CSV and TSV rows
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Report unreadable CSV and TSV rows

## Goal Capsule

Users get an HTTP 400 upload error that identifies where the reader detected a malformed CSV or TSV record. The worker verifies the change locally and hands the commits to the orchestrator.

## Product Contract

### Summary

Use strict parsing for both delimited upload formats and report reader failures through the existing upload error contract.

### Problem Frame

At base commit `fed7c715`, the permissive reader accepts an unterminated quoted record and can absorb later lines into it. An oversized field raises `csv.Error`, which escapes the upload route's `ValueError` handler.

### Requirements

- R1. Return a readable error with the physical source line when the parser can provide it. File uploads use HTTP 400 and the existing JSON detail field.
- R2. Accept valid quoted multiline fields in both CSV and TSV.
- R3. Preserve upload size limits and per-record row and column limits.

## Planning Contract

### Key Technical Decisions

- KTD1. Configure the shared reader for strict parsing and let it handle input line endings. Translate `csv.Error` to `ValueError` with the reader's reason and its physical line when available. `backend/app/routers/parse.py` already maps that exception to HTTP 400.
- KTD2. Keep dimension checks keyed to the logical record number. A reader error uses the physical line reached, which may be later than the start of its record.

## Implementation Units

### U1. Cover reader errors and multiline uploads

In `backend/tests/test_file_parser.py`, parameterize an unterminated quote, a field over the reader's limit, and a valid quoted multiline record for both formats. Verify line numbers after prior multiline data and confirm that valid data survives. In `backend/tests/test_api.py`, exercise the multipart endpoint and assert HTTP 400 with a diagnostic. Run these tests before editing the parser. Covers R1 and R2.

### U2. Enforce strict reading and translate failures

Apply KTD1 and KTD2 in `backend/app/services/file_parser.py`. Keep per-record dimension validation during iteration. Re-run the new cases and existing size and dimension coverage. Depends on U1 and covers R1–R3.

## Verification Contract

Use the existing offline dependencies for targeted parser and upload tests and the README's API, frontend, lint, and typecheck gates before commits. Compare failures with the base. Record the host command for pending browser verification.

## Definition of Done

The new failure cases reproduce on the base and pass with the fix. Existing valid uploads and limit tests pass. The worker report identifies the commits, exact verification results, and pending host checks.
