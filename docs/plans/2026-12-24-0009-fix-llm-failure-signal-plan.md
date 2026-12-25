---
title: Report a Failed LLM Provider - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Report a Failed LLM Provider - Plan

## Goal Capsule

When the LLM provider stops answering, the user must learn that the results come from local search only.

## Product Contract

### Problem Frame

Pull request #40 made the pipeline survive a provider failure: each item keeps its local scores, and the request succeeds. The app, however, learned about failures from failed requests. On `main` at `21290e3`, a revoked key or a stopped local model therefore leaves the provider marked "connected". The app sends every remaining batch, each one fails, and the user believes that an LLM reviewed the results.

### Requirements

- R1. A response says which items the provider never judged.
- R2. When the provider answers for no item in a batch, the app marks it disconnected, shows the existing message, stops the remaining batches, and keeps the keyword results.
- R3. A single failed item, or an unreadable answer, stops nothing.

## Planning Contract

### Key Technical Decisions

- KTD1. Add an optional field to the item metadata. Rejected: failing the request again, which would undo #40 and lose the other items. Covers R1.
- KTD2. Reuse the app's "LLM connection lost" message and status. Rejected: a new message for the same event. Covers R2.

## Implementation Units

### U1. Signal

**Files** `backend/app/services/pipeline/stage3_judge.py`, `backend/app/services/pipeline/orchestrator.py`, `backend/app/models/pipeline_models.py`, `packages/core/src/pipeline/types.ts`

### U2. Reaction

**Files** `apps/web/src/hooks/useMapping.ts`, `apps/web/src/hooks/useMapping.provider.test.ts`

## Verification Contract

Add each regression first and watch it fail on `main`. Send one request to a fake provider that answers and one that fails. Then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

The regressions pass, and the recovery tests from #40 pass unchanged.
