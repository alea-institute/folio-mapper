---
title: "Export Selected Parent Concepts - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Export Selected Parent Concepts - Plan

## Problem

The candidate tree offers a checkbox for each parent of a candidate. A selected parent shows under "Current selections" and counts in the Mappings list, but no export and no Mappings detail contains it: both read only the candidates.

## Approach

1. `selectedCandidates` in the core package lists the selected concepts of an item. It reads a selected parent from the path of a candidate below it.
2. The export, the Mappings view, and the merge of late results use that one function.
3. A parent carries the score 0, because nothing scored it.

## Verification

- `packages/core/src/mapping/selected-candidates.test.ts`: a selected parent, no selection, and an unknown concept.
- `apps/web/src/store/mapping-store.test.ts`: late results keep a selected parent.
- `tests/browser/ticked-parent.spec.ts`: a selected parent reaches the Mappings view and the export request.
