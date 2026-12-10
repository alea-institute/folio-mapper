---
title: Own one model refresh schedule
date: 2026-12-10
type: fix
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

## Goal Capsule

Keep one periodic provider model refresh schedule per backend process and coalesce overlapping refresh requests. Implement in the assigned worktree and deliver local commits with verification for the host orchestrator.

## Product Contract

### Requirements

- R1. Startup owns a single timer, including the optional 15-second first tick. Repeated startup calls keep the existing schedule.
- R2. Shutdown cancels the owned timer. A stale callback cannot start a sweep or rearm the timer, and a refresh already running cannot rearm an old schedule after shutdown or restart.
- R3. Manual refresh runs asynchronously once when idle. While a sweep is scheduled for immediate execution or running, overlapping requests create no additional sweep. An occupied periodic tick keeps the periodic schedule going.
- R4. Account-specific model catalogs take precedence, and a failed account refresh retains the last successful list. Preserve the existing refresh settings and endpoint response.

## Planning Contract

On local `origin/main` at `0e7a7120`, `backend/app/services/llm/model_refresh_service.py` keeps the startup timer in a local variable and dispatches manual refreshes through the periodic callback.

- KTD1. Use the currently owned timer's identity to authorize its callback and its successor. Guard timer ownership, shutdown, and sweep reservation with the same short lock. Provider calls run outside that lock.

### High-Level Technical Design

Periodic flow: stopped → timer armed → tick accepted → successor armed. Shutdown clears the timer reference from either active stage. A callback checks ownership at entry and again before arming its successor.

Sweep flow: idle → reserved or running → finished. A manual request claims the sweep before launching its thread. A periodic tick that finds the sweep occupied schedules its successor without waiting for it.

## Implementation Units

### U1. Capture the reported lifecycle defects

**Execution note** — Add `backend/tests/test_model_refresh_lifecycle.py` and run it before editing production code.

Use deterministic timer and thread doubles and stubbed providers. Cover duplicate startup at both configured delays, a standalone manual refresh, repeated manual requests before and during a sweep, a tick during a manual sweep, shutdown before the first tick, stale callbacks after restart, and restart while a tick is completing. Verify account priority and last-good behavior through a stubbed provider and aggregator.

### U2. Implement timer ownership and sweep admission

Update `backend/app/services/llm/model_refresh_service.py` for R1–R4 and KTD1. Share the existing cache update between periodic and manual entry points. Only an owned periodic callback can schedule a successor.

## Verification Contract

Run the new lifecycle file plus the two existing thread-free tests named in the task. Run the repository's documented pytest, frontend test, lint, and typecheck commands offline before each commit. Compare failures with the clean starting commit. Record Playwright as a host gate because this sandbox cannot launch Chromium.

## Definition of Done

The focused regressions fail against the original lifecycle and pass with the fix. Local commits contain the plan, implementation, and tests, and the untracked worker report records exact gate results and any host follow-up.
