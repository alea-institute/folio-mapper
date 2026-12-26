---
title: "Clear the Storage Warning Once a Save Fits - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Clear the Storage Warning Once a Save Fits - Plan

## Problem

A session saves in two parts, the list and the mappings. When one did not fit, the app tried that part again only after the user changed it. Space could return and the other part could save, but the warning stayed, and so did the gap in the saved session.

## Approach

1. Try a failed part again after any successful save, and after the user deletes a session.
2. Otherwise try every 15 s, because another tab can make room.
3. An edit does not wait for that: it saves after the normal delay.

## Verification

- `apps/web/src/hooks/session-persistence.test.ts`: room returns with a save of the other part, and with no change at all.
