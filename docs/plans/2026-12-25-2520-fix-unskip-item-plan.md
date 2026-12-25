---
title: "Let the User Map an Item After Skipping It - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Let the User Map an Item After Skipping It - Plan

## Problem

Next completes only pending items, and nothing else ends a skip. A user who goes back and ticks a concept still gets the item as skipped in every export.

## Approach

1. Ticking a concept makes a skipped item pending, so Next completes it.
2. Removing a concept leaves the item skipped.

## Verification

- `apps/web/src/store/mapping-store.test.ts`.
