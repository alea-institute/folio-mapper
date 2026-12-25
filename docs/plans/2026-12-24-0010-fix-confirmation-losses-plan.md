---
title: Losses on the Confirmation Screen - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Losses on the Confirmation Screen - Plan

## Goal Capsule

The confirmation screen must show what the parser left out and must not discard a review without a warning.

## Product Contract

### Problem Frame

On `main` at `21290e3`:

- The parser often takes the first row of an upload as column names. A file without column names loses its first item, and no screen says so.
- "Edit" on the review leads to this screen, and "Continue" leads back. But "Continue" starts a new search and discards every selection, note, and finished item, even when the input did not change.

### Requirements

- R1. The screen shows the row read as column names. For a flat list, one click turns it into the first item.
- R2. When a review of the same items exists, the main button leads back to it. A second button starts a new search.
- R3. When a review of other items exists, the screen says that a new search replaces it.

## Planning Contract

### Key Technical Decisions

- KTD1. Show the guess and let the user correct it. Rejected: a stricter guess, because no rule can tell "Area of Law, Code" from "Agency Law, A1". Covers R1.
- KTD2. For a hierarchy, explain how to reload the list. Rejected: inserting the row, because its cells may be a parent and a child of the rows below. Covers R1.
- KTD3. Compare the reviewed texts with the parsed ones. Rejected: a stored "changed" flag, which a reload loses. Covers R2 and R3.

## Implementation Units

### U1. Screen

**Files** `packages/ui/src/components/confirmation/ConfirmationScreen.tsx` and its test

### U2. State

**Files** `apps/web/src/store/input-store.ts` and its test, `apps/web/src/App.tsx`

## Verification Contract

Add each regression first and watch it fail on `main`. Walk an upload, a correction, and a return to the review in headless Chromium. Then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

No first row and no review disappears without a word.
