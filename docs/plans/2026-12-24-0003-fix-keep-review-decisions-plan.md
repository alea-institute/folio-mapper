---
title: Keep Review Decisions While Results Arrive - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Keep Review Decisions While Results Arrive - Plan

## Goal Capsule

The app shows keyword results at once and lets the user review them while an LLM improves them in the background. Results that arrive later must improve untouched items and leave the user's decisions alone.

## Product Contract

### Problem Frame

On `main` at `21290e3`, `appendMappingItems` overwrites each item it receives.

- An item the user finished or skipped returns to "pending", and its selections revert to the automatic ones.
- A chosen candidate that the LLM did not return disappears from the item and from every export.
- The loaded count passes the total, because enhanced items count twice.
- Results still on their way land in whichever session is open: one resumed from the picker, loaded from a file, or started after "Start Over".
- A new run keeps the previous run's review and suggestion queues, whose entries point at items by position.
- A session resumed after a demo keeps the demo's "no LLM" rule without saying so.

### Requirements

- R1. An item that the user finished, skipped, or edited keeps its status and selections, and its selected candidates stay listed.
- R2. An untouched item takes the new results and automatic selections.
- R3. A cancelled or replaced run changes nothing when its answers arrive.
- R4. A rejected session file leaves the current run going.

## Planning Contract

### Key Technical Decisions

- KTD1. "Edited" means the selections differ from the automatic ones for the earlier results. This derives from existing state. Rejected: a stored "touched" flag, which would change the saved session format. Covers R1 and R2.
- KTD2. Each run registers its abort controller before its first request. Rejected: comparing run numbers in the store, a second mechanism for the same job. Covers R3.
- KTD3. `loadSessionFromObject` takes a callback that runs after validation. Rejected: cancelling before validation, which would stop loading because of a bad file. Covers R4.

### Scope Boundaries

Retrying failed batches is separate work.

## Implementation Units

### U1. Merge rule

**Files** `apps/web/src/store/mapping-store.ts`, `apps/web/src/store/mapping-store.test.ts`

### U2. Run ownership

**Files** `apps/web/src/hooks/useMapping.ts`, `apps/web/src/hooks/useMapping.test.ts`, `apps/web/src/hooks/useSession.ts`, `apps/web/src/App.tsx`

## Verification Contract

Add each regression first and watch it fail on `main`. Then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

The regressions pass and the existing store and session tests pass unchanged.
