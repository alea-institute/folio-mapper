import { useState, useEffect, useCallback, useRef } from 'react';
import { SESSION_VERSION, validateSession } from '@folio-mapper/core';
import type { SessionFile } from '@folio-mapper/core';
import { useInputStore } from '../store/input-store';
import { activeTabId, useMappingStore } from '../store/mapping-store';
import { useLLMStore } from '../store/llm-store';
import {
  PLACEHOLDER_TAB_ID,
  createTabId,
  tabIdentity,
  mappingKeyFor,
  inputKeyFor,
} from '../store/tab-identity';
import { deleteFromRegistry, readRegistry, upsertRegistry } from '../store/session-registry';
import type { SessionRecord } from '../store/session-registry';
import {
  discardUnsavedChanges,
  expandSession,
  flushSessionStorage,
  isUnreadable,
  sessionToText,
  useSaveStatus,
} from '../store/session-storage';
import { claimSession } from '../store/session-claim';

const PLACEHOLDER_KEYS = [mappingKeyFor(PLACEHOLDER_TAB_ID), inputKeyFor(PLACEHOLDER_TAB_ID)];

/** Point this tab, and both stores, at the storage keys of `tabId`. */
function setActiveSession(tabId: string): void {
  sessionStorage.setItem('folio-tab-id', tabId);
  useMappingStore.persist.setOptions({ name: mappingKeyFor(tabId) });
  useInputStore.persist.setOptions({ name: inputKeyFor(tabId) });
  void claimSession(tabId);
}

/** Record that `newTabId` starts as a copy of `source`, which `dropped` says is gone. */
function registerCopy(source: SessionRecord, newTabId: string, dropped = false): void {
  upsertRegistry({
    ...source,
    tabId: newTabId,
    updatedAt: new Date().toISOString(),
    copiedFrom: { tabId: source.tabId, updatedAt: source.updatedAt, ...(dropped && { dropped }) },
  });
}

/**
 * Give this tab its own copy of a session that another open tab already holds.
 *
 * The other tab keeps its data, so this never moves it, unlike a resume.
 */
function leaveSharedSession(tabId: string): void {
  const source = readRegistry().find((r) => r.tabId === tabId);
  const newTabId = createTabId();
  // Changes made before this tab knew would overwrite the other tab's session.
  // They stay in the stores, so the save below writes them to the copy.
  discardUnsavedChanges();
  setActiveSession(newTabId);
  if (source) registerCopy(source, newTabId);
  // An empty update makes both stores save under the new keys.
  useMappingStore.setState({});
  useInputStore.setState({});
  flushSessionStorage();
}

/**
 * Give a first-time tab its own identity.
 *
 * Without one, every such tab saves to the shared placeholder keys: two tabs
 * overwrite each other, and the session never reaches the picker. Work that an
 * earlier version left under those keys moves to the new identity.
 */
function claimIdentity(): void {
  const tabId = createTabId();
  const newKeys = [mappingKeyFor(tabId), inputKeyFor(tabId)];
  const data = PLACEHOLDER_KEYS.map((key) => localStorage.getItem(key));
  // removeItem also cancels a write to the placeholder that is still waiting.
  useMappingStore.persist.getOptions().storage?.removeItem(PLACEHOLDER_KEYS[0]);
  useInputStore.persist.getOptions().storage?.removeItem(PLACEHOLDER_KEYS[1]);
  data.forEach((raw, i) => {
    if (raw !== null) localStorage.setItem(newKeys[i], raw);
  });
  setActiveSession(tabId);
  // An empty update makes both stores save under the new keys, and registers
  // the session once it holds any work.
  useMappingStore.setState({});
  useInputStore.setState({});
}

/**
 * Copy session data, or move it when the browser has no room for two copies.
 * Returns true if it moved.
 */
function copySessionData(srcTabId: string, destTabId: string): boolean {
  const pairs = [mappingKeyFor, inputKeyFor].map((keyFor) => ({
    src: keyFor(srcTabId),
    dest: keyFor(destTabId),
    raw: localStorage.getItem(keyFor(srcTabId)),
  }));
  const write = () =>
    pairs.forEach(({ dest, raw }) => {
      if (raw !== null) localStorage.setItem(dest, raw);
    });
  try {
    write();
    return false;
  } catch {
    pairs.forEach(({ dest }) => localStorage.removeItem(dest));
    deleteFromRegistry(srcTabId);
    write();
    return true;
  }
}

