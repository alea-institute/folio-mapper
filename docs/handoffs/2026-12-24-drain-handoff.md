---
title: "folio-mapper: weekly drain handoff"
summary: "Twelve fix pull requests are open against main. This file gives the merge order, one known conflict, and what remains."
created_at: "2026-12-25"
repository: "folio-mapper"
branch: "main"
head: "21290e3"
---

# Weekly drain handoff

This file is `docs/handoffs/2026-12-24-drain-handoff.md`. There is no private companion.

## State

Twelve pull requests are open against `main` at `21290e3`. None is merged. Each has its own regression tests; most also carry a plan in `docs/plans/`.

Suggested merge order:

1. #42 keeps every row of pasted and uploaded lists.
2. #43 keeps every row, note, and translation in exports.
3. #47 bounds search memory and time.
4. #51 reports a failed LLM provider.
5. #49 shows each repeated label's own mapping.
6. #44 keeps review decisions when background results arrive.
7. #50 recovers rows whose results never arrived.
8. #46 saves every session and says when saving fails.
9. #48 fixes keyboard use and focus in dialogs.
10. #52 shows the header row and keeps the review after "Edit".
11. #53 makes every control reachable at phone width.
12. #54 clears the previous session when a file is opened.

Merged in this order, the branches meet one conflict: #44 and #46 both change the two `SessionPickerModal` elements in `apps/web/src/App.tsx`. Keep `currentTabId={activeTabId() ?? ''}` from #46 and `onResume={handlePickerResume}` from #44, and drop the unused `tabIdentity` import.

## Constraints

- #45 belongs to other work. This drain did not touch it.
- No paid provider was called. The tests and the browser walks used fakes.

## Next step

Review and merge #42 first. Then follow the order above.

## Open items, most valuable first

1. An indented upload with fewer than three indented rows, or with two values in more than 40% of its rows, becomes a flat list. The second value of each such row is lost. #52 shows a first row lost this way, not the other values.
2. A CSV with an ID column first turns the IDs into items. The upload needs a column choice.
3. Browser storage holds a few hundred items. Larger sessions need IndexedDB; #46 only warns.
4. `test_html_generates_valid_document` downloads the ontology, so a GitHub outage fails CI.
5. Turtle and JSON-LD exports have no form for a row without a mapping.
6. Semicolon-separated CSV and UTF-16 without a byte order mark are not recognized.
7. A duplicated browser tab shares its session with the original.
8. The two batch loops in `useMapping.ts` can share the loop that #50 adds.
