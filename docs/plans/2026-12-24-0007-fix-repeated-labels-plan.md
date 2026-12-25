---
title: Repeated Labels in a Hierarchy - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Repeated Labels in a Hierarchy - Plan

## Goal Capsule

Each row of a hierarchy must show its own mapping, even when several rows share a label.

## Product Contract

### Problem Frame

A taxonomy often repeats a label, such as "Appeals" under "Contracts" and under "Torts". On `main` at `21290e3`, the Mappings view and the interactive HTML export look up each row by label. Every "Appeals" row then shows the mapping of the last one, and the other mappings appear nowhere.

### Requirements

- R1. Each row links to its own item.
- R2. The Mappings view and the exports use the same links.

## Planning Contract

### Key Technical Decisions

- KTD1. Link by position in a top-down walk, the order in which the parser lists items. A node whose label does not match its item stays unlinked. Rejected: adding an item number to the parser's hierarchy, which changes the saved session format for no further gain. Covers R1.
- KTD2. One helper replaces two copies of the lookup. Covers R2.

## Implementation Units

### U1. Shared helper

**Files** `apps/web/src/lib/input-hierarchy.ts`, `apps/web/src/hooks/useExport.ts`, `apps/web/src/App.tsx`, and their tests

## Verification Contract

Watch the export test fail on `main`, inspect the Mappings view, then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

Rows that share a label show different mappings in the view and in the export.
