---
title: Preserve Stage 2 rankings when judge setup fails
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Preserve Stage 2 rankings when judge setup fails

## Goal Capsule

**Objective.** Give Mapper users their Stage 2 rankings when the Stage 3 judge is unavailable during setup.

**Means.** Use the existing Stage 3 fallback for provider setup errors (KTD1). The assigned worktree stays local. The orchestrator owns publication.

## Product Contract

### Summary

Continue mapping with the Stage 2 results when Stage 3 cannot initialize its LLM provider.

### Problem Frame

At the checked `origin/main` tip `7c34e8c2`, `run_stage3` constructs its provider before the exception handler, so a setup error escapes. The existing failure test raises from `complete` after setup succeeds.

### Requirements

- R1. If the provider factory raises, return every Stage 2 candidate in input order with its ID, score as both original and adjusted score, and the existing `confirmed` fallback verdict.
- R2. Successfully initialized providers continue through completion and judge response parsing with the existing behavior.

## Planning Contract

### Key Technical Decisions

- KTD1. Move `get_provider` into the existing completion exception handler's `try` block. Reuse `_fallback_judging`, which already preserves order, both scores, and the verdict.

## Implementation Units

### U1. Reproduce the setup failure

- **Goal** Demonstrate the loss of the Stage 2 result (R1).
- **Files** `backend/tests/test_pipeline.py`.
- **Approach** Patch the Stage 3 factory to raise with multiple pre-ranked candidates. Compare the ordered result rows against the expected IDs, original scores, adjusted scores, and verdicts.
- **Verification** Run the Stage 3 pytest selection and confirm the new case fails at provider setup before changing production code.

### U2. Apply the existing fallback to setup failures

- **Goal** Preserve ranked results and the successful judge path (R1–R2).
- **Files** `backend/app/services/pipeline/stage3_judge.py`.
- **Approach** Apply KTD1 and describe setup and completion in the shared failure log.
- **Verification** Run the Stage 3 selection again, then run `backend/tests/test_pipeline.py` and `backend/tests/test_folio_resolve_pin.py` serially. These cover the fallback, a successful parsed response, the mocked pipeline, and judge parser compatibility.

## Verification Contract

Run from `backend` with the installed backend interpreter and offline scout harness. Compare unexpected failures with `origin/main`. The worker runs the focused suites and records host gates in the report.

## Definition of Done

Commit the plan, regression, and fix together after the focused gates. Record the intentional failing regression, passing rerun, and host gates in the worker report.
