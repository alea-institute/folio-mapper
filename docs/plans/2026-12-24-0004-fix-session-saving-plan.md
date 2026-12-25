---
title: Save Every Session - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Save Every Session - Plan

## Goal Capsule

A user who closes or reloads a tab must find the same work there again. When the browser cannot save, the app must say so.

## Product Contract

### Problem Frame

On `main` at `21290e3`, autosave loses work in several ways.

- A new user's first tab saves under a key that every first tab shares. Two tabs overwrite each other, and the session never reaches the picker.
- Closing or reloading a tab drops the last five seconds of work. While background results keep arriving, each one restarts the wait, so nothing saves at all.
- Real results take about 138 KB per item, so a session of about 35 items fills the browser's storage. Saving then stops, and only the console says so.
- Each ordinary new tab copies the last session. After five tabs the copies push every other session out of the list and delete it.
- Resuming a session that has no results keeps the previous session's results on screen.
- "Start Over" leaves an empty entry in the picker.

### Requirements

- R1. Every tab that holds work saves under its own identity and appears in the picker.
- R2. A change reaches storage within five seconds, and at once when the page hides or closes.
- R3. A session stores each concept once. Sessions in the earlier format still load.
- R4. A visible message says when the browser cannot save, and offers a download. It disappears after the next successful save.
- R5. Unchanged copies leave storage before any other session does.

## Planning Contract

### Key Technical Decisions

- KTD1. The boot step gives a first-time tab its own identity and moves any work it finds under the shared key. Rejected: assigning the identity at module load, which would remove the auto-resume decision. Covers R1.
- KTD2. Save at a fixed interval and on `pagehide` or when the page hides. Rejected: `beforeunload`, which an earlier decision excludes and which mobile browsers skip. Covers R2.
- KTD3. Replace repeated concepts with references when saving. Rejected: IndexedDB, which has room for thousands of rows but cannot finish a write while the page closes, and which needs a new registry design. Covers R3.
- KTD4. Record what a resumed session was copied from. An unchanged source is redundant, so it goes first. Rejected: detecting closed tabs with Web Locks, because browsers release the locks of sleeping tabs. Covers R5.
- KTD5. Move a session when there is no room to copy it. Rejected: failing to open it. Covers R1.

### Scope Boundaries

Sessions of several hundred distinct items can still fill storage; the message covers them. A move to IndexedDB is separate work.

## Implementation Units

### U1. Storage adapter

**Files** `apps/web/src/store/session-storage.ts`, `apps/web/src/store/mapping-store.ts`, `apps/web/src/store/input-store.ts`

### U2. Identity, resume, and eviction

**Files** `apps/web/src/hooks/useSession.ts`, `apps/web/src/store/session-registry.ts`

### U3. Message

**Files** `apps/web/src/App.tsx`

### Tests

`apps/web/src/hooks/session-persistence.test.ts` boots several tabs over one shared storage.

## Verification Contract

Add each regression first and watch it fail on `main`. Then run the API, Vitest, and browser suites on the pushed head, and inspect the message at desktop and phone widths.

## Definition of Done

The regressions pass, and the existing identity, registry, and session tests pass unchanged.
