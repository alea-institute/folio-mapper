---
title: "folio-mapper: second round after the walkthrough"
summary: "Eleven fixes from a 2,000-row run and from messy workbooks, one merge order, and what remains."
created_at: "2026-12-25"
repository: "folio-mapper"
branch: "main"
head: "1387488"
---

# Second round after the walkthrough

This file is `docs/handoffs/2026-12-25-second-walkthrough-handoff.md`. There is no private companion.

## State

This round started from `main` at `1387488`, tree `c211bf9`. A workbook of 2,000 rows ran from import to the saved file twice, in Chromium, with a real backend and a stub model: once on `main`, and once with all eleven pull requests. A further 19 small workbooks covered merged cells, blank rows, several sheets, hidden columns, odd spaces, duplicate labels, and other languages.

| Pull request | Fixes |
|---|---|
| #130 | "Restart" deleted the session with one click |
| #131 | A label that looks like markup could leave the report's Interactive view empty |
| #132 | A concept chosen by hand had the confidence 0 in exports |
| #133 | Only the JSON file said that an item was skipped |
| #134 | The Interactive view did not list a mapped branch |
| #135 | A workbook with several sheets gave no choice of sheet |
| #136 | Hidden columns could supply the items |
| #137 | A title above the table, and the header row below it, became items |
| #138 | Items in Chinese, Japanese, Hindi, or Hebrew found nothing |
| #139 | Each background save held the page, longer with each row |
| #140 | The model phase showed no count |

## 2,000-row run

| | `main` | All eleven |
|---|---|---|
| Keyword search | 561 s | 470 s |
| Whole run, with a reload and an outage | 1,066 s | 988 s |
| Longest pause during the keyword search | 2,083 ms | 68 ms |
| Longest pause in the model phase | 1,640 ms | 213 ms |

- The run on `main` shared the sandbox with more work, so the times are a rough guide. No pull request aims at the speed of the search. With equal conditions and a finished list, the pause after one edit fell from about 200 ms to under 50 ms.
- The time of one request stays about the same from the first row to the last. Only the background save grew with the list, and #139 fixes that.
- An earlier run reloaded the page in the keyword search, and these two reloaded it in the model phase. All finished rows stayed, and the app offered to continue.
- After a model outage, "Check again" checked only the rows that were missing.
- The saved file held all 2,000 rows.
- The app has no Pause button. Closing the page works as one.

## Merge order

Merge in number order. #133 needs #132. #136 needs #135, and #137 needs #136. The others start from `main`. All eleven merge without a conflict in number order and in reverse, and both give tree `73221d9`.

All eleven together pass: API 916 with 9 known failures that need DNS, Vitest 63, 87, 269, and 47, and browser 74.

## Open items

For the owner:

1. "Delete" in the list of saved sessions also works with one click.
2. A formula in a CSV cell stays as it is. That decision is still open.
3. Rows hidden by a filter stay in the list, on purpose. A note could say so.

For later work:

1. The app lists fuzzy hits with the score 0. "Strafrecht" shows "Juvenile Law" with 0.
2. Three merged columns read as three levels, so a column of names becomes the lowest level. The column choice corrects it.
3. Indentation that Excel stores as a cell format is lost, so such an outline becomes a flat list.
4. A one-column list with a header imports the header as an item.
5. Russian and Arabic items find nothing, because FOLIO has no labels in those languages.
6. The rule in #138 could move to the `folio-resolve` library.

## Next step

Review and merge #130 to #140.
