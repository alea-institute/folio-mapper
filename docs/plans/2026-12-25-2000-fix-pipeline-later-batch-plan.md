---
title: Check the Items After a Failed Model Request - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Check the Items After a Failed Model Request - Plan

## Goal Capsule

The app sends a list to the model in batches of 1, 2, 4, 8, and then 16 items. One failed request ends the run. Every later item keeps its search matches, and the app says nothing.

## Product Contract

- R1. One failed request does not stop the later batches.
- R2. The run stops after two failed requests in a row, so a dead server does not get the whole list.
- R3. The mapping screen says how many items the model did not check.

## Planning Contract

### Key Technical Decisions

- KTD1. A failed first request still ends the run and marks the provider disconnected, as today.
- KTD2. The count is not saved with the session. Rejected: a new saved field, which changes the session format.
- KTD3. No retry button. Rejected for now: it needs the shared batch loop that an earlier handoff proposes.

## Implementation Units

### U1. Run and count

**Files** `apps/web/src/hooks/useMapping.ts` and its provider test, `apps/web/src/store/mapping-store.ts`, `apps/web/src/hooks/useSession.ts`

### U2. Notice

**Files** `apps/web/src/App.tsx`, `tests/browser/pipeline-later-batch.spec.ts`

## Verification Contract

Fail one request in a browser, and look at the notice at desktop and phone widths. Then run every suite on the pushed head.