/**
 * Adopt an existing session into the current tab under a freshly generated tabId.
 *
 * Shared by the boot auto-resume effect (D-07) and picker-resume (D-07b) so the
 * copy + re-key + rehydrate logic lives in exactly one place (WR-06). Never adopts
 * the source id, so no two tabs share an id (Pitfall 5, T-03-06).
 */
function adoptSession(srcTabId: string): void {
  if (srcTabId === activeTabId()) return;
  if (isDamaged(srcTabId)) {
    openReadableParts(srcTabId);
    return;
  }
  // Save this tab's own session first; the source may also have just changed.
  flushSessionStorage();

  const source = readRegistry().find((r) => r.tabId === srcTabId);
  const newTabId = createTabId();
  const moved = copySessionData(srcTabId, newTabId);

  // Clear any pre-resolve placeholder sink left from the D-07 fallback path.
  PLACEHOLDER_KEYS.forEach((key) => localStorage.removeItem(key));

  setActiveSession(newTabId);
  // Rehydration keeps the current values when a key holds no data, so clear them.
  if (localStorage.getItem(mappingKeyFor(newTabId)) === null) {
    useMappingStore.getState().resetMapping();
  }
  if (localStorage.getItem(inputKeyFor(newTabId)) === null) useInputStore.getState().reset();
  // After the resets above, which would otherwise mark the copy as other work.
  if (source) registerCopy(source, newTabId, moved);
  void Promise.all([
    useMappingStore.persist.rehydrate(),
    useInputStore.persist.rehydrate(),
  ]);
}

/** True when this version of the app cannot read all of a saved session. */
function isDamaged(tabId: string): boolean {
  return isUnreadable(mappingKeyFor(tabId)) || isUnreadable(inputKeyFor(tabId));
}

/**
 * Open what can be read of a damaged session under a new identity.
 *
 * The session itself stays as it is, for a version of the app that can read it.
 * The new one is not a copy of it, so it never counts as its replacement.
 * With nothing to read, the current work stays open.
 */
function openReadableParts(srcTabId: string): void {
  useSaveStatus.setState({ unreadable: true });
  const read = (key: string) => (isUnreadable(key) ? null : localStorage.getItem(key));
  const mapping = read(mappingKeyFor(srcTabId));
  const input = read(inputKeyFor(srcTabId));
  const own = activeTabId();
  if (mapping === null && input === null && own && own !== srcTabId) return;

  flushSessionStorage();
  const newTabId = createTabId();
  setActiveSession(newTabId);
  useMappingStore.getState().resetMapping();
  useInputStore.getState().reset();
  try {
    if (mapping !== null) localStorage.setItem(mappingKeyFor(newTabId), mapping);
    if (input !== null) localStorage.setItem(inputKeyFor(newTabId), input);
  } catch (e) {
    console.warn('[session] no room to open the readable part of a session', e);
  }
  void Promise.all([
    useMappingStore.persist.rehydrate(),
    useInputStore.persist.rehydrate(),
  ]);

  // Show the screen that belongs to the part that was read.
  const { parseResult, setScreen } = useInputStore.getState();
  if (useMappingStore.getState().mappingResponse) setScreen('mapping');
  else setScreen(parseResult ? 'confirming' : 'input');
}

/**
 * Fill a reloaded tab whose session was dropped to free space while the tab was
 * open. The copy that replaced it holds the same work.
 */
function reopenDroppedSession(tabId: string): void {
  if (localStorage.getItem(mappingKeyFor(tabId)) !== null) return;
  const copy = readRegistry().find((r) => r.copiedFrom?.dropped && r.copiedFrom.tabId === tabId);
  if (!copy) return;
  registerCopy(copy, tabId, copySessionData(copy.tabId, tabId));
  void Promise.all([
    useMappingStore.persist.rehydrate(),
    useInputStore.persist.rehydrate(),
  ]);
}

/**
 * Hydrate input + mapping stores from a pre-parsed session object.
 *
 * Used by both the file-based session loader (drag-drop / file picker) and the
 * Demo Mode payload loader (Plan 02-03), so the two paths share validation +
 * store-hydration semantics.
 *
 * Returns the validated `SessionFile` on success, or `null` if `validateSession`
 * rejects. Caller is responsible for surfacing an error to the user on null.
 *
 * `onAccepted` runs after validation and before the stores change. Callers stop
 * work on the current session there, so a rejected file leaves it running.
 */
