---
title: "Save Long Lists to a File - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Save Long Lists to a File - Plan

## Problem

A saved session repeats every concept for every item. A list of 2,000 items makes a file of 530 MB. At 2,100 items the text passes the longest string that JavaScript can build, so Save does nothing and says nothing.

## Approach

1. Lists of 100 items or more use the compact format that the browser storage already uses: each concept once, and a score per item.
2. The compact items have a name of their own, `compact_items`. An earlier version of the app then rejects the file instead of misreading it.
3. Shorter lists keep the format that every version reads. Demo files stay as they are.
4. Loading accepts both formats, and rejects a compact file that lost concepts.

## Verification

- `apps/web/src/hooks/session-file.test.ts`: size, full round trip, short lists, and damaged files.
- `tests/browser/save-long-list.spec.ts`: save 300 items, restart, and load the file.
