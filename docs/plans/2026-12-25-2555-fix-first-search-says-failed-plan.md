---
title: "Show That the First Search Runs, Not That It Failed - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Show That the First Search Runs, Not That It Failed - Plan

## Problem

While the first search runs, the app says "The search did not finish" and offers "Try again". Clearing the old error also clears the loading state that the search has just set. With a slow server, the false failure stays for the whole wait, and a click starts the search over.

## Approach

1. Let only a real error end the loading state.

## Verification

- `apps/web/src/hooks/useMapping.test.ts` and `tests/browser/slow-first-search.spec.ts`.
