---
title: "Drop a Search Answer That Belongs to a List the User Left - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Drop a Search Answer That Belongs to a List the User Left - Plan

## Problem

A search, or the search for required branches, answers with a row number. When the user restarts or opens another session first, the answer lands on the same row of the new list, and the next save keeps it.

## Approach

1. Count the lists. An answer that started under an earlier list is dropped.
2. A second check of the same list does not drop a search.

## Verification

- `apps/web/src/hooks/useMapping.test.ts`: both searches, with the list kept and with the list left.
