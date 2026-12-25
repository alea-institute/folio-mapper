---
title: "Name Every Control - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Name Every Control - Plan

## Problem

A screen reader announces the concept checkboxes as "checkbox" and the row toggles as a triangle. In the model settings, the thirteen provider buttons, the model lists, and the refresh buttons have no names either.

## Approach

1. Each checkbox takes the name of its concept.
2. Each toggle says "Expand" or "Collapse" and its row, as the confirmation screen already does, and reports its state.
3. In the model settings, each control takes the name of its provider.
4. No visible text changes.

## Verification

- `tests/browser/control-names.spec.ts` reads the accessibility tree on five screens and lists each control without a name.
