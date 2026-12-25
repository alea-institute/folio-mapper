---
title: Answer Every Candidate Search - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Answer Every Candidate Search - Plan

## Goal Capsule

The "Search and filter candidates" box often gives no answer. A failed search, a search without a match, and a search that finds only listed candidates all look alike: nothing changes. When a search finds listed and new candidates, the filter hides the listed ones.

## Product Contract

- R1. A failed search and a search without a match say so.
- R2. The filter shows every match, listed before or new, whatever its score.
- R3. A late answer never filters another item.

## Planning Contract

### Key Technical Decisions

- KTD1. The search handler returns the message, and the mapping screen shows it next to the box. Rejected: a message in the shared store, which would need clearing in many places.
- KTD2. The filter replaces the "Show 5" cutoff while it is on. Rejected: raising the scores of matches, which would change exports.

## Implementation Units

### U1. Matches and filter

**Files** `apps/web/src/store/mapping-store.ts` and its test, `packages/ui/src/components/mapping/CandidateTree.tsx`, `packages/ui/src/components/mapping/MappingScreen.tsx`

### U2. Messages

**Files** `apps/web/src/App.tsx`, `apps/web/src/hooks/useMapping.ts`, `tests/browser/search-feedback.spec.ts`

## Verification Contract

Search in a browser with a failing, an empty, and a matching reply. Look at the message at desktop and phone widths. Then run every suite on the pushed head.