export function loadSessionFromObject(data: unknown, onAccepted?: () => void): SessionFile | null {
  const session = validateSession(expandSession(data));
  if (!session) return null;
  onAccepted?.();

  const inputStore = useInputStore.getState();
  // Set the empty parts too. What the previous session left behind would mix
  // with the loaded one, and the next save would keep the mixture.
  inputStore.setTextInput(session.text_input ?? '');
  inputStore.setSelectedFile(null);
  inputStore.setParseResult(session.parse_result ?? null);
  if (session.screen) inputStore.setScreen(session.screen);

  const mappingStore = useMappingStore.getState();
  mappingStore.resetMapping();
  mappingStore.setTopN(mappingStore.defaultTopN);
  if (session.mapping_response) {
    mappingStore.setMappingResponse(session.mapping_response);

    useMappingStore.setState({
      currentItemIndex: session.current_position ?? 0,
      loadedItemCount: session.mapping_response.items.filter(Boolean).length,
      selections: session.selections ?? {},
      nodeStatuses: session.node_statuses ?? {},
      notes: session.notes ?? {},
      branchStates: session.branch_states ?? {},
      inputBranchStates: session.input_branch_states ?? {},
      branchSortMode: session.branch_sort_mode ?? 'default',
      customBranchOrder: session.custom_branch_order ?? [],
      statusFilter: session.status_filter ?? 'all',
      pipelineMetadata: session.pipeline_metadata ?? null,
      suggestionQueue: session.suggestion_queue ?? [],
      reviewQueue: session.review_queue ?? [],
      uncheckedItems: Array.isArray(session.unchecked_items) ? session.unchecked_items : [],
    });
  }

  return session;
}

