---
title: "Open Details With the Keyboard - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Open Details With the Keyboard - Plan

## Problem

A mouse click on a concept row shows its details. The keyboard cannot reach those rows in the candidate tree, the current selections, the Mappings view, or the export. In the Mappings view it cannot even choose another item.

## Approach

1. The label of each read-only row becomes a button. A press reaches the click handler that the row already has.
2. In the candidate tree, a checkbox shows the details as well, as a click on its row does. That adds no tab stops to a tree of more than 100 rows.

## Verification

- `tests/browser/keyboard-details.spec.ts`: each of the four places, by keyboard alone.
