---
title: Read Outlines That Share Rows Between Parents and Children - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Read Outlines That Share Rows Between Parents and Children - Plan

## Goal Capsule

A user who uploads or pastes an indented list should see every label. #42 kept every filled cell of a detected hierarchy, but the detector still rejects common outlines, and a rejected outline loses all but one label per row.

## Product Contract

### Problem Frame

Each case was reproduced on #42's head, `c1028a9`.

| Input | Result before |
|---|---|
| `Contracts,Formation` / `,Breach` / `,Damages` (also as merged Excel cells) | "Breach" and "Damages"; the first row becomes column names |
| Parents with one or two children each | Second label of each two-label row lost |
| One parent with two indented children | Hierarchy lost |
| `Law,Contracts,Formation` / `Law,Contracts,Breach` / `Law,Torts,Negligence` | "Law", three times |

### Requirements

- R1. Every label of these outlines reaches the result once, below its parent.
- R2. A first row that is a parent is never read as column names.
- R3. Tables with names and descriptions, row numbers, or a few missing names stay flat.
- R4. Uploads and pastes agree.

## Planning Contract

### Key Technical Decisions

- KTD1. `read_outline` keeps the existing rule and adds one: the rows open with a parent, at least a quarter of them are indented, and the top level is not made of row numbers or codes. A wrong "hierarchy" shows every label and offers "Treat as flat list instead"; a wrong "flat" hides labels. So the rule leans toward hierarchy.
- KTD2. Leading cells that repeat the row above are blanked first, as if merged. Rejected: a separate path parser.
- KTD3. If the second row is indented, the first row is its parent and not a header.

### Scope Boundaries

Choosing the item column of a flat table is separate work.

## Implementation Units

### U1. Outline detection

**Files** `backend/app/services/hierarchy_detector.py`, `backend/app/services/file_parser.py`, `backend/tests/test_partial_outline.py`

## Verification Contract

Watch the new tests fail on `c1028a9`, then run the API, Vitest, lint, type, and browser checks on the pushed head.

## Definition of Done

Each table row above has a passing test, and the existing parser tests pass unchanged.
