---
title: "Let the User Leave a Column Name Out - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Let the User Leave a Column Name Out - Plan

## Problem

A list with one column can start with a column name, such as "Practice". The app cannot tell it from a first item, so it maps the name as well. The user had to edit the file.

## Approach

1. Keep every item by default. A dropped item is worse than an extra one.
2. Offer "Column name? Leave it out" beside the first item.
3. Then show the notice that a table's header already gets, with its button to include it again.
4. Do the same for pasted lists.

## Verification

- `tests/browser/column-name.spec.ts`: out and back in.
- `apps/web/src/store/input-store.test.ts`: both list formats, and a list with one item left.
