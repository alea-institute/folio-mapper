---
title: Export Finished Work When the Ontology Cannot Load - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Export Finished Work When the Ontology Cannot Load - Plan

## Goal Capsule

A restarted server or an offline desktop app holds the user's session but not the ontology. Every export then ends in a server error, although each selected concept already travels with the request. The same cause makes 14 API tests download the ontology.

## Product Contract

- R1. Mapped concepts export in every format without the ontology.
- R2. A request that does need the ontology gets a 503 with a sentence the app can show.
- R3. Loading the ontology for an export does not stop other requests.
- R4. No API test loads the real ontology.

## Planning Contract

### Key Technical Decisions

- KTD1. `get_folio` raises `OntologyUnavailableError`, and one handler turns it into the 503. Rejected: a `try` in each route.
- KTD2. A request for translations or related concepts fails instead of leaving blanks, because the user cannot tell a blank from a missing translation.
- KTD3. A test fixture makes the real constructor fail. Rejected: a cached ontology file in the repository, which weighs about 18 MB.

## Implementation Units

### U1. Error and handler

**Files** `backend/app/services/folio_service.py`, `backend/app/main.py`

### U2. Exports

**Files** `backend/app/services/export_scope.py`, `backend/app/routers/export.py`

### U3. Tests

**Files** `backend/tests/test_ontology_unavailable.py`, `backend/tests/conftest.py`

## Verification Contract

Watch the new tests fail on #43's head, then run every suite on the pushed head.
