---
title: "Keep GitHub Issue Links Short Enough to Open - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep GitHub Issue Links Short Enough to Open - Plan

## Problem

"Copy & Open GitHub" puts the full issue text in the link. Each suggestion adds about a thousand characters once encoded, so a batch of eight or more passes the length that GitHub accepts, and GitHub shows an error page. On a page served over plain HTTP the copy also fails, and nothing says so.

## Approach

1. `newIssueLink` in `packages/core` builds the link. Past 6,000 characters it holds the title and one line: "Paste the text from FOLIO Mapper here."
2. The dialog then says that the text needs pasting. If the browser blocked the copy, it points to Preview.
3. A batch that fits behaves as before.

## Verification

- `packages/core/src/suggestion/issue-body.test.ts`: short text, long text, and text that grows when encoded.
- `tests/browser/suggestion-link.spec.ts`: one suggestion, then twelve, with the clipboard working and blocked.
