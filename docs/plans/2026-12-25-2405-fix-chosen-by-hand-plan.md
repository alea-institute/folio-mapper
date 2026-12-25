---
title: "Show That a Concept Was Chosen by Hand - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Show That a Concept Was Chosen by Hand - Plan

## Problem

A user can select the parent of a candidate. Nothing scored it, but exports gave it the confidence 0, and the HTML report showed "0%". That reads as the worst match.

## Approach

1. `selectedCandidates` marks such a parent as chosen by hand. The mark stays when the model adds its results later.
2. The export request sends no score for it. The backend accepts a missing score.
3. Tables and the HTML report show "By hand" in place of the number. JSON gives a null score and `chosen_by_hand`.
4. The app shows the same words where it shows a score.

## Verification

- `backend/tests/test_export.py`: each format that shows confidence.
- `backend/tests/test_export_interactive.py`: two items share a concept, one scored and one chosen by hand.
- `tests/browser/ticked-parent.spec.ts`: the request carries no score.
