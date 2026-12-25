---
title: "Ask Before Restart Deletes the Session - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Ask Before Restart Deletes the Session - Plan

## Problem

"Restart" deletes the list, its mappings, and the saved session with one click. Nothing brings them back.

## Approach

1. Show a small dialog that says what goes away and how to keep a copy.
2. Put the focus on the dialog itself, so a stray Enter confirms nothing. Escape cancels.
3. Delete only after the user presses "Start over".
4. An undo would need a second copy of a session that can already fill most of the browser's storage. The question is lighter.

## Verification

- `tests/browser/restart.spec.ts`: Cancel keeps the session, and the second button deletes it.
- `tests/browser/save-long-list.spec.ts` gets the extra click.
