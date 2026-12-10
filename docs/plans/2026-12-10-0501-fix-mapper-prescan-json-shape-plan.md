---
title: Stage 0 prescan JSON fallback - Plan
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Stage 0 prescan JSON fallback - Plan

## Goal Capsule

**Objective.** Mapping continues when the LLM returns a malformed prescan response and makes use of any usable segments it returned.

**Means.** Validate decoded JSON at the Stage 0 parser boundary (KTD1). The task and repository instructions govern one local change set. An upstream fix ends the work. The orchestrator owns publication.

## Product Contract

### Summary

Keep Stage 0's usable segments and fall back to a single, full-input segment when the response yields none.

### Problem Frame

At `390cba8b`, Stage 0 calls `.get()` on any decoded value, strips segment text before checking its type, and tests branch membership before filtering out non-string entries. These operations can raise after a successful LLM completion and prevent mapping from continuing.

### Requirements

- R1. Use the existing full-input fallback when the decoded root or `segments` has the wrong shape, or when all rows lack usable text. Preserve the original input, empty branch and synonym lists, and `fallback` reasoning.
- R2. Keep object rows with nonblank string text in response order. Keep valid branch names, nonblank trimmed string synonyms, and string reasoning. Apply the existing empty defaults to unusable optional fields.
- R3. Cover top-level arrays and mixed valid and malformed rows through both direct parsing and a fake Stage 0 completion.

## Planning Contract

### Key Technical Decisions

- KTD1. Check JSON types before accessing fields, trimming text, or checking branch membership. Follow the explicit type checks in `backend/app/services/pipeline/stage2_rank.py` and reuse `_fallback_result` and the existing branch allowlist in Stage 0.

## Implementation Units

### U1. Add parser and completion regression cases

- **Goal** Pin down recovery and partial preservation (R1–R3).
- **Files** `backend/tests/test_pipeline.py`.
- **Approach** Use synthetic JSON and the existing mocked-provider test pattern. Assert all fields of the resulting `PreScanResult`.
- **Execution note** Run the new cases against the current parser before implementing the fix.
- **Test scenarios** Cover a top-level list, a non-list `segments` value, all unusable rows, and mixed rows with valid text alongside malformed fields and peers.
- **Verification** Capture the failure from the focused pytest selection before editing the parser.

### U2. Validate decoded shapes and fields

- **Goal** Route malformed data through normal Stage 0 recovery (R1–R3).
- **Files** `backend/app/services/pipeline/stage0_prescan.py`.
- **Approach** Apply KTD1 inside `_parse_prescan_json` after fence removal and JSON decoding.
- **Verification** Run the U1 cases and existing Stage 0 tests together.

## Verification Contract

Run `pytest --noconftest -o asyncio_mode=auto tests/test_pipeline.py -k 'prescan or stage0'` serially from `backend` using the installed backend interpreter and this worktree on `PYTHONPATH`. Record any failures against the base. The orchestrator owns the full README checks and browser run.

## Definition of Done

The focused suite passes, the plan and implementation are committed locally, and the worker report records test results and the commands to run on the host.
