---
title: "List a Session That Holds Only Typed Items - Plan"
type: fix
date: 2026-12-26
depth: lightweight
---

# List a Session That Holds Only Typed Items - Plan

## Problem

A session holds the input and the results, and each part saves by itself. Only a save of the results lists the session. Both save shortly after the app opens. A list that the user types or uploads later saves without an entry, so no other tab finds it. After the tab closes, the app opens empty, although the browser still holds the list.

The window is five seconds on `main`, and one second with the faster autosave of #146.

## Approach

1. List the session after a save of the input too.

## Verification

- `apps/web/src/hooks/session-persistence.test.ts` and `tests/browser/typed-list.spec.ts`.
- A real Chromium, killed and closed 3 and 6.5 seconds after it opened.
