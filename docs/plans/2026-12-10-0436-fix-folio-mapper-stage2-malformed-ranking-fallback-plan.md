---
title: Keep FOLIO Mapper ranking usable after malformed output - Plan
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Keep FOLIO Mapper ranking usable after malformed output - Plan

## Goal Capsule

Users still receive ranked candidates when the model returns malformed ranking data. Use the existing local candidate ordering when the model supplies no usable rows (KTD1). Complete the focused change and hand the commit to the orchestrator for full verification and delivery.

## Product Contract

### Summary

Stage 2 returns local rankings for unusable responses and retains usable model-ranked candidates from mixed responses.

### Problem Frame

On base `961347d2`, Stage 2 reads the `ranked` key before checking the decoded root type. It also checks candidate membership before validating the ID type. Either operation can raise before local fallback.

### Requirements

- R1. Use the existing local ranking for an invalid root or a response with no usable rows.
- R2. Skip rows with invalid IDs or non-finite scores and retain valid neighbors.
- R3. Keep the ranked candidate return type, reasoning defaults, descending model-score order, and clamping of finite scores to 0–100.

## Planning Contract

### Key Technical Decisions

- KTD1. Return the existing parser failure signal for an unusable response so `run_stage2` applies its local fallback for R1.
- KTD2. Validate row fields before set membership and scoring. Clamp finite numbers before converting to float so large JSON integers can also clamp. Use empty reasoning when the optional text is missing or malformed.

## Implementation Units

### U1. Validate Stage 2 ranking responses

**Goal** — Keep candidate ranking available under R1–R3.

**Files**

- `backend/app/services/pipeline/stage2_rank.py`
- `backend/tests/test_pipeline.py`

**Approach** — Apply KTD1 and KTD2 at the existing parser boundary. Reuse the mocked completion and assert on returned ranked candidates to exercise the fallback and sorting in `run_stage2`.

**Execution note** — Run the mocked regression cases against the unchanged parser before implementing the fix.

**Test scenarios**

- A JSON array at the root and an object with zero usable rows both return the local scores, local order, and fallback reasoning.
- Rows with a non-string or unknown ID or non-finite score are dropped while valid neighbors and their reasoning are retained.
- Finite scores above and below the range clamp to the respective bounds. A row with missing or malformed reasoning uses the empty default.

**Verification** — All focused Stage 2 and ranking cases pass with the installed backend environment.

## Verification Contract

Run the `stage2 or ranking` selection in `backend/tests/test_pipeline.py` serially with `--noconftest`. Record the base failures and final results for the orchestrator, who runs the full documented gates.

## Definition of Done

The regression cases demonstrate the base defect and pass with the fix. The commit contains the plan, Stage 2 parser change, and regression tests. The worker report records the commit and test evidence.
