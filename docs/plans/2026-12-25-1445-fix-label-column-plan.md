---
title: Import the Labels of a Table, Not Its Row Numbers - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Import the Labels of a Table, Not Its Row Numbers - Plan

## Goal Capsule

Many exported tables begin with an ID column. The parser reads the first filled cell of each row, so the user gets "1", "2", "3" and no way to correct it.

## Product Contract

### Requirements

- R1. A table that begins with numbers, codes, or links yields its first column of labels.
- R2. The confirmation screen names the column in use and lets the user pick another.
- R3. No row disappears: a row without a label keeps its first filled cell.
- R4. A numbered first row is an item, not column names.
- R5. Uploads and pastes agree.

## Planning Contract

### Key Technical Decisions

- KTD1. The parser guesses and the user corrects. Rejected: always asking, which adds a step to lists that need none.
- KTD2. A choice sends the file or the text again with a `column` number. Rejected: returning every column to the browser, because browser storage already fills up.
- KTD3. After a reload the browser no longer holds the file. The control then shows the column and says to load the list again.
- KTD4. A choice also works on a list read as an outline, because a table with a category, a name, and a description looks like one.

## Implementation Units

### U1. Parser and API

**Files** `backend/app/services/file_parser.py`, `backend/app/services/hierarchy_detector.py`, `backend/app/services/text_parser.py`, `backend/app/models/parse_models.py`, `backend/app/routers/parse.py`, `backend/tests/test_label_column.py`

### U2. Confirmation screen

**Files** `packages/ui/src/components/confirmation/ConfirmationScreen.tsx`, `apps/web/src/App.tsx`, `apps/web/src/hooks/useFileUpload.ts`, `apps/web/src/store/input-store.ts`, `packages/core/src/input/`

## Verification Contract

Watch the new tests fail on the parent commit, run every suite on the pushed head, and inspect the screen at desktop and phone widths.
