---
title: Report a Failed Desktop Backend - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Report a Failed Desktop Backend - Plan

## Goal Capsule

The desktop app starts a backend process and polls it for 60 seconds. If the process dies at once, the app shows nothing for a minute, then quits without a word. If the process dies later, the window stays open and every action fails.

## Product Contract

- R1. A backend that cannot start, or exits early, is reported within a second.
- R2. The user can try again or quit, and learns where the log file is.
- R3. A backend that dies while the app is open is reported, and a restart keeps the work on screen.
- R4. Quitting never shows a failure dialog.

## Planning Contract

### Key Technical Decisions

- KTD1. `BackendManager` records why the process ended, and `waitForReady` rejects with that reason. Rejected: a shorter timeout, which would fail slow computers.
- KTD2. A restart reuses the port and the token, because the open page holds both.
- KTD3. The app asks before it restarts. Rejected: silent restarts, which can loop.

## Implementation Units

### U1. Detect the end of the process

**Files** `apps/desktop/src/backend-manager.ts`, `apps/desktop/src/backend-manager.test.ts`

### U2. Report and recover

**Files** `apps/desktop/src/main.ts`

## Verification Contract

Run the real Electron shell with a backend that fails once, then kill the backend while the app is open. Then run every suite on the pushed head.
