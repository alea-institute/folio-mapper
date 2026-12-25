---
title: "Name Only the Items That Map to a Concept in RDF Exports - Plan"
type: fix
date: 2026-12-25
depth: lightweight
---

# Name Only the Items That Map to a Concept in RDF Exports - Plan

## Problem

With related concepts, a parent or child that comes along carries the item as its `dcterms:subject`, exactly as a mapped concept does. One item can also select the parent of another item's concept. An RDF reader then finds one concept both mapped and not mapped, and cannot recover the user's selections.

## Approach

1. Write `dcterms:subject` and `skippedSubject` only for the concepts that the item maps to. `mappedFrom` still names the item of a related concept.
2. Give every node of a concept the same `isMapped` value: true when any item maps to it.
3. Change Turtle and JSON-LD together.

## Verification

- `backend/tests/test_export.py`: both formats, for two items that share a concept.
