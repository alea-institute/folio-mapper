---
title: Bound Candidate Search Cost - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Bound Candidate Search Cost - Plan

## Goal Capsule

A list of several thousand rows must not exhaust the server's memory, and a search must not freeze every other request.

## Product Contract

### Problem Frame

Measured on `main` at `21290e3` against the live ontology (18,326 classes, 79,804 labels):

- The ontology library caches every fuzzy search forever. Each key holds the full label list, so each distinct query keeps about 627 KB. Ten ordinary items keep 143 MB; a thousand need more than most machines have.
- An item takes 3 to 7 seconds, and 93% of that is one fuzzy scan that normalizes every label again for each query.
- The scan runs on the event loop, so the server answers nothing else until all items in the request finish.

### Requirements

- R1. Search results equal the library's: same classes, scores, and order.
- R2. Memory stays bounded however many different rows arrive.
- R3. Other requests get answers while a search runs.
- R4. An item costs less time than before.

## Planning Contract

### Key Technical Decisions

- KTD1. Subclass the library's `FOLIO` and override its two fuzzy searches. Every caller, and every test double, keeps its interface. Rejected: a search function that each caller must adopt, which the next caller would forget. Covers R1.
- KTD2. Keep the 2,048 most recent queries by position and score. Rejected: no cache, because rows share words such as "agreement". Covers R2.
- KTD3. Score the labels that share a word with the query first, then use their lowest score as the cutoff for the full scan. The full scan still runs, so nothing is missed. Rejected: searching only labels that share a word, which changes results; and `rapidfuzz.process.cdist`, which is faster but adds `numpy` to the core install. Covers R1 and R4.
- KTD4. Run searches in worker threads. Rejected: worker processes, which would each load the ontology. Covers R3.

### Scope Boundaries

Ranking rules, thresholds, and embedding search stay as they are.

## Implementation Units

### U1. Indexed ontology

**Files** `backend/app/services/folio_search.py`, `backend/app/services/folio_service.py`, `backend/app/services/owl_update_service.py`, `backend/tests/test_folio_search.py`

### U2. Threads

**Files** `backend/app/services/folio_service.py`, `backend/app/services/pipeline/mandatory_fallback.py`

## Verification Contract

Compare both searches with the library on made-up labels, including more ties than a query returns, and on the live ontology. Compare whole responses under a fixed hash seed. Measure time and memory before and after. Then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

Results match, memory stays bounded, and the existing search tests pass unchanged. One update test patches the new class instead of the library's.
