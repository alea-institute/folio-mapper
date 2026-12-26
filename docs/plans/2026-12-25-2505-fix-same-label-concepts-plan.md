---
title: "Show Both Concepts When Two Siblings Share a Label - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Show Both Concepts When Two Siblings Share a Label - Plan

## Problem

FOLIO holds eight pairs of siblings with one label, such as "Sofia" and "Motor Vehicle Manufacturing". Every tree matches its nodes by label, so the second concept takes the place of the first. An export contains both, and the screen and the HTML report show one.

## Approach

1. Match nodes by concept in the four trees of the app and the two trees of the HTML report.
2. Without the ontology, an export knows only the labels of a path, so the report falls back to them.

## Verification

- `packages/ui/src/components/mapping/SelectedConcepts.test.tsx` and `backend/tests/test_export_tree.py`.
