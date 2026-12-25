---
title: Start the Chosen Local Model - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Start the Chosen Local Model - Plan

## Goal Capsule

The desktop app starts its local model once, at launch. When that fails, the app waits two minutes to say so, and no button starts a model again. "Use" stores the choice and nothing more. When the model crashes later, its status vanishes.

## Product Contract

- R1. A runtime that cannot run, or exits, is reported within seconds.
- R2. "Use" runs the chosen model, also after a failure.
- R3. After a failed setup, a model that finishes downloading starts.
- R4. A model that stops by itself is reported and can be started again.

## Planning Contract

### Key Technical Decisions

- KTD1. The manager decides what "Use" does; the main process only forwards it. The rule can then be tested.
- KTD2. A choice made while another model starts waits for that start, then switches. Rejected: killing the first start, which races with its own error handling.
- KTD3. A crashed model does not restart by itself. Rejected: automatic restarts, which can loop on a computer with too little memory.

## Implementation Units

### U1. Exit detection and model choice

**Files** `apps/desktop/src/llamafile-manager.ts`, `apps/desktop/src/llamafile-manager.test.ts`, `apps/desktop/src/main.ts`

### U2. Start button

**Files** `packages/ui/src/components/settings/LlamafileModelPicker.tsx` and its test, `packages/ui/src/components/settings/LLMSettings.tsx`, `packages/ui/src/components/input/ModelChooser.tsx`

## Verification Contract

Run the manager with stand-in runtimes that exit, refuse to start, and crash later. Look at the button at desktop and phone widths. Then run every suite on the pushed head.
