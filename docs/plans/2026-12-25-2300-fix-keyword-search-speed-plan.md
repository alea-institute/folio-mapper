---
title: Skip Labels That Cannot Match - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Skip Labels That Cannot Match - Plan

## Goal Capsule

One keyword search takes 2 to 6 seconds per item. A profile puts over 80 percent of that time in one step: comparing each search term with all 79,804 labels and 15,402 definitions. One item runs that comparison 20 to 60 times.

## Product Contract

- R1. An item takes a second or less on the machine that took 2 to 6 seconds.
- R2. The candidates, their scores, and their order stay the same.

## Planning Contract

### Key Technical Decisions

- KTD1. Skip a text that shares too few pairs of neighbouring letters with the query to reach the known minimum score. The count is a bound, not a guess, so no result can go missing. Rejected: fewer search terms, which changes results. Rejected: more threads, which do not help on a server with one core.
- KTD2. For a word that few labels contain, take the minimum score from the labels that share the most pairs. Those words had no minimum, so each one cost a full comparison.
- KTD3. Count with `numpy`, now a core dependency. Rejected: plain Python, which takes about as long as the comparison it replaces.

## Implementation Units

### U1. Filter

**Files** `backend/app/services/folio_search.py`, `backend/pyproject.toml`, `backend/uv.lock`

### U2. Proof

**Files** `backend/tests/test_folio_search.py`

## Verification Contract

Compare filtered and full searches on random, misspelled, and reordered texts, with the test ontology and with the real one. Time the same items before and after.
