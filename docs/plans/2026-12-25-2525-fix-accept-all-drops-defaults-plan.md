---
title: "Keep the Default Selections When the User Accepts Them - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep the Default Selections When the User Accepts Them - Plan

## Problem

The app ticks every concept that scores 80 or more. "Accept all defaults" (Shift+A) replaces those ticks with the concepts above the list's cutoff. For "Tax", it removes Income Tax Practice, which scores 86.

## Approach

1. Add the visible concepts to the default selections instead of replacing them.
2. Leave the number of concepts that Shift+A adds as it is.

## Verification

- `apps/web/src/store/mapping-store.test.ts`.
