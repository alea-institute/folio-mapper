---
title: Keep Desktop Sessions Between Launches - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Keep Desktop Sessions Between Launches - Plan

## Goal Capsule

The desktop app picks a random port at each launch. The browser engine stores sessions per address, and the port is part of the address, so each launch opens an empty app. Every desktop user loses every session on quitting.

## Product Contract

- R1. A session saved in one launch opens in the next.
- R2. A second launch shows the running window instead of a second app.
- R3. After a crash, the next launch still finds the sessions.
- R4. If another program holds the port, the user learns why the sessions are missing and can quit.

## Planning Contract

### Key Technical Decisions

- KTD1. The first launch picks a port, stores it in the app's data folder, and later launches reuse it. Rejected: a custom `app://` address with a proxy to the backend, which is sturdier but rewrites how every request and upload travels.
- KTD2. The search starts at 28473, below the ranges that operating systems hand to outgoing connections.
- KTD3. When the port is taken, the app borrows another for one launch and keeps the stored one. Rejected: moving to the new port, which would hide the sessions for good.
- KTD4. The backend watches its parent process and exits with it. Rejected: a pipe on stdin, because on Windows a thread that waits on stdin can block library loading.

### Scope Boundaries

Sessions saved by earlier versions stay under their old random ports. Recovering them is separate work.

## Implementation Units

### U1. Port and single instance

**Files** `apps/desktop/src/app-port.ts`, `apps/desktop/src/app-port.test.ts`, `apps/desktop/src/main.ts`

### U2. Backend lifetime

**Files** `backend/run_desktop.py`, `backend/tests/test_run_desktop.py`, `apps/desktop/src/backend-manager.ts`

### U3. Test runner

**Files** `apps/desktop/package.json`, `apps/desktop/tsconfig.test.json`, `package.json`, `pnpm-lock.yaml`

## Verification Contract

Run the real Electron shell with the real backend: two launches, a second instance, a killed app, and a taken port. Then run every suite on the pushed head.
