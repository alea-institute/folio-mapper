---
title: "Keep a Concept With Several Parents in One Branch - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Keep a Concept With Several Parents in One Branch - Plan

## Problem

About 200 concepts have parents in several branches. The search for required branches labels a concept with the branch that asked for it. Every other search, and every export, uses one branch per concept. One item can hold a concept twice and export it twice, and the app and the export can name different branches. The search also offers concepts from the excluded sandbox.

## Approach

1. Search only the concepts that belong to the required branch.
2. Return a selected concept once, so sessions saved earlier also export it once.

## Verification

- `backend/tests/test_mandatory_fallback.py` and `packages/core/src/mapping/selected-candidates.test.ts`.
