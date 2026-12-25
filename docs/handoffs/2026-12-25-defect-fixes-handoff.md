---
title: "folio-mapper: defect fixes handoff"
summary: "Seventeen pull requests, one per cause: ontology loading, keyword search, sessions, downloads, and exports. This file gives the merge order and what remains."
created_at: "2026-12-25"
repository: "folio-mapper"
branch: "main"
head: "e545b30"
---

# Defect fixes handoff

This file is `docs/handoffs/2026-12-25-defect-fixes-handoff.md`. There is no private companion.

## State

Nothing here is merged. Each pull request holds one cause, a test that fails on `main` at `e545b30`, and numbered decisions.

| Pull request | Defect on `main` |
|---|---|
| #107 | One browser test types before the page has claimed its session, so CI fails at random |
| #100 | During an ontology update, a concept can briefly fall under "Unknown" |
| #101 | `OWL_UPDATE_BRANCH` does not apply to the first load. Contains #100 |
| #105 | The first update check ignores the age of the cached file. Contains #101 |
| #117, replaces #99 | A keyword search compares every label in Python: 3.1 s per item, now 0.8 s |
| #118, replaces #109 | "Québec" does not find "Quebec"; soft hyphens and ligatures hide exact matches |
| #111 | A restart changes which candidates an item gets |
| #110 | Excel turns "=Contracts & Torts" into a formula and "#N/A" into an error |
| #112 | The HTML report keeps the table after the user unticks it |
| #113 | JSON holds notes and scores after the user unticks them |
| #115 | The HTML tree and interactive view hold scores after the user unticks them |
| #114 | Turtle ignores the chosen languages |
| #102 | The search box loses keyboard focus while it searches |
| #103 | The desktop app accepts a partial download when the server announces no size |
| #104 | A saved session that does not load is replaced by an empty one |
| #106 | "Copy & Open GitHub" builds links that GitHub refuses |
| #108 | Items that the model did not check cannot be sent again |

One lead was already fixed: since #50, an export during background loading skips the missing rows.

## Merge order

1. **Test first:** #107. Five branches (#117, #101, #108, #112, #114) already contain it, because CI hit that failure there.
2. **Ontology:** #100, #101, #105, in this order.
3. **Search:** #117, #118, #111. Close #99 and #109.
4. **Export:** #110, #112, #113, #114, #115.
5. **Interface and desktop:** #102, #103, #104, #106, #108.
6. **This handoff.**

In this order, every branch merges without a conflict. Use merge commits: after a plain squash of #100, #101 and #105 conflict in `backend/app/services/folio_service.py`. A squash works only if each stacked branch replays its own change alone. That gives the same files as the merge commits.

A review on 2026-12-25 found two defects. Each replacement holds the original commits plus one fix:

- **#99** dropped short labels that match as a whole, such as "EG" for "esg". #117 keeps them, at about the same speed.
- **#109** turned "Trademark™" into "TrademarkTM", which hid its matches, and joined words around a zero-width space. #118 treats both characters as a space.

A local merge of all of them passed every suite: 896 API tests (31 skipped), Vitest 61, 84, 259, and 47 for core, ui, web, and desktop, and 66 browser tests. Lint and type checks exit 0. That run answered the provider hostnames from a test stub, because the sandbox has no DNS for them.

## Constraints

- Every title ends with `[skip cd]`, so that pull requests build no preview. If a merge commit carries that text, the deployment of `main` may skip as well. Check the message before merging.
- 9 API tests need DNS for provider hostnames and fail in a sandbox without it. They pass in CI.
- Do not run two API suites at once on one machine. They share the ontology's cache file, and `test_html_export_does_not_retry_the_download_for_each_concept` counts load attempts that depend on it.

## Observed, not changed

- **Formulas without a saved result:** a workbook written by a script can hold formulas only. Their cells arrive empty, so those rows disappear without a notice.
- **Dates in Excel:** a date cell becomes "2024-01-05 00:00:00".
- **Other worksheets:** the import reads the active one and does not mention the rest.
- **Outlines indented with spaces** become a flat list, and list markers such as "1." stay in the item text. Matching hardly changes.
- **Pipe-separated files** are not split into columns.
- **Notes in Turtle and JSON-LD:** neither format has a place for them yet.

## Next step

Merge #107, then follow the order above.
