---
title: fm-10 Adapter Package Typecheck Coverage - Plan
type: chore
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# fm-10 Adapter Package Typecheck Coverage - Plan

## Goal Capsule

Make `pnpm typecheck` cover every TypeScript package. Deliver one small PR and leave the merge to the home lane.

## Product Contract

### Summary

Give the web and desktop adapter packages the same no-emit check their siblings run.

### Problem Frame

The fm-10 brief describes a tree without an ESLint config, typecheck scripts, or CI jobs. PR #24 (`5cdf7ab`) delivered all three. At `origin/main` commit `21290e3`, both gates exit 0 locally and in CI. Deliberate violations fail lint in all six source trees and fail typecheck in the four workspace projects and the browser project. They pass typecheck unnoticed in `packages/web` and `packages/desktop`, which have neither a `tsconfig.json` nor a `typecheck` script. The brief asks for a script per TypeScript package.

### Requirements

- R1. `pnpm typecheck` fails on a type error in `packages/web/src` or `packages/desktop/src`.
- R2. Preserve source files, tests, the lockfile, both GitHub workflows, and existing checks.

## Planning Contract

- KTD1. Copy the `packages/core` project config and script. The root command already runs every workspace `typecheck` script, so it needs no change.
- KTD2. Keep the existing lint config, CI jobs, and inline suppressions. Parser, export, and review work is changing nearby source in open PRs.

## Implementation Units

### U1. Cover the adapter packages

- **Goal** Typecheck both stubs. Covers R1 and R2.
- **Files** `packages/web/package.json`, `packages/web/tsconfig.json`, `packages/desktop/package.json`, `packages/desktop/tsconfig.json`, and `README.md`.
- **Test scenarios** Put a type mismatch in each stub's source directory, confirm that the root command fails and names both files, then remove the probes.
- **Verification** The root command reports six workspace projects and the browser project, and exits 0.

## Verification Contract

Run a frozen install, lint, typecheck, Vitest, pytest, and Playwright on the pushed head. Check all five CI jobs.

## Definition of Done

Both gates exit 0 on the final tree, typecheck rejects a violation in either adapter package, every suite passes in CI, and no probe remains.
