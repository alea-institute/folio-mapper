---
title: "Save an Open Session in Full After Another Tab Deletes It - Plan"
type: fix
date: 2026-12-26
depth: lightweight
---

# Save an Open Session in Full After Another Tab Deletes It - Plan

## Problem

A session saves in two parts, the input and the results, and each part saves only when it changes. Tab A shows a session, and the user deletes it from the list in tab B. The user works on in tab A, which saves the results alone. The list names the session again, with its count of items, but its input is gone. After a reload, tab A shows an empty start screen.

The same happens when the app drops the session to free space while a tab has it open.

## Approach

1. After each save, save the session's other part too if the browser no longer holds it.
2. Leave a deleted session alone until the user changes something in the open tab.

## Verification

- `apps/web/src/hooks/session-persistence.test.ts`.
- Two tabs in Chromium: delete in one, press Next in the other, then reload.
