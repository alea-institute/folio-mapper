---
title: "Keep the Session That Opens While a List Is Being Read - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep the Session That Opens While a List Is Being Read - Plan

## Problem

Reading a file or a text takes a while, and the user can open a saved session meanwhile. The late answer takes the place of the session's list, and the next save mixes the two. Generated sample data does the same to the session's text.

## Approach

1. Count the inputs that take each other's place. An answer counts only while its own input is open.
2. Of two uploads, the later one wins.

## Verification

- `apps/web/src/hooks/useFileUpload.test.ts` and `tests/browser/late-parse.spec.ts`.
