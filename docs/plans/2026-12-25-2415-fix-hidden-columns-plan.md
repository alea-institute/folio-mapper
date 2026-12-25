---
title: "Leave Hidden Workbook Columns Out - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Leave Hidden Workbook Columns Out - Plan

## Problem

People hide columns with codes or old names before they send a workbook. The app reads them all the same, and takes the first column of labels as the list, so it can map names that the user does not see.

## Approach

1. The parser reads which columns are hidden from the head of the sheet's file, because openpyxl does not expose it in read-only mode.
2. It leaves those columns out before it looks for headers, an outline, or the item column.
3. The confirmation screen names what was left out, so nothing disappears in silence.
4. A sheet whose filled columns are all hidden is read in full.

Rows hidden by a filter stay in the list. A missing item is worse than an extra one.

## Verification

- `backend/tests/test_file_parser.py`: hidden columns ahead of the list, and a sheet with nothing else.
- `packages/ui/src/components/confirmation/ConfirmationScreen.test.tsx`: the names on screen.
