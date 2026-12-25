---
title: "folio-mapper: walkthrough of the merged app"
summary: "A person's path through the merged app, with nine fixes for what broke, one merge order, and what remains."
created_at: "2026-12-25"
repository: "folio-mapper"
branch: "main"
head: "bf8c3e3"
---

# Walkthrough of the merged app

This file is `docs/handoffs/2026-12-25-merged-walkthrough-handoff.md`. There is no private companion.

## State

The walkthrough ran on `main` at `bf8c3e3`, tree `03021c7`. The web app and the backend ran together in Chromium with a stub model and no outside network. It covered a flat list of 25 items, a nested list of 18, and a workbook of 2,000 rows.

Import, mapping, review, save, reload, resume, and all seven exports worked. Each export matched the saved session. The desktop app builds and starts on Linux.

Nine things broke. Each has one pull request:

| Pull request | Fixes |
|---|---|
| #120 | A selected parent concept was missing from every export and from the Mappings view |
| #121 | Save made no file for lists beyond about 2,030 items |
| #122 | Concept details, and items in the Mappings view, needed a mouse |
| #123 | "LLM connection lost" stayed after a reconnect |
| #124 | Checkboxes, row toggles, and model settings had no names for screen readers |
| #125 | Shift+A replaced edited selections and completed skipped items |
| #126 | A full-ontology export counted ontology rows as items |
| #127 | The HTML report was unusable on a phone |
| #128 | The HTML report needed a mouse |

## Merge order

Merge in number order. Every branch starts from `main`, and the nine merge without a conflict in this order and in reverse.

A rollback of #121 needs care. An earlier version rejects the session files of 100 items or more that #121 saves, so keep its reading half.

All nine together pass: API 891 with 9 known failures that need DNS, Vitest 63, 84, 266, and 47, and browser 71.

## Open items

For the owner:

1. Shift+A selects every listed candidate, also low scores that the app does not tick by itself. In a 25-item review that raised the selections from 128 to 360.
2. The app has no undo beyond ticking again, and "Restart" deletes the session with one click.
3. A skipped item keeps its automatic selections, and every export contains them. Only the JSON file says that the item was skipped.
4. The app has no dark theme. It stays light and readable when the system prefers dark.

For later work:

1. After a change of screen, the keyboard focus starts at the top of the page. The shortcuts still work.
2. The custom order of branches needs a mouse, because it works by dragging.
3. The confirmation screen says "leaf items" but also counts the parents.
4. `scripts/build-desktop.sh` stops on Linux at the Windows installer, which needs Wine.

## Next step

Review and merge #120 to #128.
