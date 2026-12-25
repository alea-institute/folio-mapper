---
title: "Show a Mapped Branch on the Review Screen - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Show a Mapped Branch on the Review Screen - Plan

## Problem

A branch can be a match itself. "Service" scores 91 for "Bankruptcy", so the app ticks it, and every export contains it. The candidate list, the current selections, and the Mappings view skip it. The panel counts eight concepts and shows seven, and nobody can untick the eighth.

## Approach

1. Give the branch a node below its own header in all three trees.
2. Leave the ranking alone. Whether a search should return a branch at all is a separate question.

## Verification

- `packages/ui/src/components/mapping/SelectedConcepts.test.tsx`: the checkbox, the selection panel, and the Mappings view.
