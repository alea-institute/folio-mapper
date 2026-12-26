---
title: "Read Cell Indentation as Levels - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Read Cell Indentation as Levels - Plan

## Problem

"Increase Indent" in Excel is a format of the cell, not part of its text. The app read the text only, so an outline made that way became a flat list, and "Appeals" lost its parent "Litigation".

## Approach

1. Read the indentation of each cell, only in a workbook that has any.
2. Use the indentation of the column that holds the items. It counts only when it shows at least two levels and the first row is at the top.
3. An outline that uses several columns stays as it is.
4. Say so on the confirmation screen, with a button "Ignore indentation" that gives the flat list.

## Verification

- `backend/tests/test_file_parser.py`: levels, also beside a title, headers, and hidden columns, and three lists that stay flat.
- `tests/browser/indentation.spec.ts`: the notice and the button.