export function useSession() {
  const [showSessionPicker, setShowSessionPicker] = useState(false);
  const [rehydrated, setRehydrated] = useState(false);
  const checkedRef = useRef(false);

  // Wait for both stores to rehydrate before checking for session
  useEffect(() => {
    // WR-04: a ?new=1 tab creates both stores with skipHydration: true, so
    // onFinishHydration never fires. Treat skipped hydration as ready so the
    // boot effect (and any consumer gated on `rehydrated`) is never stuck false.
    if (tabIdentity.isNewTab) {
      setRehydrated(true);
      return;
    }

    const unsubs: (() => void)[] = [];
    let mappingReady = false;
    let inputReady = false;

    const check = () => {
      if (mappingReady && inputReady) {
        setRehydrated(true);
      }
    };

    // Zustand persist fires onRehydrateStorage synchronously on subscribe
    const mappingUnsub = useMappingStore.persist.onFinishHydration(() => {
      mappingReady = true;
      check();
    });
    const inputUnsub = useInputStore.persist.onFinishHydration(() => {
      inputReady = true;
      check();
    });

    unsubs.push(mappingUnsub, inputUnsub);

    // Also check if already rehydrated (may have fired before effect ran)
    if (useMappingStore.persist.hasHydrated()) mappingReady = true;
    if (useInputStore.persist.hasHydrated()) inputReady = true;
    check();

    return () => unsubs.forEach((u) => u());
  }, []);

  // Boot resolver — runs once after stores are rehydrated.
  // Implements three branches per RESEARCH.md Pattern 3:
  //   1. isNewTab → fresh tab, stores already skipped hydration (D-01)
  //   2. hasIdentity → refresh path, stores hydrated directly (D-08)
  //   3. else → auto-resume most-recently-modified session under a NEW tabId (D-07, Pitfall 5)
  useEffect(() => {
    if (!rehydrated || checkedRef.current) return;
    checkedRef.current = true;

    // D-01: a fresh ?new=1 tab is already clean. D-08: a refreshed tab has already
    // hydrated from its own keys. Either way the identity is known.
    if (tabIdentity.isNewTab || tabIdentity.hasIdentity) {
      const { tabId } = tabIdentity;
      if (isDamaged(tabId)) {
        openReadableParts(tabId);
        return;
      }
      reopenDroppedSession(tabId);
      void claimSession(tabId).then((claimed) => {
        // The user may have resumed another session in the meantime.
        if (!claimed && activeTabId() === tabId) leaveSharedSession(tabId);
      });
      return;
    }

    // D-07: No identity — auto-resume most-recently-modified session.
    // Work under the shared placeholder keys has already loaded into this tab, so
    // it wins over the registry; with no saved sessions either, the tab stays fresh.
    const registry = readRegistry();
    const input = useInputStore.getState();
    const hasWork =
      useMappingStore.getState().mappingResponse || input.parseResult || input.textInput;
    if (hasWork || registry.length === 0) {
      claimIdentity();
      return;
    }

    // Registry is already sorted descending by updatedAt (upsertRegistry maintains order).
    // COPY under a fresh tabId so no two tabs share an id (Pitfall 5, T-03-06).
    adoptSession(registry[0].tabId);
  }, [rehydrated]);

  // Ctrl+S handler for manual save
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const { mappingResponse } = useMappingStore.getState();
        if (mappingResponse) {
          downloadSession();
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const buildSessionFile = useCallback((): SessionFile => {
    const mapping = useMappingStore.getState();
    const input = useInputStore.getState();
    const llm = useLLMStore.getState();
    const activeConfig = llm.configs[llm.activeProvider];

    const completedCount = Object.values(mapping.nodeStatuses).filter((s) => s === 'completed').length;
    const skippedCount = Object.values(mapping.nodeStatuses).filter((s) => s === 'skipped').length;

    return {
      version: SESSION_VERSION,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
      source_file: input.parseResult?.source_filename ?? null,
      input_format: input.parseResult?.format ?? null,
      total_nodes: mapping.totalItems,
      completed: completedCount,
      skipped: skippedCount,
      current_position: mapping.currentItemIndex,

      provider: llm.activeProvider,
      model: activeConfig?.model ?? null,

      text_input: input.textInput,
      parse_result: input.parseResult,
      mapping_response: mapping.mappingResponse,
      pipeline_metadata: mapping.pipelineMetadata,
      unchecked_items: mapping.uncheckedItems,

      selections: mapping.selections,
      node_statuses: mapping.nodeStatuses,
      notes: mapping.notes,
      screen: input.screen,

      branch_states: mapping.branchStates,
      input_branch_states: mapping.inputBranchStates,
      branch_sort_mode: mapping.branchSortMode,
      custom_branch_order: mapping.customBranchOrder,
      status_filter: mapping.statusFilter,

      suggestion_queue: mapping.suggestionQueue,
      review_queue: mapping.reviewQueue,
    };
  }, []);

  const downloadSession = useCallback(() => {
    const session = buildSessionFile();
    const blob = new Blob([sessionToText(session)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `folio-session-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [buildSessionFile]);

  // clearStores uses the store's current persist key (dynamic, per D-04 namespacing)
  const clearStores = useCallback(() => {
    useMappingStore.getState().resetMapping();
    useInputStore.getState().reset();
    // The stores' own removeItem also cancels a write that is still waiting.
    for (const { name, storage } of [
      useMappingStore.persist.getOptions(),
      useInputStore.persist.getOptions(),
    ]) {
      if (name) storage?.removeItem(name);
    }
    const tabId = activeTabId();
    if (tabId) deleteFromRegistry(tabId);
  }, []);

  // D-01/D-03: Open a fresh tab instantly — no confirmation (T-03-07 guard: pathname only)
  const handleNewTab = useCallback(() => {
    window.open(window.location.pathname + '?new=1', '_blank');
  }, []);

  // D-07b: On-demand session picker state + handlers
  const handleOpenSessionPicker = useCallback(() => {
    setShowSessionPicker(true);
  }, []);

  const handleCloseSessionPicker = useCallback(() => {
    setShowSessionPicker(false);
  }, []);

  // Resume a specific session by tabId: copy its keys into the current tab's namespace,
  // rehydrate both stores, then close the picker (WR-06: shared adoptSession helper).
  const handlePickerResume = useCallback((tabId: string) => {
    adoptSession(tabId);
    setShowSessionPicker(false);
  }, []);

  const handleStartFresh = useCallback(() => {
    clearStores();
  }, [clearStores]);

  const handleDownloadSession = useCallback(() => {
    downloadSession();
  }, [downloadSession]);

  const handleLoadSessionFile = useCallback(async (file: File, onAccepted?: () => void) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const session = loadSessionFromObject(data, onAccepted);
      if (!session) {
        throw new Error('Invalid session file format');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load session file';
      useInputStore.getState().setError(msg);
    }
  }, []);

  const hasActiveSession = useMappingStore((s) => s.mappingResponse !== null);

  return {
    showSessionPicker,
    hasActiveSession,
    handleNewTab,
    handleOpenSessionPicker,
    handleCloseSessionPicker,
    handlePickerResume,
    handleStartFresh,
    handleDownloadSession,
    handleLoadSessionFile,
    loadSessionFromObject,
    downloadSession,
  };
}
