---
title: "Keep the First Parent of an Indented Table - Plan"
type: fix
date: 2026-12-26
depth: lightweight
---

# Keep the First Parent of an Indented Table - Plan

## Problem

A workbook lists practices with indented cells, a second column, and no column names. The app reads the first row as column names. The rest then opens with an indented child, which the outline rule refuses. The whole list comes out flat, and "Include it as an item" returns the first row without the levels.

## Approach

1. When the rows without the first one hold no outline, and the rows with it do, the first row is a parent and not a row of column names.
2. A later row must stand at the first row's level. Otherwise the first row stands above everything, as column names do.

## Verification

- `backend/tests/test_file_parser.py`: with and without column names, at three depths.
