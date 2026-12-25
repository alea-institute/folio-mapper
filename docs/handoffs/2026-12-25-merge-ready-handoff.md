---
title: "folio-mapper: merge-ready handoff"
summary: "Eleven corrective pull requests replace earlier ones. This file gives one merge order for everything open, the conflicts, and what remains."
created_at: "2026-12-25"
repository: "folio-mapper"
branch: "main"
head: "21290e3"
---

# Merge-ready handoff

This file is `docs/handoffs/2026-12-25-merge-ready-handoff.md`. There is no private companion. It updates the merge orders in the handoffs of #66 and #86, whose open items still stand.

## State

Nothing is merged. A review of #56 to #86 proved defects in ten of them, listed here. Each replacement holds the original commits unchanged, plus the fix and its tests.

| Original | Replacement | Reason |
|---|---|---|
| #42, #61 | #87 | Keeps a limit on blank rows, and parses in a worker thread |
| #56 | #88 | A header above an unfilled column became a parent |
| #57 | #89 | A header with years became an item; a late reply replaced mapped items |
| #58 | #90 | A list with a semicolon in every label was split |
| #59 | #97 | An early edit, or a full list, cost the original its work; #64 alone has the second loss |
| #60 | #91 | The HTML export retried the download for each concept |
| #71 | #96 | The newest model runtime did not start; a model change broke running downloads |
| #73 | #92 | The repair failed inside a multi-byte character; a failed save in #72 kept a partial file |
| #76 | #93 | Matches found for a mandatory branch were lost after a new run |
| #77 | #94 | Matches in mandatory branches stayed hidden |
| #80 | #95 | The notice missed items that the provider had not answered |

Two local merges passed every suite. Tests that need the optional `faiss` and `spacy` skip.

| Tree | API | Vitest core, ui, web, desktop | Browser |
|---|---|---|---|
| Approved set | 750 passed, 31 skipped | 48, 69, 227, none | 42 |
| Everything below | 848 passed, 31 skipped | 58, 84, 248, 43 | 60 |

## Merge order

1. **Approved set:** #87, #62, #47, #65, #49, #63, #50, #64, #48, #52, #53, #54, #45, #66. Merge #97 directly after #64; the approved-set tree above does not hold it.
2. **Import:** #75, #88, #89, #90, #78, #83.
3. **Export and ontology:** #91, #72, then #92 directly after it, #79.
4. **Session:** #84, #85, #74.
5. **Mapping:** #93, #94, #95.
6. **Desktop and build:** #67, #68, #69, #70, #96, #81, #82.
7. **Handoffs:** #86, then this one.

Use merge commits. Point each stacked pull request at `main` once its base has merged, and wait for the `Tests` workflow, which runs on pull requests into `main` alone. After a squash, a stacked branch conflicts with its own parent.

After the replacements merge, close #42, #43, #44, #46, #51, #55, #56, #57, #58, #59, #60, #61, #71, #73, #76, #77, and #80.

## Conflicts

In this order, three merges stop:

1. **#64,** in two files.
   - `apps/web/src/App.tsx`: both `SessionPickerModal` elements keep `currentTabId={activeTabId() ?? ''}` and `onResume={handlePickerResume}`. The `tabIdentity` import goes.
   - `apps/web/src/store/mapping-store.ts`: `setMappingResponse` keeps the block body with `forgetSource()` and adds `autoSelections: {}`.
2. **#89,** in `backend/app/routers/parse.py`. Keep `import asyncio` and `Form`. Use `await asyncio.to_thread(parse_file, content, file.filename, column)`. In the text route, use `await asyncio.to_thread(parse_text, body.text, body.column)` inside #57's `try`.
3. **#83,** in the same file. Assign the result of `to_thread` to `result`, then keep the check for a result without items.

## Constraints

- An app version without #84 cannot read a long session that #84 saved, and overwrites it with an empty one. Keep the reading half in any rollback.
- #79 rebuilds the embedding index once. With a paid embedding provider, that costs tokens.
- Merge #88 and #90 together with #89. Their guesses can be wrong, and only #89 lets the user correct them.

## Open items

1. Files exported without the ontology lack alternative labels, examples, and hierarchy paths, and nothing says so.
2. The test fixture in #60 blocks the ontology download, but a test that tries it can still pass on the fallback.
3. An export during background loading can stop with "Cannot read properties of undefined". Nobody checked whether a later pull request fixes it.
4. The search box loses keyboard focus while it searches.
5. An interrupted model download without an announced size counts as complete.
6. Unreadable saved sessions are overwritten with an empty one.

## Next step

Merge #87, then follow the order above.
