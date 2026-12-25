---
title: Keep Every Row and Label in Every Export - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Keep Every Row and Label in Every Export - Plan

## Goal Capsule

An export should contain every input row, with its note and its concepts, in a file that other tools can read. Checks against the live FOLIO ontology showed that several formats fail this.

## Product Contract

### Problem Frame

Reproduced on `main` at `21290e3`.

| Export | Result on `main` |
|---|---|
| Full ontology, any format | Unmapped rows, all notes, and every row after the first that shares a concept disappear |
| Full ontology, HTML | The interactive view shows an arbitrary FOLIO class for each input item |
| Any table, translation columns | Always blank: the app asks for `es`, FOLIO stores `es-es` |
| Markdown | A pipe or line break in a cell breaks the table |
| Turtle | Invalid file when text has a carriage return, or when a FOLIO hash starts with a hyphen (33 classes) |
| Turtle and JSON-LD | Prose stored in FOLIO's "see also" field is written as a reference |
| Excel | A control character in pasted text fails the export with a server error |

### Requirements

- R1. Every scope keeps every input row with its order, ancestry, note, status, and concepts.
- R2. A language column holds FOLIO's label for that language when one exists.
- R3. Markdown, Turtle, JSON-LD, and Excel files parse in standard readers for any input text.

## Planning Contract

### Key Technical Decisions

- KTD1. Full ontology lists the input rows first, unchanged, and then the classes nothing maps to. Rejected: one row per class with joined source names, which cannot carry notes, ancestry, or unmapped rows. Covers R1.
- KTD2. Ontology rows take item numbers after the input rows, and the interactive view leaves them out. Rejected: numbering from zero, which caused the wrong view. Covers R1.
- KTD3. Language lookup tries the exact tag, then a main region (`es-es`, `pt-br`, `en-us`), then the first region in alphabetical order. Rejected: a language list per region in the export dialog, which is a product change. Covers R2.
- KTD4. A line break in a Markdown cell becomes `<br>`. Rejected: a space, which hides the break. Covers R3.
- KTD5. Turtle writes a full IRI when a hash is not a safe prefixed name. Rejected: an RDF library dependency for one writer. Covers R3.

### Scope Boundaries

Turtle and JSON-LD describe concepts, so unmapped rows have no place in them today. Giving those rows a representation is a data-model decision for the owner.

## Implementation Units

### U1. Scope expansion

**Files** `backend/app/services/export_scope.py`, `backend/app/services/export_interactive_html.py`, `backend/tests/test_export.py`

### U2. Format writers

**Files** `backend/app/services/export_service.py`, `backend/tests/test_export.py`

## Verification Contract

Add each regression first and watch it fail on `main`. Parse a full-ontology Turtle and JSON-LD export with an independent RDF reader. Then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

Every table row above has a passing regression and the existing export tests pass unchanged.
