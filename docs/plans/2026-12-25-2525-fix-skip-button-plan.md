---
title: "Give Skip a Button - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Give Skip a Button - Plan

## Problem

Only the S key skips an item, so a phone cannot skip. Nothing shows that an item is skipped, and nothing takes the skip back: an item that gets a concept later still exports as "Skipped".

## Approach

1. Add "Skip" beside "Next". The toolbar already receives the action, and never used it.
2. On a skipped item the button reads "Skipped", and a click takes the skip back.
3. Choosing a concept for a skipped item takes the skip back too.

## Verification

- `tests/browser/skip-button.spec.ts`: skip and undo at phone width, with every button on the screen.
- `apps/web/src/store/mapping-store.test.ts`: both ways to take a skip back.
