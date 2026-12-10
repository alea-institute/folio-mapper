---
title: fm-10 ESLint and TypeScript CI gates
date: 2026-12-10
type: chore
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# fm-10 ESLint and TypeScript CI gates

## Goal Capsule

Contributors can run lint and typecheck locally and see independent results in the public repository’s Tests workflow. Use ESLint 9 flat config and the checked-in TypeScript projects (KTD1, KTD2). The owner-approved fm-10 brief and repository instructions govern scope. Deliver one PR through the orchestrator after local commits and host verification.

## Product Contract

### Summary

Enable ESLint 9 across the existing app and package source scope, then add lint and typecheck jobs to the Tests workflow.

### Problem Frame

At `origin/main` commit `d25d560d`, the root lint script invokes ESLint 9.39.2 and the tree contains no ESLint configuration. The workflow runs Vitest, pytest, and Playwright. The fm-8 acceptance receipt records pre-existing web TypeScript diagnostics.

### Requirements

**Lint**

- R1. `pnpm lint` runs ESLint 9 flat config over TypeScript and TSX source in apps and packages. Fix findings or document narrowly scoped exceptions.

**TypeScript and CI**

- R2. A root typecheck command checks the app, package, and browser TypeScript projects with no emitted output and fails on type errors.
- R3. The existing public Tests workflow runs lint and typecheck as independent jobs using a frozen install. Existing jobs retain their triggers and behavior.
- R4. Document the local checks and report pre-commit test results and host verification still due.

## Planning Contract

### Key Technical Decisions

- KTD1. Start with the TypeScript ESLint recommended preset and the React rules of hooks and dependency checks for TSX. Pin new lint dependencies in the root manifest and lockfile and record their licenses. Make local lint fail on warnings. Keep exceptions at the affected line or rule where practical and explain why.
- KTD2. Give each workspace package with a TypeScript project a no-emit check and call those checks together with the existing browser typecheck. Sibling packages export TypeScript source, so remove app or package `rootDir` constraints if they cause false project-boundary diagnostics. Preserve the desktop emit configuration.
- KTD3. Use the existing workflow’s pinned setup actions, Node and pnpm versions, install behavior, and timeouts. Give each gate its own job and call the same root scripts contributors run.

### Assumptions

- The four existing workspace TypeScript projects and the browser project define typecheck scope. Fix existing diagnostics where practical with behavior-preserving changes. Use smoke probes to verify both gates reject representative violations.

## Implementation Units

### U1. Restore ESLint and resolve findings

- **Requirements** R1, KTD1.
- **Files** `eslint.config.mjs`, `package.json`, `pnpm-lock.yaml`, `THIRD-PARTY.md`, and source files identified by lint.
- **Approach** Match the existing source globs, verify TS and TSX parsing, and fix diagnostics with minimal changes. Check existing hook suppressions for accuracy as the rules become active.
- **Test scenarios and verification** Run the real lint command on a frozen install. Check a synthetic lint violation in a source path returns a failing exit and remove the probe.

### U2. Enable workspace and browser typecheck

- **Requirements** R2, KTD2. Depends on U1 for shared source repairs.
- **Files** Root and workspace manifests, affected TypeScript project configs and source.
- **Approach** Run each project, trace baseline diagnostics, and repair the types at their owning boundaries. Keep TypeScript strictness.
- **Test scenarios and verification** Check every project with the root command and verify that an intentional type mismatch fails it.

### U3. Wire the workflow and document local gates

- **Requirements** R3, R4, KTD3. Depends on U1 and U2.
- **Files** `.github/workflows/ci.yml` and `README.md`.
- **Approach** Add two independent jobs using the existing Node job setup and document the complete check set.
- **Test scenarios and verification** Validate the workflow and compare the existing job definitions with the baseline. Confirm the new jobs call the real root commands.

## Verification Contract

Run the documented `pnpm test` and backend pytest suite before every commit. Run lint, typecheck, the browser build and Playwright discovery, and validate the workflow. Record exit codes and test counts. Run the real Playwright suite on the orchestrator host because this sandbox prohibits Chromium launch. The orchestrator verifies GitHub Actions after opening the PR.

## Definition of Done

Both local gates exit successfully on the final tree and fail for their deliberate violations. CI runs them independently. Existing suites pass where runnable, temporary probes are removed, and the worker report records commit SHAs and pending host checks.
