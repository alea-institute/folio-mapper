---
title: Keep Markdown Table Preamble Out of Mapper Results - Plan
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Keep Markdown Table Preamble Out of Mapper Results - Plan

## Goal Capsule

Mapper should show the table's items and preview when a pasted Markdown table follows prose. This is one local parser change with a regression test. The orchestrator owns publication and the remaining repository gates.

## Product Contract

### Summary

Use the Markdown separator to identify where table data begins.

### Problem Frame

On `origin/main` at `aeb90d2f`, `_parse_markdown_table` scans the entire paste. A preamble such as `Code | meaning appears below.` can appear as a mapped item and preview row.

### Requirements

- R1. Only rows after the first Markdown table separator can become table data.
- R2. The adjacent header immediately above the separator still appears as the header in the preview.
- R3. A paste beginning with the separator still yields a headerless table.

## Planning Contract

### Key Technical Decisions

- KTD1. Keep first-separator detection and check the immediately preceding line for a header. Begin the existing row filtering and cell splitting after the separator so earlier prose stays out of both flat and hierarchical results. Covers R1–R3.

## Implementation Units

### U1. Limit Markdown data rows to the lines after the separator

**Goal** Fix the mapped items and preview with the same parser boundary.

**Requirements** R1–R3. Follow KTD1.

**Dependencies** The existing backend virtual environment in the main checkout, used read-only.

**Files**

- `backend/tests/test_text_parser.py`
- `backend/app/services/text_parser.py`

**Execution note** Add the regression through `parse_text` and observe the extra item before editing the parser.

**Test scenarios**

- Paste pipe-containing prose, a blank line, and a normal header and table with a single Insurance row. Expect one mapped item, and a preview with the header and Insurance row.
- Run the existing adjacent-header, leading-separator, escaped-pipe, and hierarchy tests.

**Verification** The regression fails on the original parser and passes with the focused parser file after the change.

## Verification Contract

Run focused pytest files serially with the installed backend interpreter and this worktree on `PYTHONPATH`. The worker memory limit restricts verification to focused tests. Record the commands, outcomes, and pending repository gates in the worker report.

## Definition of Done

The regression and focused parser tests pass. The plan, parser, and regression are committed, and the untracked worker report records the evidence and remaining host checks.
