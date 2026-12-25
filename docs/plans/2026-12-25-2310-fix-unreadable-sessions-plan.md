---
title: "Keep Saved Sessions That Cannot Be Read - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep Saved Sessions That Cannot Be Read - Plan

## Problem

2026-12-25: A saved session can be unreadable: its text is cut off, or a newer version of the app wrote it. Loading it threw an error inside the store. The store then started empty, and its first save replaced the unreadable session. The session also left the session list, which deleted its other half.

## Approach

1. The storage layer catches the error, reports it, and refuses to save over that key.
2. At start, a tab whose session is damaged takes a new identity. It opens the half that can be read, either the list or the results.
3. The damaged session stays in storage and in the session list. The new one does not count as its copy, so nothing deletes the original as a duplicate.
4. The session picker follows the same rule. With nothing to read, the current work stays open.
5. A notice says what happened.

## Limits

- The session list still holds five sessions. A damaged one leaves it when five newer ones exist.
- Work under the shared placeholder keys of an old version keeps its earlier handling.

## Verification

- `apps/web/src/hooks/session-persistence.test.ts`: cut-off text, an unknown format, and a missing state, each after a reload and in a new tab.
- `tests/browser/damaged-session.spec.ts`: the notice, new work, and the untouched data.
