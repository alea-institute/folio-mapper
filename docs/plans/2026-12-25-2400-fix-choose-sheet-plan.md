---
title: "Let the User Pick the Sheet of a Workbook - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Let the User Pick the Sheet of a Workbook - Plan

## Problem

The app reads the sheet that was open when the workbook was saved. When that is a cover sheet, the app loads its text as the list, and nothing says that other sheets exist.

## Approach

1. The parser returns the names of the visible sheets and the one it read. It accepts another name from that list.
2. The confirmation screen shows the sheets as buttons, only when there are several.
3. A choice reads the uploaded file again. Choosing a column afterwards keeps the sheet.
4. After a reload the file is gone, so the buttons lock and say so, as the column choice does.

## Verification

- `backend/tests/test_file_parser.py`: names, a chosen sheet with a chosen column, a blank sheet, and a hidden one.
- `tests/browser/choose-sheet.spec.ts`: from the cover sheet to the list.
