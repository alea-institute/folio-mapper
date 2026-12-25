---
title: "Leave the Title Above a Table Out - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Leave the Title Above a Table Out - Plan

## Problem

Many workbooks start with a title, often merged across the table. The app read the title as the first item. The header row below it was then no longer the first row, so it became the second item.

## Approach

1. A lone first cell is a title only above a header row with several columns, and only when a blank row follows it or the workbook merges it across columns. In any other case it can be an item, so it stays one.
2. The parser reads merged cells from the sheet's file, because openpyxl does not expose them in read-only mode. It does so only when the first filled row holds one cell.
3. The confirmation screen names the title and offers to include it. A first item above a blank row looks the same as a title, so only the user can tell.
4. The blank-row rule also covers CSV files and pasted tables.

## Verification

- `backend/tests/test_file_parser.py`: a blank row, merged cells, CSV, and two lists whose first cell stays an item.
- `apps/web/src/store/input-store.test.ts`: the title as the first item of a list and of an outline.
- `packages/ui/src/components/confirmation/ConfirmationScreen.test.tsx`: the title on screen, and its button.
