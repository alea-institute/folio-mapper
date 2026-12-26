---
title: "Leave an Excluded Branch Out of the Exports - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Leave an Excluded Branch Out of the Exports - Plan

## Problem

The candidate list and the Mappings view hide a branch that the user excluded. The exports, the selection panel, and every count still hold its concepts.

## Approach

1. Leave the concepts of an excluded branch out of all of them, through the one function that lists an item's concepts.
2. Keep the ticks. Including the branch again brings its concepts back.

## Verification

- `tests/browser/excluded-branch.spec.ts` and `packages/core/src/mapping/selected-candidates.test.ts`.
