---
title: "Keep Markup-Like Labels as Text in the Report - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep Markup-Like Labels as Text in the Report - Plan

## Problem

The HTML report keeps its data as JSON in script elements. A browser looks for tags in there before it reads the JSON, so a label such as `<!--<script>` left the Interactive view empty.

## Approach

1. One helper, `json_for_script`, writes all five blocks of data.
2. It escapes only the two sequences that a browser acts on, so other labels stay readable in the file.

## Verification

- `backend/tests/test_export_interactive.py`: three labels, read back from every block.
