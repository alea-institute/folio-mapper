---
title: "Name Skipped Items in Every Export - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Name Skipped Items in Every Export - Plan

## Problem

A skipped item keeps the concepts that the app selected, and every export contains them. Only the JSON file said that the item was skipped, so a reader took the concepts for a finished mapping.

## Approach

1. CSV, Excel, Markdown, and the report's table get a "Status" column. It comes last, so the other columns keep their places.
2. The HTML report shows "Skipped" beside the item, and beside a concept that only skipped items hold.
3. Turtle and JSON-LD add `folio-mapper:skippedSubject` with the item's text. The text matters, because several items can share a concept.
4. A skipped item without concepts gets a node without a name in Turtle and JSON-LD, so all seven formats name the same skipped items. Other items without concepts stay out of these two, as before.
5. Nothing is removed.

## Verification

- `backend/tests/test_export.py`: all seven formats, with a concept that a finished and a skipped item share.
- `backend/tests/test_export_interactive.py`: the input side of the report.
