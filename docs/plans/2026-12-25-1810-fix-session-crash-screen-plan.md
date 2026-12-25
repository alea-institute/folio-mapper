---
title: Survive a Damaged Session - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Survive a Damaged Session - Plan

## Goal Capsule

A session file with a damaged part passes the check, crashes the app while it renders, and leaves a blank page. The app saves the damaged state and reopens it at each start, so the page stays blank after every reload.

## Product Contract

- R1. A file that no screen can show is rejected, and the current work stays.
- R2. Every file that loads today and renders still loads, including older versions.
- R3. After any crash while rendering, the page offers a new session and deletes nothing.

## Planning Contract

### Key Technical Decisions

- KTD1. `validateSession` checks the nested lists that every screen reads, and nothing more. Rejected: a full schema, which would refuse older files that work.
- KTD2. A crash screen wraps the app. Rejected: clearing the damaged session, which deletes the user's work.

## Implementation Units

### U1. Check the file

**Files** `packages/core/src/session/index.ts`, `packages/core/src/session/session.test.ts`

### U2. Crash screen

**Files** `apps/web/src/components/CrashScreen.tsx`, `apps/web/src/main.tsx`, `tests/browser/damaged-session.spec.ts`, `tests/browser/fixtures/offline-api.ts`

## Verification Contract

Load damaged and older files in a browser, and look at the crash screen at desktop and phone widths. Then run every suite on the pushed head.
