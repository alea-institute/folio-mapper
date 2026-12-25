---
title: "Ask Before a Saved Session Is Deleted - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Ask Before a Saved Session Is Deleted - Plan

## Problem

"Delete" in the list of saved sessions, and "Start Over" after a failed search, delete with one click. "Restart" already asks.

## Approach

1. Move the question's frame into `ConfirmDialog`, so that all three look and behave the same.
2. "Start Over" opens the question that "Restart" opens. "Delete" names the session.
3. Deleting the open session also clears it from the screen. Left there, it would save itself again without its list.
4. The list of sessions now uses the shared dialog behaviour, so that Escape closes only the question on top of it.

## Verification

- `tests/browser/delete-session.spec.ts`: Enter confirms nothing, Escape goes back, and the button deletes, in all three places.
