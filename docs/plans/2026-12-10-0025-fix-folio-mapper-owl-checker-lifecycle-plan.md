---
title: Keep one FOLIO Mapper ontology update schedule - Plan
date: 2026-12-10
type: fix
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Keep one FOLIO Mapper ontology update schedule - Plan

## Goal Capsule

Keep one periodic ontology checker per backend process and let API callers request an independent, asynchronous check.

## Product Contract

### Summary

Let the lifespan own the delayed first check and each periodic successor. Keep manual checks and force updates available through the existing API.

### Problem Frame

The startup callback and every manual check can start separate timer chains. Shutdown can miss the pending startup callback or race with a check that is about to schedule another timer.

### Requirements

- R1. Repeated starts keep one schedule, using the existing startup delay, interval and disabled setting.
- R2. A manual check runs once and leaves the schedule alone. The check and force endpoints retain their status responses and ontology counters.
- R3. Shutdown cancels the pending timer, and callbacks from the stopped schedule cannot rearm it, even after restart.

## Planning Contract

- KTD1. Use the owned timer's identity and a lifecycle lock to authorize scheduling. Keep the existing update lock for check and update work so shutdown can detach the timer while a check runs.
- KTD2. When startup captures the loaded ontology counters, publish concept, label and branch counts together.

### High-Level Technical Design

A start reserves and arms one timer. The timer owns its slot through the check and hands the slot to its successor on completion. Stop clears the slot and cancels its former timer. A stale callback sees that it has lost ownership. Manual and force requests share the update lock with the periodic check.

## Implementation Units

### U1. Fix OWL timer ownership

Covers R1, R2 and R3 using KTD1 and KTD2. Change `backend/app/services/owl_update_service.py` and add `backend/tests/test_owl_update_lifecycle.py`. Follow the timer identity pattern in `backend/app/services/llm/model_refresh_service.py`.

Execution note. Add and run the regression tests before editing the service. Use fake timers, stub ontology and update work, and coordinate in-flight callbacks with events.

Test scenarios. Start twice with either first-check setting, mix manual calls with a periodic tick, cancel a pending startup timer, and stop or restart during an active check. Check the initial counters and the status returned by manual and forced updates.

## Verification Contract

Run the scoped pytest selection from the task with the installed backend interpreter. Before each commit run the documented backend suite, frontend suite, lint and typecheck as the offline environment permits. Compare failures against the assigned base and record the browser command for the host.

## Definition of Done

The lifecycle tests pass through the public service calls, the report records the documented gates and any base failures, and the plan and fix are committed locally.
