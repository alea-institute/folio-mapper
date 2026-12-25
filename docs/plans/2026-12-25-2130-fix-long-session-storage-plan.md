---
title: Save Long Sessions in the Browser - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Save Long Sessions in the Browser - Plan

## Goal Capsule

The browser stores about 5 million characters for all sessions together. In a sample of 120 unrelated labels, the compact format took 3.2 million. A list of several hundred items, or two shorter ones, therefore cannot be saved, and a reload loses it. The app warns, but the user can only download the session.

## Product Contract

- R1. A list of 400 unrelated items survives a reload.
- R2. Every earlier saved session still opens.
- R3. A save still finishes while the page closes.

## Planning Contract

### Key Technical Decisions

- KTD1. Compress the saved text with `fflate`, synchronously. Real demo sessions shrink about seven times in 50 ms. Rejected: IndexedDB, which cannot finish a write while the page closes and needs a new registry. Rejected: the browser's own compression, which is asynchronous too.
- KTD2. Compress from 500,000 characters on. Shorter sessions stay plain text, so an earlier version of the app still reads them.
- KTD3. Store 15 bits per character, clear of control characters and surrogates. Rejected: base64, which takes 2.5 times the space.

## Implementation Units

### U1. Compression

**Files** `apps/web/src/store/session-storage.ts`, `apps/web/src/hooks/session-persistence.test.ts`, `apps/web/package.json`, `pnpm-lock.yaml`

### U2. Browser proof

**Files** `tests/browser/long-session.spec.ts`

## Verification Contract

Reload a session of 400 unrelated items in a browser. Then run every suite on the pushed head.

## Limits

Lists of some thousand unrelated items can still fill the storage. The existing message covers them.
