---
title: "folio-mapper: fresh-eyes review of the merged code"
summary: "Twelve defects between selection, saved session, and export, with their fixes, one merge order, and what remains."
created_at: "2026-12-26"
repository: "folio-mapper"
branch: "main"
head: "ef72575"
---

# Fresh-eyes review of the merged code

This file is `docs/handoffs/2026-12-26-fresh-eyes-review-handoff.md`. There is no private companion.

## State

This review started from `main` at `ef72575`. It built 200 random sessions from real search results, with ticks, skips, notes, searches, and branch settings. It compared the screen, the autosave, the saved file, an older file, and all seven exports, record by record. It then ran a list of 40 items through random delays, rate limits, server errors, and lost connections.

| Pull request | Fixes |
|---|---|
| #157 | A mapped branch was exported, but not shown, so nobody could untick it |
| #158 | Of two siblings with one label, the screen and the HTML report showed one |
| #159 | A concept with several parents could sit in two branches and export twice |
| #160 | The exports held concepts from a branch that the user had excluded |
| #161 | A skipped item stayed skipped after the user mapped it. #152 holds the same fix |
| #162 | "Accept all defaults" removed default selections |
| #163 | A saved session file lost the list of items that the model did not check |
| #164 | A late search answer landed in the next list |
| #165 | The first search said that it had failed while it ran |
| #166 | A required branch said "No candidates found" when its search was refused, slow, or failed |
| #167 | A late list replaced the session that the user had opened meanwhile |
| #168 | Turtle and JSON-LD could not tell a selected concept from a related one |

## Merge order

Merge #146 to #156 first, in the order that `2026-12-26-third-walkthrough-handoff.md` in #156 gives. Then merge #157, #158, #159, #160, #162, #163, #164, #165, #166, #167, and #168, with merge commits. #158 needs #157, #160 needs #159, and #166 needs #164. Close #161 once #152 is in. This order gives tree `cf401d6` without a conflict.

That tree passes: API 938 with a DNS stub, Vitest 66, 96, 289, and 47, and browser 90.

Without #146 to #156, all twelve merge on `main` and give tree `9265383`.

## Open items

For the owner:

1. The search returns a branch itself as a match. "Service" scores 91 for "Bankruptcy", "Tax", and "Immigration", so the app ticks it.
2. "Accept all defaults" adds every visible concept, not only the ticked ones. "Condominium Law" goes from 0 to 58 concepts.
3. #160 takes the concepts of an excluded branch out of the exports. The other choice would show them on screen again.

For later work:

1. Two concepts with one label look alike in the lists. The detail panel tells them apart.
2. The app has no undo.
3. Turtle and JSON-LD hold no scores, notes, or pending items.

## Next step

Merge in the order above, then this file.
