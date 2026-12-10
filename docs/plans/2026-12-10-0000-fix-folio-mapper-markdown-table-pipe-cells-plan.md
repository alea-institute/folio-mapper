---
title: Preserve literal pipes in Markdown table cells
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Preserve literal pipes in Markdown table cells

## Goal Capsule

Keep labels such as `A | B` in one cell when users paste a Markdown table with escaped pipes. Prove the behavior through `parse_text` in the assigned worktree. The orchestrator owns host browser verification and publication.

## Product Contract

### Problem Frame

At `cb0411fc`, `backend/app/services/text_parser.py` splits Markdown rows at every pipe. An escaped pipe introduces an extra column and can split a hierarchy node into two labels.

### Requirements

- R1. Pass escaped pipes to tabular and hierarchy parsing as literal characters within their cells.
- R2. Preserve empty cells between consecutive delimiters. Support optional leading and trailing delimiters, trim cells, and skip separator rows as before.
- R3. Preserve plain text and TSV behavior, including TSV precedence.

## Planning Contract

- KTD1. Scan each Markdown row for delimiters while tracking backslash escapes. An odd run of backslashes escapes the pipe. Consume one backslash for that escape and preserve the others. Strip one empty boundary field for each actual outer delimiter.
- KTD2. Keep format detection and downstream parsing in their existing functions. Assert the public result fields to verify the cell boundaries and hierarchy.

## Implementation Units

### U1. Parse escaped Markdown pipes

- **Files** `backend/app/services/text_parser.py` and `backend/tests/test_text_parser.py`.
- **Execution note** Add the public-entry regressions and observe them fail against the original parser before editing production code.
- **Approach** Apply KTD1 at the Markdown row boundary and use the existing `parse_tabular` and `parse_hierarchical` paths. Covers R1–R3.
- **Test scenarios** Check an escaped header and body label, a final escaped pipe without a closing delimiter, and backslashes next to both escaped pipes and real delimiters. Check exact preview columns for consecutive delimiters. Verify hierarchical labels, indices, depth and parentage. Verify plain text and TSV preserve their existing pipe spelling and item indices.

## Verification Contract

Run the focused text parser suite and the README's pytest, Vitest, lint and typecheck checks before each commit. Compare offline failures with the unchanged base. List Playwright tests in the sandbox and record the host browser command.

## Definition of Done

The public parser returns the expected labels, cell positions and hierarchy, and the regression suite passes. Commit the plan and implementation by explicit path and record test results and pending host checks in the untracked worker report.
