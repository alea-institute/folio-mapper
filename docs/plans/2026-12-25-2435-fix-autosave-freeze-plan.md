---
title: "Keep the Page Responsive While a Session Saves - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep the Page Responsive While a Session Saves - Plan

## Problem

Each background save packs the whole session at once. The pause grows with the list. With 2,000 rows it holds the page for about 0.2 s, and for more than 1 s while the results still load.

## Approach

1. Build and compress the text in slices of at most 8 ms, and let the page work between them.
2. Keep the stored format, so older saves still open.
3. When the page closes, finish the save at once, as before.
4. A newer change waits for the next save.
5. In a hidden page, save in one go. Browsers slow its timers down, so slices would take minutes there.

## Verification

- `apps/web/src/hooks/session-persistence.test.ts`: the longest slice, a page that closes during a save, a hidden page, an error, and a removal during a save.
