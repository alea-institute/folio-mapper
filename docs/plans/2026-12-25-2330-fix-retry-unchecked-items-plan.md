---
title: "Let the User Have Missed Items Checked Again - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Let the User Have Missed Items Checked Again - Plan

## Problem

When a model request fails, the app says "The model did not check 2 of 7 items." It stores only that number, so the user cannot tell which items, and the only remedy is a new search of the whole list, which drops the review.

## Approach

1. The mapping store holds the indexes of the unchecked items instead of their number. Each answered batch removes its items, so a run that the user stops leaves the right ones.
2. The model loop of `useMapping` becomes `runPipeline`. The first run and the new `checkUncheckedItems` both use it, with the same rules for failures.
3. The notice gets one button: "Check again", or "Connect model" when no model is connected.
4. The indexes are saved with the session. A reload disconnects the model, so the button then reads "Connect model".
5. A second check of an item replaces its first report in the pipeline metadata.

Reviewed items keep the user's decision: `appendMappingItems` already guards them.

## Verification

- `apps/web/src/hooks/useMapping.provider.test.ts`: only missed items are sent, repeated failures stay listed, and a stopped run lists the rest.
- `tests/browser/pipeline-later-batch.spec.ts`: failure and second check, then failure and reload.
