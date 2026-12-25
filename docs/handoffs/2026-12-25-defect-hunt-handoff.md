# Defect Hunt Handoff

Date: 2026-12-25. Path: `docs/handoffs/2026-12-25-defect-hunt-handoff.md`. There is no private companion.

## State

Twenty-four pull requests with code are open, one per cause. None is merged. Each body holds its decisions, test counts, and head SHA. A local trial merge of these and the earlier open code pull requests passed every suite: API 833, core 58, ui 83, web 241, desktop 38, and browser 56 tests. 31 API tests skip, because `faiss` and `spacy` are optional.

CI runs on pull requests into `main` alone. It passed on #67, #74, #75, #79, and #82. The stacked ones have only the local runs so far.

## Merge order

Use merge commits, not squash merges, so that stacked branches stay valid. Point each stacked pull request at `main` once its base has merged, and wait for CI.

The review handoff in #66 sets the order of the earlier pull requests. These fit in as follows:

| After | Merge | Topic |
|---|---|---|
| nothing | #82, #79, #74, #75 | build script, embedding index, crash screen, import errors |
| nothing | #67, #68, #69, #70, #71, #81 | desktop app, in this order |
| #61 | #58 | delimiters and encodings |
| #61 | #56, #57, #78, #83 | import, in this order; #57 also needs #52 |
| #62 | #60 | export without the ontology |
| #47 | #72, #73 | ontology updates, in this order; merge #79 with them |
| #65 | #80 | failed model requests |
| #50 | #76, #77 | mandatory branches and search, in this order |
| #64 | #59, #84 | duplicate tabs, then long sessions |
| #64 | #85 | plain HTTP |

## Known conflict

#64 conflicts with #44, #63, and #50 in two files. This resolution passed every suite:

- **`apps/web/src/App.tsx`:** pass `currentTabId={activeTabId() ?? ''}` and `onResume={handlePickerResume}` to the session picker.
- **`apps/web/src/store/mapping-store.ts`:** in `setMappingResponse`, keep both `forgetSource()` and `autoSelections: {}`.

## Constraints

- Never weaken a test, force-push, or call a paid model in a test.
- A long session saved by #84 is compressed. An app version without #84 cannot read it. After a rollback, keep the reading half.
- #79 rebuilds the embedding index once. With OpenAI as the embedding provider, that rebuild uses paid tokens.

## Not reached

Proven or read in the code, but not fixed:

1. **Retry for unchecked items.** #80 counts the items that the model missed, but offers no button. It needs the shared batch loop, item 8 in #55's handoff.
2. **Turtle and JSON-LD for rows without a mapping.** Item 5 in #55's handoff. The owner has to decide the form.
3. **PDF export.** The README lists it, but the app has no PDF format, and the API answers "Unsupported format: pdf". The owner has to choose: build it, or correct the README.
4. **Ontology swap.** For a few milliseconds during an update, a concept outside the known branches can be filed under "Unknown" until the next start.
5. **Update branch.** `OWL_UPDATE_BRANCH` applies to updates, while the first load always uses `main`.
6. **First update check.** It records the newest version without a check of the cached file's age.
7. **Long GitHub links.** "Copy & Open GitHub" puts the whole text in the link, which may be too long for a full queue.
8. **Keyword search speed.** One item took 1 to 6 seconds here, also with #47.
9. **Desktop start.** No window shows while the background service starts. Interrupted model downloads start over.

## Not tested

The Windows and macOS installers, Firefox, Safari, a real embedding index, and real model providers.

## Next step

Merge #82, #79, #74, #75, and #67. They need nothing else. Then follow #66's order and the table above.
