---
title: "Keep the Unchecked Items in the Session File - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep the Unchecked Items in the Session File - Plan

## Problem

After a failed model run, the review screen says how many items the model did not check and offers to check them again. A saved session file leaves the list out, so the notice disappears after a reopen.

## Approach

1. Add an optional `unchecked_items` list to the file.
2. Keep the version number. Earlier files open without the list, and earlier versions ignore it.

## Verification

- `apps/web/src/hooks/session-file.test.ts`: a file with the list, and an older file without it.
