---
title: "folio-mapper: third round after the walkthrough"
summary: "Ten fixes for lost work, one-click deletion, lists, and a review by keyboard or phone, with one merge order."
created_at: "2026-12-26"
repository: "folio-mapper"
branch: "main"
head: "ef72575"
---

# Third round after the walkthrough

This file is `docs/handoffs/2026-12-26-third-walkthrough-handoff.md`. There is no private companion.

## State

This round started from `main` at `ef72575`, tree `3a96e84`. Every pull request has a test that fails without its fix.

| Pull request | Fixes |
|---|---|
| #146 | A killed browser lost the whole session soon after an import |
| #147 | The storage warning stayed after space returned |
| #148 | "Delete" in the session list, and "Start Over" after a failed search, deleted with one click |
| #149 | A one-column list imported its header, with no way to leave it out |
| #150 | Indentation that Excel stores as a cell format was lost |
| #151 | The app listed concepts with the score 0 |
| #152 | Only the S key could skip an item, and nothing took a skip back |
| #153 | The next item opened where the last one was scrolled to |
| #154 | The keyboard could not reach "Resume Session" |
| #155 | A finished list with a skipped item never reached 100% |

## Why a killed browser lost the session

The app saved in time. Chromium keeps `localStorage` in memory, and after a burst of saves it writes to disk up to a minute or more later. IndexedDB reaches the disk at once, so #146 keeps a copy there and restores it at the next start.

| Edit after import | Kill after edit | `main` | #146 |
|---|---|---|---|
| 2 s | 9 s | session lost | all kept |
| 15 s | 6 s | session lost | all kept |
| 2 s | 1.5 s | not run | all kept |
| 2 s | 0.3 s | not run | session kept, edit lost |

## One task from start to finish

A workbook with a header and 12 rows went through import, ten mapped items, two skipped, an Excel export, a saved file, and a reopened session. It ran by keyboard alone at desktop size, and by touch at 390 by 844 pixels, with a real backend and no model. #152 to #155 fix what got in the way. With all ten pull requests, both runs finish. The workbook from the touch run holds ten completed items and two skipped ones.

## Merge order

Merge #146, #147, #148, #149, #150, #151, #152, #153, #154, and #155, with merge commits. #147 needs #146. The others start from `main`. This order and its reverse merge without a conflict and give tree `6f8191e`.

All ten together pass: API 923 (9 more fail without DNS, as on `main`), Vitest 63, 89, 277, and 47, and browser 86.

## Review of #157 to #168

A second session wrote #157 to #168, and `2026-12-26-fresh-eyes-review-handoff.md` in #169 describes them. This session read each one, and confirmed that each test fails without its fix. One needed a replacement:

| Replaced | By | Why |
|---|---|---|
| #166 | #170 | With #164, a required branch lost its answer when the user searched the same list again |

Merge #146 to #156, then #157, #158, #159, #160, #162, #163, #164, #165, #170, #167, #168, and #169. Close #161, which #152 covers, and #166. Do not ship #164 without #170.

## Open items

1. A misspelling such as "Patnet" finds nothing after #151. It used to show 28 concepts with the score 0, and "Patent Law" was number 12. A better search for typing errors is a separate change.
2. Sessions saved before #151 keep their concepts with the score 0.
3. The list of saved sessions counts completed items only in its percentage, and names the skipped ones beside it.
4. Screen readers do not hear that the next item opened.
5. Small checkboxes stay small on a phone. A tap on the name works too.
6. "Delete" for a downloaded model works with one click. A new download brings the model back.
7. From the second round: Russian and Arabic items find nothing, and three merged columns read as three levels.

The escaping of formulas in CSV files, and the security items of the desktop app, wait for the owner.

## Next step

Merge in the order that the review section gives.
