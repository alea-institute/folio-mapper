---
title: Stop the Parsers from Losing, Merging, or Garbling Rows - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Stop the Parsers from Losing, Merging, or Garbling Rows - Plan

## Goal Capsule

A user who pastes or uploads a list should see every row on the confirmation screen, spelled as the source spells it. The 2026-12-10 parser fixes (#28, #32, #34, #35, #38, #39, #41) each closed one gap. Together they left cases where the paste path and the upload path disagree, or where a row disappears without a message.

## Product Contract

### Problem Frame

Each case below was reproduced on `main` at `21290e3`.

| Input | Result on `main` |
|---|---|
| `.md` or `.txt` upload with a Markdown table | Every line becomes an item, including the header and `\| --- \|` |
| `.txt` upload with tab indentation | Hierarchy lost, although the same text keeps it when pasted |
| Windows-1252 file with `…` in `.txt` | One row splits into two; curly quotes and dashes become control characters |
| Hierarchical CSV or Excel row with two filled cells | Second cell dropped |
| One-column Excel list with a blank second row | First item consumed as a header |
| Second Markdown table in one paste | Its header becomes an item |
| Markdown table that contains a tab | Parsed as tab-delimited text, separator included |
| Spreadsheet paste with a line break inside a cell | One cell becomes two items |
| Numbered list from a word processor (`1.<tab>Contracts`) | Items are `1.`, `2.`, `3.`; the text is lost |
| Excel sheet with blank formatted cells far from the data | Rejected as too large |

### Requirements

- R1. The same text gives the same items whether the user pastes it or uploads it as `.txt` or `.md`.
- R2. Every filled cell of a hierarchical row reaches the result.
- R3. Text saved by Windows programs keeps its punctuation and its row boundaries.
- R4. Blank cells never consume an item and never count toward the size limits.
- R5. Limits still stop oversized data, and scanning blank cells stays bounded.

## Planning Contract

### Key Technical Decisions

- KTD1. Text uploads call the paste parser first and fall back to one item per line. Rejected: a second Markdown parser for files, which would drift from the first. Covers R1.
- KTD2. `parse_hierarchical` expands rows with several filled cells, so files and pastes share the rule. Rejected: expansion in each caller, which is how the file path missed it. Covers R2.
- KTD3. Undecodable UTF-8 is read as Windows-1252, then Latin-1. The two differ only in bytes 0x80-0x9F, which are control characters in Latin-1. Rejected: an encoding-detection dependency. Covers R3.
- KTD4. Limits apply to a row's last filled cell. A separate 25-million-cell scan budget bounds blank cells. Rejected: truncation at the limit, which would hide data. Covers R4 and R5.
- KTD5. Quoted cells are read as spreadsheet cells only when that reveals a line break, tab, or quote inside a cell. Rejected: always reading quotes as syntax, which would strip quotation marks the user typed. Covers R3.
- KTD6. List numbers are removed only when every row has one. Rejected: removing them row by row, which could drop a real value from a table.

### Scope Boundaries

Prose before or after a Markdown table stays out of the results, as #41 decided. Choosing which CSV column holds the items is a feature, not part of this fix.

## Implementation Units

### U1. Shared text path

**Files** `backend/app/services/text_parser.py`, `backend/app/services/file_parser.py`, `backend/tests/test_text_parser.py`

### U2. Lossless hierarchy rows

**Files** `backend/app/services/hierarchy_detector.py`, `backend/tests/test_file_parser.py`

### U3. Encodings, header detection, and limits

**Files** `backend/app/services/file_parser.py`, `backend/tests/test_file_parser.py`

## Verification Contract

Add each regression first and watch it fail on `main`. Then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

Every table row above has a passing regression, and the existing parser tests pass unchanged.
