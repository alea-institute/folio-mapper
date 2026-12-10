---
title: Preserve the last usable Mapper prices
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Preserve the last usable Mapper prices

## Goal Capsule

**Objective.** FOLIO Mapper can still show the last usable model cost estimates when a pricing refresh fails.

**Means.** Validate each fetched catalog and publish prices and timestamp only after finding a usable model (KTD1).

## Product Contract

### Summary

After cache expiry, keep the previous prices and timestamp until a refresh supplies usable data.

### Problem Frame

`backend/app/services/pricing_service.py` calls `raw.items()` on unchecked JSON, can admit non-finite token prices, and stamps empty refreshes as fresh. The service on GitHub `main` still has these behaviors.

### Requirements

- R1. Validate the top-level catalog before iterating its rows.
- R2. Keep usable rows from a mixed catalog. Accept finite, nonnegative input and output rates, including zero for both.
- R3. Preserve the last usable map and original timestamp after a failed or wholly unusable refresh.
- R4. Reuse a warm cache and replace the map and timestamp after a successful refresh at expiry.

## Planning Contract

### Key Technical Decisions

- KTD1. Require a JSON object and validate rates individually before calculating the per-node estimate. Preserve float-convertible numeric strings and reject booleans, conversion overflow, and non-finite totals. Keep the existing provider aliases and token weights. Commit the parsed map and timestamp only when the map contains at least one model.

### High-Level Technical Design

The existing fetch path can follow this sequence. Reuse warm cache → fetch and decode expired catalog → check object shape and filter rows → publish a usable snapshot or return the previous snapshot.

## Implementation Units

### U1. Establish pricing refresh coverage

- **Requirements** R1–R4.
- **Files** `backend/tests/test_pricing_service.py`.
- **Approach** Exercise `fetch_pricing` with an async HTTP client double, an isolated cache, and a controlled clock.
- **Execution note** Run the new tests against the current service first and capture the regressions.
- **Test scenarios** A second call before TTL makes no request. At expiry, a non-object body, decode or HTTP error, empty object, or wholly malformed catalog returns the prior map and timestamp. A cold unusable fetch returns an empty map and timestamp zero. A later refresh at expiry keeps usable paid and free models, skips malformed, negative, non-finite and overflowing rows, replaces the old map, and advances the timestamp.

### U2. Validate before refreshing the snapshot

- **Requirements** R1–R4.
- **Files** `backend/app/services/pricing_service.py` and `backend/tests/test_pricing_service.py`.
- **Depends on** U1.
- **Approach** Apply KTD1 in the existing fetch path. Use the service tests to verify both preserving and replacing the snapshot.
- **Verification** The U1 cases pass through `fetch_pricing`.

## Verification Contract

Run the focused pytest command and the README's full pytest, Vitest, ESLint, and TypeScript gates with the installed offline dependencies before each commit. Compare failures against the original worktree base. Record the browser gate for the host orchestrator.

## Definition of Done

The service tests pass, available repository gates have recorded results, and the worker report identifies the local commits and outstanding host checks.
