---
title: "Say When a Required Branch's Search Runs or Fails - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Say When a Required Branch's Search Runs or Fails - Plan

## Problem

The server accepts 20 searches for required branches a minute. A user who pages faster reads "No candidates found" for branches that nobody has searched. The same text stands there while a slow search runs and after one fails.

## Approach

1. Wait out the limit, as the other searches do.
2. Say that the search runs, or that it failed and how to repeat it.

## Verification

- `tests/browser/required-branch-failure.spec.ts` and `packages/core/src/retry.test.ts`.
