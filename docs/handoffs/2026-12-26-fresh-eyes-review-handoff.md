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
| #170 | A required branch said "No candidates found" when its search was refused, slow, or failed. #170 replaces #166, and corrects a regression in #164 |
| #167 | A late list replaced the session that the user had opened meanwhile |
| #168 | Turtle and JSON-LD could not tell a selected concept from a related one |

## Review of #146 to #155

This session then read each of the ten, ran the full suites on each one alone, and confirmed that each test fails without its fix. #147, #148, #149, #151, #152, #153, #154, and #155 hold. Two needed a replacement, and two older defects came up:

| Pull request | Fixes |
|---|---|
| #171, for #146 | A backup that opened slowly was skipped, and the next reload deleted the new work. A restore could run out of room halfway |
| #173, for #150 | A two-column list without column names lost its first parent and all levels |
| #172 | A list typed after the first autosave was gone once its tab closed |
| #174 | A session deleted from another tab came back without its input |

## Merge order

Merge #171, #147, #174, #172, #148, #149, #173, #151, #152, #153, #154, #155, #156, #157, #158, #159, #160, #162, #163, #164, #165, #170, #167, and #168, with merge commits. Then merge this file. #171 contains #146, and #173 contains #150. Close #161, which #152 covers, and #166, which #170 replaces. Do not ship #164 without #170, or #146 without #171.

This order gives tree `c448330` before this file, without a conflict.

## Open items

For the owner:

1. The search returns a branch itself as a match. "Service" scores 91 for "Bankruptcy", "Tax", and "Immigration", so the app ticks it.
2. "Accept all defaults" adds every visible concept, not only the ticked ones. "Condominium Law" goes from 0 to 58 concepts.
3. #160 takes the concepts of an excluded branch out of the exports. The other choice would show them on screen again.

For later work:

1. Two concepts with one label look alike in the lists. The detail panel tells them apart.
2. The app has no undo.
3. Turtle and JSON-LD hold no scores, notes, or pending items.
4. A one-column list with a heading above indented items reads the heading as the top level. The user can only ignore the indentation.

## Next step

Merge in the order above, then this file.
