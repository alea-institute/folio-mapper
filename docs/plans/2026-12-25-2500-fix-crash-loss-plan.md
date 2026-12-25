---
title: "Keep Work Through a Browser Crash - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep Work Through a Browser Crash - Plan

## Problem

A browser that is killed loses more than the last seconds. With ten items, a kill 14 s after an edit, or 27 s after an import, lost the whole session. The app had saved it. Chromium keeps `localStorage` in memory and limits how often it writes to disk, so the save never got there.

## Approach

1. Copy each save to IndexedDB, which the browser writes at once. Only changed keys go there.
2. Keep a count of these copies in both places. If the count in IndexedDB is higher at the next start, `localStorage` lost writes. Restore them before the app reads anything.
3. Deletions go to the copy as well, so a deleted session stays deleted.
4. Without IndexedDB, or when it does not answer within a second, the app works as before.
5. Save one second after a change instead of five. A session that takes long to pack waits up to five.

## Verification

- `tests/browser/crash-recovery.spec.ts` rolls `localStorage` back, as a crash does: newer work returns, and deleted work does not.
- `apps/web/src/hooks/session-persistence.test.ts`: the shorter wait.
- By hand: kill a real browser at several moments after an import and an edit.
