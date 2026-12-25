---
title: Review and Export at Phone Width - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Review and Export at Phone Width - Plan

## Goal Capsule

A user with a 390 px screen must reach every control on the review, mappings, and export screens. Wide screens must not change.

## Product Contract

### Problem Frame

On `main` at `21290e3`, a 390 px screen clips the header and the toolbar. The page does not scroll sideways, so "Export", "Mappings", and the provider settings cannot be reached at all. The review keeps two columns of 195 px, and the search button covers the column beside it.

### Requirements

- R1. The header, the toolbar, and the export title bar wrap.
- R2. Below 768 px, the review and export columns stack.
- R3. Every column of the Mappings view can be reached.
- R4. The layout from 768 px up stays the same.

## Planning Contract

### Key Technical Decisions

- KTD1. Change the layout classes only. Rejected: separate phone components, which double the code to maintain. Covers R1, R2, and R4.
- KTD2. Let the Mappings view scroll sideways. Rejected: stacking its columns, because the lines between them need the columns side by side. Covers R3.

## Implementation Units

### U1. Layout

**Files** `packages/ui/src/components/layout/Header.tsx`, `packages/ui/src/components/mapping/MappingToolbar.tsx`, `packages/ui/src/components/mapping/MappingScreen.tsx`, `packages/ui/src/components/mapping/MappingsView.tsx`, `packages/ui/src/components/export/ExportView.tsx`

### U2. Browser regression

**Files** `tests/browser/phone-width.spec.ts`

## Verification Contract

Watch the browser regression fail on `main`. Inspect every changed screen at 390 px and 1440 px. Then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

No control lies outside a 390 px screen, and the desktop screens look the same.
