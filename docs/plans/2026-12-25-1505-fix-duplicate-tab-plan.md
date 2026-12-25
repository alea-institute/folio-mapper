---
title: Give a Duplicated Tab Its Own Session - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Give a Duplicated Tab Its Own Session - Plan

## Goal Capsule

"Duplicate tab" copies `sessionStorage`, and with it the tab's session identity. Both tabs then save under the same keys, and the last one to save deletes the other's work.

## Product Contract

- R1. A duplicated tab starts with the original's saved session and saves to its own copy.
- R2. A reload, a restored tab, and a resumed session keep their identity.
- R3. The original's data never moves or changes.

## Planning Contract

### Key Technical Decisions

- KTD1. Each tab holds a Web Lock named after its session for as long as it is open. #46 rejected these locks for detecting *closed* tabs, because sleeping tabs lose them. Here a lost lock only means that a duplicate goes unnoticed, as today.
- KTD2. A tab waits up to half a second for the lock, because a reloading page frees it late. Rejected: a broadcast message between tabs, which a busy or sleeping tab answers late or never.
- KTD3. The copy is marked with `copiedFrom`, as a resumed session is, so an unchanged copy gives way first when the list is full.

## Implementation Units

### U1. Claim and copy

**Files** `apps/web/src/store/session-claim.ts`, `apps/web/src/hooks/useSession.ts`, `apps/web/src/store/session-claim.test.ts`, `tests/browser/duplicate-tab.spec.ts`

## Verification Contract

Watch the browser test fail on #46's head, then run every suite on the pushed head.
