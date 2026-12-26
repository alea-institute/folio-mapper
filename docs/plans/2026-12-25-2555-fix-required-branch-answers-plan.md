---
title: "Keep the Answer for a Required Branch When the Same List Is Searched Again - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep the Answer for a Required Branch When the Same List Is Searched Again - Plan

## Problem

The app drops a late answer once another search replaces the list (#164). A user who goes back with "Edit" and continues with the same list also replaces it. The app remembers that it asked for the branch, so it does not ask again, and then drops the only answer. The branch stays empty and says "No candidates found".

## Approach

1. Compare the text of the row instead of the list. The answer is about that text.
2. Leave the manual search as #164 made it: its result belongs to one visit.

## Verification

- `tests/browser/required-branch-same-list.spec.ts` passes on `main`, fails with #164 and #166, and passes with this change.
- `apps/web/src/hooks/useMapping.test.ts`: an answer for another list is still dropped.
