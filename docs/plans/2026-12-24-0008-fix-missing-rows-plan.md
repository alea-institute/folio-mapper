---
title: Recover Rows Without Results - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Recover Rows Without Results - Plan

## Goal Capsule

When a request fails or a visit ends early, the user must see which rows lack results, get them back, and never lose them from an export.

## Product Contract

### Problem Frame

The app loads the first row, then the rest in background batches. On `main` at `21290e3`:

- A failed batch drops its rows, and the app clears the error message at the end. The server's limit of 60 requests a minute is enough to cause this.
- A reload during loading never fetches the remaining rows. Their pages show a spinner forever.
- One row without results makes every export fail with "Cannot read properties of undefined".
- Selecting such a row in the Mappings view blanks the whole page.
- Moving past such a row marks it completed.
- If the first request fails, a spinner turns forever beside the error, and "Start Over" is the only way out.

### Requirements

- R1. A request that hits the limit waits and goes again.
- R2. The review says how many rows lack results and offers to load them.
- R3. One bad row does not hold back the others.
- R4. Every input row appears in every export.
- R5. A failed first request offers another try and keeps the input.

## Planning Contract

### Key Technical Decisions

- KTD1. Wait and repeat only on "too many requests", for about a minute. Rejected: repeating every failure, which would hide a stopped server for a minute. Covers R1.
- KTD2. Count missing rows from the results themselves. Rejected: a stored list of failures, which a reload during loading would leave incomplete. Covers R2.
- KTD3. The user starts the reload of missing rows. Rejected: starting it on page load, because the search may use a paid provider. Covers R2.
- KTD4. Go on after a failure and stop after three in a row. Batches start at one row, so repeated tries isolate a bad row. Covers R3.
- KTD5. Export a missing row as pending, without a mapping. Rejected: blocking the export. Covers R4.

## Implementation Units

### U1. Requests

**Files** `packages/core/src/retry.ts`, `packages/core/src/folio/api-client.ts`, `packages/core/src/pipeline/api-client.ts`, `apps/web/src/hooks/useMapping.ts`

### U2. Review and export

**Files** `apps/web/src/App.tsx`, `apps/web/src/hooks/useExport.ts`, `apps/web/src/store/mapping-store.ts`, `packages/ui/src/components/mapping/MappingScreen.tsx`, `packages/ui/src/components/mapping/MappingsView.tsx`

### Tests

`packages/core/src/retry.test.ts`, `apps/web/src/__tests__/missing-items.test.tsx`

## Verification Contract

Add each regression first and watch it fail on `main`. Walk both failures in headless Chromium at desktop and phone widths. Then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

Rows with and without results survive a failure, a reload, and an export.
