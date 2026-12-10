---
title: Clear Errors for Corrupt Excel Uploads - Plan
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Clear Errors for Corrupt Excel Uploads - Plan

## Goal Capsule

Return an actionable HTTP 400 for uploads that the XLSX decoder cannot read.
Implement and verify locally on the assigned branch. The orchestrator owns
publication and the host browser gate.

## Product Contract

### Requirements

- R1. Return a clear invalid-XLSX message through the existing HTTP 400 path
  for expected archive, workbook-part, and worksheet decode failures.
- R2. Close the open read-only workbook on every exit after loading it.
- R3. Preserve active-sheet selection, file and dimension limits, and
  successful CSV and XLSX response bodies.

## Planning Contract

Base commit `5cdf7ab4` calls `load_workbook` directly and closes the workbook
only after successful sheet iteration. The existing route handles
`ValueError` and exposes its message as the HTTP 400 detail.
See [file_parser.py](../../backend/app/services/file_parser.py) and
[parse.py](../../backend/app/routers/parse.py).

Translate expected ZIP and openpyxl decode exceptions at the XLSX read
boundary. Use a single message that identifies the file type and suggests a
fresh XLSX export. Use finally-based cleanup after loading. Keep dimension
validation outside that error boundary so existing limit messages reach users.

## Implementation Units

### U1. Exercise the upload contract before changing the parser

**Covers** R1–R3. Extend `backend/tests/test_file_parser.py` and
`backend/tests/test_api.py`. Use in-memory data for a corrupt ZIP, invalid
workbook part, and late worksheet failure. Check that the workbook closes
after the late failure. Upload a generated XLSX with a different active sheet
from its first sheet and check the returned items. Keep the existing CSV checks.

### U2. Normalize decoder failures and close the workbook

**Depends on** U1. **Covers** R1–R3. Update
`backend/app/services/file_parser.py` to catch expected decoder exceptions
from loading and iterating, preserve the original cause, and reliably close
the workbook. Keep the route and parsing limits as they are.

## Verification Contract

Run the focused parser and API tests before and after the fix. Before each
commit, run the documented backend, frontend, lint, and typecheck gates with
the installed environment. Check each failure against the base and record
counts and exit codes. List the browser suite without launching Chromium in
the sandbox and record the host command in the worker report.

## Definition of Done

The bad uploads return actionable HTTP 400 responses, the workbook closes
after failed iteration, and the generated upload returns the active sheet.
The plan and fix are committed, and the untracked worker report records test
evidence and the remaining host gate.
