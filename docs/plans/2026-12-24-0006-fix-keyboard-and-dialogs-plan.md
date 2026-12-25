---
title: Keyboard Shortcuts and Dialogs - Plan
type: fix
date: 2026-12-24
artifact_contract: ce-unified-plan/v1
execution: code
---

# Keyboard Shortcuts and Dialogs - Plan

## Goal Capsule

A keyboard user must be able to press any control, close any dialog, and trust that hidden work does not change.

## Product Contract

### Problem Frame

On `main` at `21290e3`:

- Shortcuts act on the review behind an open dialog. With Export or the settings open, `S` skips items and the arrow keys complete them.
- Enter on a button reached with Tab goes to the next item, so no button on the review works from the keyboard.
- After a click on a candidate's checkbox, every shortcut stops working.
- Escape does not close Export, Branch Options, the go-to dialog, or the suggestion dialogs.
- Focus stays on the page behind most dialogs, and Tab leaves them.
- Alt+Left and Cmd+Left, the browser's Back keys, change the item.

### Requirements

- R1. While a dialog is open, no shortcut changes the review.
- R2. Enter presses a control reached with the keyboard. After a mouse click on a control, Enter still moves to the next item.
- R3. Every dialog takes focus, keeps Tab inside, closes on Escape, and returns focus. Only the top dialog reacts.
- R4. Checkboxes do not block shortcuts; text fields and sliders keep their own keys.

## Planning Contract

### Key Technical Decisions

- KTD1. One `useDialog` hook in the UI package serves every dialog. Rejected: the native `<dialog>` element, which changes stacking and styling in ten places. Covers R3.
- KTD2. The shortcut handler looks for an open `role="dialog"`. Rejected: passing each dialog's state to the handler, which the next dialog would forget. Covers R1.
- KTD3. Remember which control the mouse clicked. Rejected: `:focus-visible`, which a real browser turns on before the handler runs. Covers R2.

### Scope Boundaries

The saved-sessions dialog already manages its own focus and stays as it is.

## Implementation Units

### U1. Dialog hook

**Files** `packages/ui/src/hooks/useDialog.ts`, `packages/ui/src/hooks/useDialog.test.tsx`, and the ten dialogs that use it

### U2. Shortcuts

**Files** `apps/web/src/hooks/useKeyboardShortcuts.ts`, `apps/web/src/hooks/useKeyboardShortcuts.test.tsx`

## Verification Contract

Add each regression first and watch it fail on `main`. Walk the dialogs with real keys in headless Chromium. Then run the API, Vitest, and browser suites on the pushed head.

## Definition of Done

The regressions pass, and no dialog looks different.
