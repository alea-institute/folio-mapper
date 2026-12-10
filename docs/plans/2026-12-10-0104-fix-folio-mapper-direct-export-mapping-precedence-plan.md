---
title: Preserve direct selections in related exports - Plan
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Preserve direct selections in related exports - Plan

## Goal Capsule

Users can select a parent and child in the same row and see both labeled as direct mappings in their export. Deliver local commits and verification to the host orchestrator. Stop if upstream already meets the goal.

## Product Contract

### Summary

Resolve direct selections before deduplicating relatives in the mapped-plus-related export.

### Problem Frame

The scope expander uses one set for selections and inferred relatives. A related entry can claim the IRI of a later selection, leaving the exported entry with inferred mapping fields and zero confidence.

### Requirements

- R1. Export each selected IRI once per row with its original score, direct relationship, mapped flag, and mapping source text in either selection order.
- R2. Keep unselected children and ancestors with their inferred fields. Deduplicate shared ancestors and keep output order deterministic.
- R3. Preserve source concept metadata when enrichment is unavailable. Support reusing the same request with different scopes without mutating its input concepts.
- R4. Preserve the direct and inferred mapping fields in the serialized CSV.

## Planning Contract

### Key Technical Decisions

- KTD1. Resolve unique selections in input order before appending inferred entries. Preserve child-before-ancestor traversal for each selection. Track ancestor visits independently of emitted IRIs so a direct or previously emitted node cannot mask its ancestors.
- KTD2. Share the direct enrichment and fallback between mapped-only and mapped-plus-related. Copy the supplied concept when adding fallback fields so both scopes leave the request's concepts intact.

## Implementation Units

### U1. Preserve selection precedence and request reuse

**Requirements** — R1–R4.

**Files** — `backend/app/services/export_scope.py` and `backend/tests/test_export.py`.

**Approach** — Apply KTD1 and KTD2 at the scope expansion boundary. Use the existing FOLIO doubles and the real CSV exporter to check the user-visible result without application startup.

**Execution note** — Run the regression tests against the current implementation before editing the service.

**Test scenarios**

- Select a parent and child in both orders. Verify direct fields and scores, deterministic CSV order, and retained inferred ancestor, sibling, and grandchild rows.
- Select two siblings with a shared ancestor. Verify the ancestor appears once with inferred fields.
- Export selections with missing or failed ontology metadata under both scopes using the same request. Verify each fallback retains its supplied metadata and neither expansion mutates the original concepts.

**Verification** — The focused scope tests reproduce the regression before the fix and pass afterward.

## Verification Contract

Run the export scope selection in `backend/tests/test_export.py` and the README gates for backend, frontend, lint, and type checking with the installed tooling. Compare any gate failures with the branch base. Record browser verification for the host orchestrator.

## Definition of Done

The plan, regression tests, and fix are committed locally. The worker report records test counts, exit statuses, baseline comparisons, and pending host checks. Remove any temporary dependency links.
