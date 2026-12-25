---
title: "folio-mapper: review of the weekly drain"
summary: "Nine drain pull requests hold up. Five need their corrective replacement. This file updates the merge order and the conflict resolution."
created_at: "2026-12-25"
repository: "folio-mapper"
branch: "main"
head: "21290e3"
---

# Review of the weekly drain

This file is `docs/handoffs/2026-12-25-drain-review-handoff.md`. There is no private companion. It updates `docs/handoffs/2026-12-24-drain-handoff.md`, whose open items still stand.

## State

Nothing is merged. A review of #42 to #55 proved defects in five of them. Each corrective pull request holds the original commit unchanged, plus the fix and its tests.

| Original | Replacement | Reason |
|---|---|---|
| #42 | #61 | Two stray quotes in a paste merged the rows between them |
| #43 | #62 | A backslash before a pipe still split a Markdown cell |
| #44 | #63 | Fallback and search results counted as a user's edit |
| #46 | #64 | The only copy of a review could be deleted; blank page on plain HTTP |
| #51 | #65 | One failed row ended the whole LLM run |

Suggested merge order: #61, #62, #47, #65, #49, #63, #50, #64, #48, #52, #53, #54, #45, #55.

The owner's review report holds the verdict on #61. Read it before the merge.

## Conflicts

Only #63 and #64 conflict:

1. `apps/web/src/App.tsx`, both `SessionPickerModal` elements: keep `currentTabId={activeTabId() ?? ''}` and `onResume={handlePickerResume}`.
2. `apps/web/src/store/mapping-store.ts`, `setMappingResponse`: keep the block body from #64 and add `autoSelections: {}` from #63.

## Constraints

- Close each original once its replacement merges.
- #56, #57, and #58 build on #42. #59 builds on #46, and #60 on #43. This review did not cover them.
- Each of those five targets its parent's branch. After the replacement merges, point it at `main`. Use merge commits, because a squash would hide the shared commit from Git.
- #56, #57, #58, and #60 merge with the replacement of their parent without a conflict. #59 conflicts with #64 in `adoptSession` in `apps/web/src/hooks/useSession.ts`. Keep the #64 side: it registers the copy after the stores reset, not before. Nobody has tested that resolution.

## Next step

Decide on #61, then follow the order above.
