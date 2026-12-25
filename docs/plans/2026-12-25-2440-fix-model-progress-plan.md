---
title: "Count the Items That the Model Checked - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Count the Items That the Model Checked - Plan

## Problem

With 2,000 rows the model phase takes minutes. The toolbar says "LLM enhancing..." the whole time, so a user cannot tell slow work from stuck work.

## Approach

1. The store already knows which items the model has not checked. Pass the count to the toolbar.
2. Show it after the text: "LLM enhancing... 5/7".

## Verification

- `tests/browser/pipeline-later-batch.spec.ts`: the count while a request is open.
