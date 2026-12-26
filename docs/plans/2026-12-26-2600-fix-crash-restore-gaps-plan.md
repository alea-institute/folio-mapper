---
title: "Finish Every Restore After a Crash - Plan"
type: fix
date: 2026-12-26
depth: lightweight
---

# Finish Every Restore After a Crash - Plan

## Problem

The backup brings lost sessions back at the next start. Two starts lose work instead.

1. The backup takes more than a second to open, as on a slow disk after a restart. The app starts without the restore and never backs up again in that tab. The user works on, and the next reload restores the old state and deletes the new work.
2. A session has shrunk since localStorage last reached the disk, and another one has grown. The restore writes the grown one first and runs out of room. It stops halfway. The next backup then deletes the missing session from the backup too.

## Approach

1. Wait three seconds before the app starts without the restore.
2. Let a slow restore finish behind the running app. It keeps each session that the app has changed since it started, and brings back the rest.
3. Remove every outdated session before the restore writes any.
4. Run no backup before the restore ends.

## Verification

- `tests/browser/crash-recovery.spec.ts`: a slow restore, and a restore that needs the room of a session that has shrunk.
- A real Chromium, killed with SIGKILL, with a backup that opens slowly.
