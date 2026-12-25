---
title: Finish or Fail Model Downloads - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Finish or Fail Model Downloads - Plan

## Goal Capsule

The desktop app downloads local models of 2 to 5 GB. When the connection drops partway, the download neither finishes nor fails: the progress bar freezes until the user restarts the app. When the server refuses a download, the app reports "Already downloading" for every later try.

## Product Contract

- R1. A dropped, stalled, or refused download fails, and the model's card says so.
- R2. The user can download again without a restart.
- R3. A model file appears only when it is whole.
- R4. The setup and the user never write the same file at once.

## Planning Contract

### Key Technical Decisions

- KTD1. One `download` function replaces two copies. Rejected: the same repair in each copy.
- KTD2. A download fails after 60 seconds without data. A slow download goes on.
- KTD3. The card shows fixed advice; the status line and the log carry the reason.

### Scope Boundaries

A failed download starts from zero again. Resuming one is separate work.

## Implementation Units

### U1. One download function

**Files** `apps/desktop/src/download.ts`, `apps/desktop/src/download.test.ts`

### U2. One record per model

**Files** `apps/desktop/src/llamafile-manager.ts`, `apps/desktop/src/llamafile-manager.test.ts`

### U3. Failure on the card

**Files** `packages/ui/src/components/settings/LlamafileModelPicker.tsx` and its test

## Verification Contract

Run the manager against a local server that drops, refuses, stalls, and redirects. Look at the card at desktop and phone widths. Then run every suite on the pushed head.
