import { useState, useEffect, useRef, useCallback } from 'react';
import {
  parseText, testConnection, fetchModels, probeModels, fetchKnownModels, fetchSyntheticData,
  BRANCH_COLORS, EXCLUDED_BRANCHES, PROVIDER_META, setLocalToken, EXEMPLARS,
  removeEncryptedKey, clearVault, clearDeviceKey,
  triggerOWLUpdateCheck, forceOWLUpdate,
} from '@folio-mapper/core';
import type { BranchSearches, SuggestionEntry, ReviewEntry, LLMProviderType } from '@folio-mapper/core';
import {
  AppShell,
  InputScreen,
  TextInput,
  FileDropZone,
  ConfirmationScreen,
  MappingScreen,
  MappingsView,
  Header,
  LLMSettings,
  ModelChooser,
  BranchOptionsPanel,
  SyntheticDataPanel,
  RestartDialog,
  SessionPickerModal,
  ExportView,
  SuggestionEditModal,
  SubmissionModal,
  ExemplarPanel,
  FolioUpdateModal,
  StalePresetBanner,
} from '@folio-mapper/ui';
import { useInputStore } from './store/input-store';
import { activeTabId, useMappingStore } from './store/mapping-store';
import { useLLMStore } from './store/llm-store';
import { useDemoStore } from './store/demo-store';
import {
  getDemoPayload,
  RUNTIME_PIPELINE_VERSION,
  fetchRuntimeFolioVersion,
  detectStalePreset,
} from './exemplar/demos';
import { loadSessionFromObject } from './hooks/useSession';
import { buildInputHierarchy } from './lib/input-hierarchy';
import { resolveLlmConfig } from './lib/llm-config';
import { useSaveStatus } from './store/session-storage';
import { readRegistry, deleteFromRegistry, renameSession } from './store/session-registry';
import type { SessionRecord } from './store/session-registry';
import { createTabId } from './store/tab-identity';
import { useFileUpload } from './hooks/useFileUpload';
import { useTextDetection } from './hooks/useTextDetection';
import { useFolioWarmup } from './hooks/useFolioWarmup';
import { useMapping } from './hooks/useMapping';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useSession } from './hooks/useSession';
import { useExport } from './hooks/useExport';
import { useSuggestionSubmit } from './hooks/useSuggestionSubmit';
import { useLlamafile } from './hooks/useLlamafile';
import { useEmbeddingStatus } from './hooks/useEmbeddingStatus';
import { useOWLUpdateStatus } from './hooks/useOWLUpdateStatus';
import { useKeyResolution } from './hooks/useKeyResolution';
import { useBrowserKeyPersistence } from './hooks/useBrowserKeyPersistence';

function _formatTimeAgo(isoString: string): string {
  const diff = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function App() {
  const {
    screen: rawScreen,
    textInput,
    selectedFile,
    parseResult,
    isLoading,
    error,
    setTextInput,
    setParseResult,
    setLoading,
    setError,
    goToInput,
    treatAsFlatList,
    includeHeaderRow,
    includeTitle,
    leaveOutHeader,
    setScreen,
    reset: resetInput,
  } = useInputStore();

  // Defensive: if screen is 'confirming' but parseResult is null, fall back to input
  const screen = (rawScreen === 'confirming' && !parseResult) ? 'input' : rawScreen;

  const mappingState = useMappingStore();
  const llmState = useLLMStore();
  const exemplarMode = useDemoStore((s) => s.exemplarMode);
  const toggleExemplarMode = useDemoStore((s) => s.toggleExemplarMode);
  const isDemoSession = useDemoStore((s) => s.isDemoSession);
  const setIsDemoSession = useDemoStore((s) => s.setIsDemoSession);
  const stalePresetWarning = useDemoStore((s) => s.stalePresetWarning);
  const setStalePresetWarning = useDemoStore((s) => s.setStalePresetWarning);
  const dismissStalePresetWarning = useDemoStore((s) => s.dismissStalePresetWarning);
  const { upload } = useFileUpload();
  const { itemCount, isTabular } = useTextDetection(textInput);
  const { loadCandidates, loadPipelineCandidates, loadMissingItems, checkUncheckedItems, loadMandatoryFallback, searchCandidates, cancelBatchLoading } = useMapping();

  // Fetch desktop auth token + hydrate known models on startup
  useEffect(() => {
    const init = async () => {
      // In desktop mode, fetch the local auth token before any API calls
      if (window.desktop?.getLocalToken) {
        const token = await window.desktop.getLocalToken();
        if (token) setLocalToken(token);
      }

      fetchKnownModels()
        .then((models) => llmState.setAllModels(models))
        .catch(() => {}); // graceful — store may already have persisted models
    };
    init();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [showSettings, setShowSettings] = useState(false);
  const [showRestart, setShowRestart] = useState(false);
  const [showFolioModal, setShowFolioModal] = useState(false);
  const [isFolioChecking, setIsFolioChecking] = useState(false);
  const [isFolioUpdating, setIsFolioUpdating] = useState(false);
  const [showLlmWarning, setShowLlmWarning] = useState(false);
  const llmWarningDismissed = useRef(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isGeneratingSynthetic, setIsGeneratingSynthetic] = useState(false);
  const [syntheticError, setSyntheticError] = useState<string | null>(null);
  const [loadingExemplarId, setLoadingExemplarId] = useState<string | null>(null);

  // Derive simplified LLM status for header badge
  const activeConfig = llmState.configs[llmState.activeProvider];
  const llmStatus = (() => {
    if (!activeConfig) return 'none' as const;
    return activeConfig.connectionStatus === 'valid' ? 'connected' as const : 'disconnected' as const;
  })();
  const llmProviderLabel = PROVIDER_META[llmState.activeProvider]?.displayName ?? '';

  // Derive embedding status for header badge
  const embeddingRaw = useEmbeddingStatus();
  const embeddingStatus = (() => {
    if (!embeddingRaw) return 'none' as const;
    if (embeddingRaw.available) return 'ready' as const;
    if (embeddingRaw.error?.toLowerCase().includes('building') || embeddingRaw.error?.toLowerCase().includes('not built')) return 'building' as const;
    return 'unavailable' as const;
  })();
  const embeddingDetail = (() => {
    if (!embeddingRaw) return '';
    if (embeddingRaw.available) {
      return `Semantic search active — ${embeddingRaw.num_concepts?.toLocaleString()} concepts indexed (${embeddingRaw.model})`;
    }
    return embeddingRaw.error || 'Embedding index not available';
  })();

  // Derive FOLIO OWL update status for header badge
  const owlUpdateRaw = useOWLUpdateStatus();
  const folioUpdateStatus = (() => {
    if (!owlUpdateRaw) return 'none' as const;
    return owlUpdateRaw.update_status;
  })();
  const folioUpdateDetail = (() => {
    if (!owlUpdateRaw) return '';
    if (owlUpdateRaw.update_status === 'current' || owlUpdateRaw.update_status === 'updated') {
      const parts = [`${owlUpdateRaw.concept_count.toLocaleString()} concepts`];
      if (owlUpdateRaw.last_check_time) {
        const ago = _formatTimeAgo(owlUpdateRaw.last_check_time);
        parts.push(`Last checked: ${ago}`);
      }
      return parts.join('. ');
    }
    if (owlUpdateRaw.update_status === 'error') {
      return owlUpdateRaw.error || 'Update check failed';
    }
    return '';
  })();

  // Toast on OWL update completion
  const [showOWLUpdateToast, setShowOWLUpdateToast] = useState(false);
  const prevOWLStatus = useRef(owlUpdateRaw?.update_status);
  useEffect(() => {
    const current = owlUpdateRaw?.update_status;
    if (prevOWLStatus.current !== 'updated' && current === 'updated') {
      setShowOWLUpdateToast(true);
      const timer = setTimeout(() => setShowOWLUpdateToast(false), 6000);
      return () => clearTimeout(timer);
    }
    prevOWLStatus.current = current;
  }, [owlUpdateRaw?.update_status]);

  const saveFailed = useSaveStatus((s) => s.failed);
  const sessionUnreadable = useSaveStatus((s) => s.unreadable);

  // Toast banner on valid → invalid transition. Any later change of status ends it.
  const [showDisconnectToast, setShowDisconnectToast] = useState(false);
  const prevConnectionStatus = useRef(activeConfig?.connectionStatus);
  useEffect(() => {
    const current = activeConfig?.connectionStatus;
    const lost = prevConnectionStatus.current === 'valid' && current === 'invalid';
    prevConnectionStatus.current = current;
    setShowDisconnectToast(lost);
    if (!lost) return;
    const timer = setTimeout(() => setShowDisconnectToast(false), 6000);
    return () => clearTimeout(timer);
  }, [activeConfig?.connectionStatus]);

  // Session persistence
  const session = useSession();

  // Local state for on-demand session picker list (refreshes on delete without reopening)
  const [pickerSessions, setPickerSessions] = useState<SessionRecord[]>([]);

  // Seed picker session list whenever the picker opens
  useEffect(() => {
    if (session.showSessionPicker) {
      setPickerSessions(readRegistry());
    }
  }, [session.showSessionPicker]);

  // Export
  const exportState = useExport();

  // Llamafile auto-management (desktop only)
  const llamafile = useLlamafile();
  const llamafileStatus = llamafile.status;

  // Key resolution (env vars, keychain, vault)
  const keyResolution = useKeyResolution();
  const isDesktop = !!window.desktop?.isDesktop;

  // One-time notice when a legacy passphrase vault was cleared during migration.
  const [showMigrationNotice, setShowMigrationNotice] = useState(false);
  useEffect(() => {
    if (keyResolution.legacyVaultCleared) setShowMigrationNotice(true);
  }, [keyResolution.legacyVaultCleared]);

  const handleSaveToKeychain = useCallback(async (provider: LLMProviderType) => {
    const keychain = window.desktop?.keychain;
    if (!keychain) return;
    const key = llmState.configs[provider].apiKey;
    if (!key) return;
    try {
      await keychain.setKey(provider, key);
      llmState.setKeySource(provider, 'keychain');
    } catch (err) {
      console.error('Failed to save to keychain:', err);
    }
  }, [llmState]);

  const { statuses: keySaveStatuses, remember: handleRememberKey,
    ensureSaved: ensureKeySaved, invalidate: invalidateKeySave } = useBrowserKeyPersistence(isDesktop);

  const handleClearSavedKey = useCallback((provider: LLMProviderType) => {
    invalidateKeySave(provider);
    if (isDesktop) {
      window.desktop?.keychain?.deleteKey(provider).catch(() => {});
    } else {
      removeEncryptedKey(provider);
    }
    llmState.updateConfig(provider, { rememberKey: false });
    if (llmState.configs[provider].keySource === 'keychain' || llmState.configs[provider].keySource === 'saved') {
      llmState.setKeySource(provider, llmState.configs[provider].apiKey ? 'manual' : 'none');
    }
  }, [isDesktop, llmState, invalidateKeySave]);

  const handleClearAllSavedKeys = useCallback(() => {
    if (isDesktop) {
      window.desktop?.keychain?.clearAll().catch(() => {});
    } else {
      clearVault();
      void clearDeviceKey();
    }
    // Reset all key sources and rememberKey flags
    const providers = Object.keys(llmState.configs) as LLMProviderType[];
    for (const p of providers) {
      invalidateKeySave(p);
      const cfg = llmState.configs[p];
      if (cfg.keySource === 'keychain' || cfg.keySource === 'saved') {
        llmState.setKeySource(p, cfg.apiKey ? 'manual' : 'none');
      }
      if (cfg.rememberKey) {
        llmState.updateConfig(p, { rememberKey: false });
      }
    }
  }, [isDesktop, llmState, invalidateKeySave]);

  const handleFolioCheck = useCallback(async () => {
    setIsFolioChecking(true);
    try {
      await triggerOWLUpdateCheck();
    } catch (err) {
      console.error('FOLIO update check failed:', err);
    } finally {
      setIsFolioChecking(false);
    }
  }, []);

  const handleFolioForceUpdate = useCallback(async () => {
    setIsFolioUpdating(true);
    try {
      await forceOWLUpdate();
    } catch (err) {
      console.error('FOLIO force update failed:', err);
    } finally {
      setIsFolioUpdating(false);
    }
  }, []);

  // Suggestion queue + submission
  const suggestionSubmit = useSuggestionSubmit();
  const [editingSuggestion, setEditingSuggestion] = useState<SuggestionEntry | null>(null);

  // Mappings view
  const [showMappingsView, setShowMappingsView] = useState(false);

  // Build input hierarchy for MappingsView
  const inputHierarchy = buildInputHierarchy(parseResult);

  const handleSuggestToFolio = useCallback(() => {
    const { mappingResponse, currentItemIndex, notes } = mappingState;
    if (!mappingResponse) return;
    const item = mappingResponse.items[currentItemIndex];
    if (!item) return;

    // Gather top 5 candidates across all branches
    const allCandidates = item.branch_groups.flatMap((g) =>
      g.candidates.map((c) => ({
        iri_hash: c.iri_hash,
        label: c.label,
        iri: c.iri,
        branch: g.branch,
        score: c.score,
      })),
    );
    allCandidates.sort((a, b) => b.score - a.score);
    const top5 = allCandidates.slice(0, 5);

    // Build ancestry context
    const ancestry = parseResult?.items.find((p) => p.index === item.item_index)?.ancestry ?? [];
    const fullContext = ancestry.length > 0
      ? [...ancestry, item.item_text].join(' > ')
      : item.item_text;

    const topCandidate = top5[0];

    const entry: SuggestionEntry = {
      id: createTabId(),
      item_index: currentItemIndex,
      original_input: item.item_text,
      full_input_context: fullContext,
      suggested_label: item.item_text,
      suggested_definition: '',
      suggested_synonyms: [],
      suggested_example: '',
      suggested_parent_class: topCandidate
        ? topCandidate.label
        : '',
      suggested_branch: topCandidate?.branch ?? '',
      nearest_candidates: top5,
      user_note: notes[currentItemIndex] || '',
      flagged_at: new Date().toISOString(),
    };

    mappingState.addSuggestion(entry);
  }, [mappingState, parseResult]);

  const handleFlagForReview = useCallback(() => {
    const { mappingResponse, currentItemIndex } = mappingState;
    if (!mappingResponse) return;
    const item = mappingResponse.items[currentItemIndex];
    if (!item) return;

    const entry: ReviewEntry = {
      id: createTabId(),
      item_index: currentItemIndex,
      item_text: item.item_text,
      flagged_at: new Date().toISOString(),
    };

    mappingState.addReview(entry);
  }, [mappingState]);

  const handleNavigateToItem = useCallback((itemIndex: number) => {
    mappingState.goToItem(itemIndex);
  }, [mappingState]);

  // Full FOLIO branch list for input-page Branch Options panel.
  // Excluded branches (sandbox / standards-compatibility) are hidden here, matching
  // the backend get_all_branches() filter used by the mapping-screen branch list.
  const allFolioBranches = Object.values(BRANCH_COLORS)
    .filter((b) => !EXCLUDED_BRANCHES.has(b.name))
    .map((b) => ({
      name: b.name,
      color: b.color,
    }));

  // Warmup FOLIO when on confirmation screen
  useFolioWarmup();

  // Trigger mandatory fallback when a branch is set to mandatory and has no candidates
  // Searches that run or found nothing. A branch without a match stays empty, so
  // each visit to the item would otherwise repeat the search, and pay for it.
  const fallbackDone = useRef<Set<string>>(new Set());
  // What the open searches and the failed ones say in place of "No candidates found".
  const [branchSearches, setBranchSearches] = useState<Record<string, BranchSearches>>({});
  const { mappingResponse, currentItemIndex, branchStates } = mappingState;
  useEffect(() => {
    if (!mappingResponse || screen !== 'mapping') return;

    const currentItem = mappingResponse.items[currentItemIndex];
    if (!currentItem) return;

    const existingBranchNames = currentItem.branch_groups.map((g) => g.branch);
    const mandatoryMissing = Object.entries(branchStates)
      .filter(([name, state]) => state === 'mandatory' && !existingBranchNames.includes(name))
      .map(([name]) => name);

    // Build LLM config if available (null in demo sessions → no token cost)
    const llmConfig = resolveLlmConfig(llmState.activeProvider, llmState.configs, isDemoSession);

    // Another model may find what this one did not, so it gets its own try.
    const searchKey = (branch: string) =>
      JSON.stringify([
        currentItemIndex,
        currentItem.item_text,
        branch,
        llmConfig?.provider,
        llmConfig?.model,
      ]);
    const toFetch = mandatoryMissing.filter((b) => !fallbackDone.current.has(searchKey(b)));
    if (toFetch.length === 0) return;
    for (const b of toFetch) fallbackDone.current.add(searchKey(b));
    const itemKey = JSON.stringify([currentItemIndex, currentItem.item_text]);
    const setSearchState = (state?: BranchSearches[string]) =>
      setBranchSearches((searches) => {
        const next = { ...searches[itemKey] };
        for (const b of toFetch) {
          if (state) next[b] = state;
          else delete next[b];
        }
        return { ...searches, [itemKey]: next };
      });
    setSearchState('searching');

    loadMandatoryFallback(
      currentItemIndex,
      currentItem.item_text,
      Object.fromEntries(toFetch.map((b) => [b, 'mandatory'])),
      existingBranchNames,
      llmConfig,
    ).then((withoutMatch) => {
      // A later run or model answer replaces the item and drops its matches, so
      // only a branch without a match stays remembered.
      for (const b of toFetch) {
        if (!withoutMatch.includes(b)) fallbackDone.current.delete(searchKey(b));
      }
      setSearchState();
    }).catch(() => {
      // The next visit to the item tries again.
      for (const b of toFetch) fallbackDone.current.delete(searchKey(b));
      setSearchState('failed');
    });
  }, [
    mappingResponse,
    currentItemIndex,
    branchStates,
    screen,
    llmState.activeProvider,
    llmState.configs,
    isDemoSession,
    loadMandatoryFallback,
  ]);

  // Keyboard shortcuts active only on mapping screen
  const { showGoToDialog, setShowGoToDialog, handleGoTo, showShortcutsOverlay, setShowShortcutsOverlay } = useKeyboardShortcuts(
    screen === 'mapping',
    () => exportState.setShowExportModal(true),
    handleSuggestToFolio,
    handleFlagForReview,
  );

  // Track whether current pipeline run is LLM-enhanced (for overlay messaging)
  const [isPipelineRun, setIsPipelineRun] = useState(false);

  const handleTextSubmit = async () => {
    // User-supplied text is real work → clear any demo session, allow the LLM.
    setIsDemoSession(false);
    setLoading(true);
    try {
      const result = await parseText(textInput);
      setParseResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Parse failed');
    }
  };

  // A reload drops the uploaded file, so only a paste can be read again after one.
  const canReadAgain = parseResult?.source_filename
    ? selectedFile?.name === parseResult.source_filename
    : !!textInput.trim();

  const handleChooseColumn = async (column: number) => {
    if (parseResult?.source_filename) {
      if (selectedFile) await upload(selectedFile, column, parseResult.sheet);
      return;
    }
    setLoading(true);
    try {
      setParseResult(await parseText(textInput, column));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Parse failed');
    }
  };

  const handleGenerateSynthetic = async (count: number) => {
    const cfg = llmState.configs[llmState.activeProvider];
    if (cfg?.connectionStatus !== 'valid') return;
    // Synthetic generation is real work → clear any demo session.
    setIsDemoSession(false);
    setSyntheticError(null);
    setIsGeneratingSynthetic(true);
    try {
      const result = await fetchSyntheticData(count, {
        provider: llmState.activeProvider,
        api_key: cfg.apiKey || null,
        base_url: cfg.baseUrl || null,
        model: cfg.model || null,
      });
      setTextInput(result.text);
    } catch (err) {
      setSyntheticError(err instanceof Error ? err.message : 'Synthetic generation failed');
    } finally {
      setIsGeneratingSynthetic(false);
    }
  };

  const handleExemplarSelect = async (id: string) => {
    const exemplar = EXEMPLARS.find((e) => e.id === id);
    if (!exemplar) return;

    if (exemplarMode === 'demo') {
      const payload = await getDemoPayload(id);
      if (payload) {
        setLoadingExemplarId(id);
        try {
          // Results still on their way belong to the session being replaced.
          const session = loadSessionFromObject(payload, cancelBatchLoading);
          if (!session) {
            setError('Demo payload failed validation. Falling back to lean exemplar.');
          } else {
            const runtimeFolio = await fetchRuntimeFolioVersion();
            const warning = detectStalePreset({
              payloadPipelineVersion: (payload.pipeline_version as string | undefined) ?? null,
              payloadFolioVersion: (payload.folio_version as string | undefined) ?? null,
              runtimePipelineVersion: RUNTIME_PIPELINE_VERSION,
              runtimeFolioVersion: runtimeFolio,
            });
            setStalePresetWarning(warning);
            // Mark the displayed session as a demo so all downstream LLM calls
            // (mandatory fallback, search, pipeline) are suppressed — zero cost.
            setIsDemoSession(true);
            return;
          }
        } finally {
          setLoadingExemplarId(null);
        }
      }
      // No bundled payload for this slug → fall through to lean behavior.
    }

    // Real (lean) exemplar parse → genuine work, allow the LLM.
    setIsDemoSession(false);
    setLoadingExemplarId(id);
    setLoading(true);
    setTextInput(exemplar.text);
    try {
      const result = await parseText(exemplar.text);
      setParseResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Parse failed');
    } finally {
      setLoadingExemplarId(null);
    }
  };

  const handleContinue = async () => {
    if (!parseResult) return;

    // Show warning if no LLM connected and user hasn't dismissed it yet
    if (llmStatus !== 'connected' && !llmWarningDismissed.current) {
      setShowLlmWarning(true);
      return;
    }

    await startSearch();
  };

  const mandatoryBranches = Object.entries(mappingState.inputBranchStates)
    .filter(([, state]) => state === 'mandatory')
    .map(([name]) => name);

  const startSearch = async () => {
    if (!parseResult) return;
    setScreen('mapping');

    // Build LLM config if active provider has a valid connection
    // (null in demo sessions → regular symbolic search, no token cost)
    const llmConfig = resolveLlmConfig(llmState.activeProvider, llmState.configs, isDemoSession);

    if (llmConfig) {
      // Full pipeline path (Stage 1.5 now always expands mandatory branches)
      setIsPipelineRun(true);
      try {
        await loadPipelineCandidates(parseResult.items, llmConfig, mandatoryBranches);
      } catch (err) {
        console.error('Pipeline failed:', err);
      }
      setIsPipelineRun(false);
    } else {
      // Regular search path — llmConfig is null, so no LLM enhancement
      await loadCandidates(
        parseResult.items,
        mandatoryBranches.length > 0 ? mandatoryBranches : undefined,
        llmConfig,
      );
    }
  };

  const handleLoadMissing = () => {
    if (!parseResult) return;
    void loadMissingItems(
      parseResult.items,
      mandatoryBranches.length > 0 ? mandatoryBranches : undefined,
      resolveLlmConfig(llmState.activeProvider, llmState.configs, isDemoSession),
    );
  };

  // Items whose results never arrived: a request failed, or the visit ended early.
  const isLoadingItems =
    mappingState.isBatchLoading ||
    mappingState.isLoadingCandidates ||
    mappingState.isPipelineEnhancing;
  const missingItemCount =
    parseResult && mappingState.mappingResponse && !isLoadingItems
      ? mappingState.totalItems - mappingState.mappingResponse.items.filter(Boolean).length
      : 0;

  const uncheckedCount = isLoadingItems ? 0 : mappingState.uncheckedItems.length;
  const handleCheckAgain = () => {
    const llmConfig = resolveLlmConfig(llmState.activeProvider, llmState.configs, isDemoSession);
    if (!parseResult || !llmConfig) setShowSettings(true);
    else void checkUncheckedItems(parseResult.items, llmConfig, mandatoryBranches);
  };

  const handleContinueAnyway = () => {
    llmWarningDismissed.current = true;
    setShowLlmWarning(false);
    handleContinue();
  };

  const handleConfigureLlm = () => {
    setShowLlmWarning(false);
    setShowSettings(true);
  };

  // "Edit" keeps the review, so the confirmation screen can lead back to it.
  const reviewed = mappingState.mappingResponse;
  const existingReview =
    !reviewed || !parseResult
      ? null
      : reviewed.total_items === parseResult.items.length &&
          parseResult.items.every((item, i) => {
            const result = reviewed.items[i];
            return !result || result.item_text === item.text;
          })
        ? 'same-items'
        : 'other-items';

  const handleEditFromMapping = () => {
    setScreen('confirming');
  };

  const handleSearch = async (query: string) => {
    setIsSearching(true);
    try {
      // null in demo sessions → free symbolic search, no token cost
      const llmConfig = resolveLlmConfig(llmState.activeProvider, llmState.configs, isDemoSession);
      const matches = await searchCandidates(query, mappingState.currentItemIndex, llmConfig);
      return matches === 0 ? `FOLIO has no match for “${query}”.` : null;
    } catch {
      return 'The search failed. Check your connection, then try again.';
    } finally {
      setIsSearching(false);
    }
  };

  // A resumed session is real work, not a demo, and must not receive results
  // still on their way for the session it replaces.
  const handlePickerResume = (tabId: string) => {
    cancelBatchLoading();
    setIsDemoSession(false);
    session.handlePickerResume(tabId);
  };

  // Session file load handler for input screen
  const handleSessionFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      session.handleLoadSessionFile(file, () => {
        cancelBatchLoading();
        // A user-loaded session is real work, not a demo → allow the LLM.
        setIsDemoSession(false);
      });
    }
    // Reset input so re-selecting same file triggers change
    e.target.value = '';
  };

  const settingsModal = showSettings && (
    <LLMSettings
      activeProvider={llmState.activeProvider}
      configs={llmState.configs}
      modelsByProvider={llmState.modelsByProvider}
      isDesktop={isDesktop}
      llamafileStatus={llamafileStatus}
      llamafileModels={llamafile.models}
      onDownloadModel={llamafile.downloadModel}
      onDeleteModel={llamafile.deleteModel}
      onSetActiveModel={llamafile.setActiveModel}
      onSetActiveProvider={llmState.setActiveProvider}
      onUpdateConfig={llmState.updateConfig}
      onSetConnectionStatus={llmState.setConnectionStatus}
      onModelsLoaded={llmState.setModelsForProvider}
      onSaveToKeychain={isDesktop ? handleSaveToKeychain : undefined}
      onRememberKey={!isDesktop ? handleRememberKey : undefined}
      onEnsureKeySaved={!isDesktop ? ensureKeySaved : undefined}
      keySaveStatuses={keySaveStatuses}
      onClearSavedKey={handleClearSavedKey}
      onClearAllSavedKeys={handleClearAllSavedKeys}
      onClose={() => setShowSettings(false)}
      testConnection={testConnection}
      fetchModels={fetchModels}
      probeModels={probeModels}
    />
  );

  const saveFailedBanner = saveFailed && (
    <div
      role="alert"
      className="flex items-center justify-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800"
    >
      <span>
        This browser has no room left to save your session. Download it to keep your latest work.
      </span>
      <button
        onClick={session.downloadSession}
        className="shrink-0 rounded border border-red-300 px-2 py-1 font-medium hover:bg-red-100"
      >
        Download session
      </button>
    </div>
  );

  const unreadableBanner = sessionUnreadable && (
    <div
      role="alert"
      className="flex items-center justify-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800"
    >
      <span>
        A saved session could not be read in full. It stays in this browser, and new work saves
        separately.
      </span>
      <button
        onClick={() => useSaveStatus.setState({ unreadable: false })}
        className="shrink-0 rounded border border-amber-300 px-2 py-1 font-medium hover:bg-amber-100"
      >
        Dismiss
      </button>
    </div>
  );

  const handleStartOver = () => {
    setShowRestart(false);
    cancelBatchLoading();
    mappingState.resetMapping();
    resetInput();
    setIsPipelineRun(false);
    setIsDemoSession(false);
  };

  const handlePickerDelete = (tabId: string) => {
    if (tabId === activeTabId()) {
      // Left on screen, the session would save itself again in part.
      handleStartOver();
      session.handleCloseSessionPicker();
    }
    deleteFromRegistry(tabId);
    setPickerSessions(readRegistry());
  };

  // Mapping screen uses full-width layout (no centering/padding)
  if (screen === 'mapping') {
    return (
      <div className="flex h-screen flex-col overflow-hidden">
        <Header
          onOpenSettings={() => setShowSettings(true)}
          onOpenFolioModal={() => setShowFolioModal(true)}
          onRestart={() => setShowRestart(true)}
          onSaveSession={session.downloadSession}
          onOpenExport={() => exportState.setShowExportModal(true)}
          onNewTab={session.handleNewTab}
          onOpenSessionPicker={session.handleOpenSessionPicker}
          llmStatus={llmStatus}
          llmProviderLabel={llmProviderLabel}
          embeddingStatus={embeddingStatus}
          embeddingDetail={embeddingDetail}
          folioUpdateStatus={folioUpdateStatus}
          folioUpdateDetail={folioUpdateDetail}
        />
        {showRestart && (
          <RestartDialog
            totalItems={mappingState.totalItems || (parseResult?.items.length ?? 0)}
            onRestart={handleStartOver}
            onClose={() => setShowRestart(false)}
          />
        )}
        {saveFailedBanner}
        {unreadableBanner}
        {showDisconnectToast && (
          <div className="flex items-center justify-center gap-2 bg-amber-50 px-4 py-2 text-sm text-amber-800 border-b border-amber-200">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            LLM connection lost — falling back to local search
            <button
              onClick={() => setShowDisconnectToast(false)}
              className="ml-2 text-amber-600 hover:text-amber-800"
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}
        {showOWLUpdateToast && (
          <div className="flex items-center justify-center gap-2 bg-green-50 px-4 py-2 text-sm text-green-800 border-b border-green-200">
            <span className="h-2 w-2 rounded-full bg-green-500" />
            FOLIO ontology updated — {owlUpdateRaw?.concept_count.toLocaleString()} concepts loaded
            <button
              onClick={() => setShowOWLUpdateToast(false)}
              className="ml-2 text-green-600 hover:text-green-800"
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}
        {missingItemCount > 0 && (
          <div
            role="status"
            className="flex items-center justify-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800"
          >
            <span>
              {missingItemCount} of {mappingState.totalItems} items have no results yet.
              {mappingState.batchLoadingError && ` The last request failed: ${mappingState.batchLoadingError}`}
            </span>
            <button
              onClick={handleLoadMissing}
              className="shrink-0 rounded border border-amber-300 px-2 py-1 font-medium hover:bg-amber-100"
            >
              Load missing items
            </button>
          </div>
        )}
        {stalePresetWarning && (
          <StalePresetBanner
            payloadPipelineVersion={stalePresetWarning.payloadPipelineVersion}
            payloadFolioVersion={stalePresetWarning.payloadFolioVersion}
            runtimePipelineVersion={stalePresetWarning.runtimePipelineVersion}
            runtimeFolioVersion={stalePresetWarning.runtimeFolioVersion}
            onDismiss={dismissStalePresetWarning}
          />
        )}
        {/* Always present: screen readers announce changes in a status that already exists. */}
        <div role="status">
          {uncheckedCount > 0 && (
            <div className="flex items-center justify-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
              <p>
                The model did not check {uncheckedCount} of {mappingState.totalItems} items.
                Those items show search matches only.
              </p>
              {parseResult && (
                <button
                  onClick={handleCheckAgain}
                  className="shrink-0 rounded border border-amber-300 px-2 py-1 font-medium hover:bg-amber-100"
                >
                  {llmStatus === 'connected' ? 'Check again' : 'Connect model'}
                </button>
              )}
            </div>
          )}
        </div>
        {settingsModal}
        {showFolioModal && owlUpdateRaw && (
          <FolioUpdateModal
            status={owlUpdateRaw}
            onCheck={handleFolioCheck}
            onForceUpdate={handleFolioForceUpdate}
            onClose={() => setShowFolioModal(false)}
            isChecking={isFolioChecking}
            isUpdating={isFolioUpdating}
          />
        )}
        {session.showSessionPicker && (
          <SessionPickerModal
            sessions={pickerSessions}
            currentTabId={activeTabId() ?? ''}
            onResume={handlePickerResume}
            onDelete={handlePickerDelete}
            onRename={(tabId, name) => {
              renameSession(tabId, name);
              setPickerSessions(readRegistry());
            }}
            onStartNew={session.handleNewTab}
            onClose={session.handleCloseSessionPicker}
          />
        )}
        {showMappingsView && mappingState.mappingResponse && (
          <MappingsView
            inputHierarchy={inputHierarchy}
            mappingResponse={mappingState.mappingResponse}
            selections={mappingState.selections}
            branchStates={mappingState.branchStates}
            onClose={() => setShowMappingsView(false)}
          />
        )}
        {exportState.showExportModal && (
          <ExportView
            totalItems={mappingState.totalItems}
            completedCount={Object.values(mappingState.nodeStatuses).filter((s) => s === 'completed').length}
            onExport={exportState.handleExport}
            onFetchTreeData={exportState.handleFetchTreeData}
            onClose={() => exportState.setShowExportModal(false)}
            isExporting={exportState.isExporting}
            branchSortMode={mappingState.branchSortMode}
            customBranchOrder={mappingState.customBranchOrder}
          />
        )}
        {editingSuggestion && (
          <SuggestionEditModal
            entry={editingSuggestion}
            onSave={(id, updates) => {
              mappingState.updateSuggestion(id, updates);
              setEditingSuggestion(null);
            }}
            onClose={() => setEditingSuggestion(null)}
          />
        )}
        {suggestionSubmit.showSubmissionModal && mappingState.suggestionQueue.length > 0 && (() => {
          const content = suggestionSubmit.getIssueContent();
          return (
            <SubmissionModal
              issueTitle={content.title}
              issueBody={content.body}
              onCopyAndOpen={suggestionSubmit.handleCopyAndOpen}
              onSubmitWithToken={suggestionSubmit.handleSubmitWithToken}
              submissionResult={suggestionSubmit.submissionResult}
              submissionError={suggestionSubmit.submissionError}
              pasteNotice={suggestionSubmit.pasteNotice}
              isSubmitting={suggestionSubmit.isSubmitting}
              onClose={() => suggestionSubmit.setShowSubmissionModal(false)}
            />
          );
        })()}
        {mappingState.mappingResponse ? (
          <MappingScreen
            mappingResponse={mappingState.mappingResponse}
            currentItemIndex={mappingState.currentItemIndex}
            totalItems={mappingState.totalItems}
            selections={mappingState.selections}
            nodeStatuses={mappingState.nodeStatuses}
            topN={mappingState.topN ?? 5}
            defaultTopN={mappingState.defaultTopN ?? 5}
            branchStates={mappingState.branchStates}
            allBranches={
              mappingState.mappingResponse.branches_available.map((b) => ({
                name: b.name,
                color: b.color,
              }))
            }
            selectedCandidateIri={mappingState.selectedCandidateIri}
            prescanSegments={null}
            folioStatus={mappingState.folioStatus}
            isLoadingCandidates={mappingState.isLoadingCandidates}
            showGoToDialog={showGoToDialog}
            showShortcutsOverlay={showShortcutsOverlay}
            notes={mappingState.notes}
            statusFilter={mappingState.statusFilter}
            isPipeline={isPipelineRun}
            pipelineItemCount={parseResult?.items.length ?? 0}
            onPrev={mappingState.prevItem}
            onNext={mappingState.nextItem}
            onSkip={mappingState.skipItem}
            onUnskip={mappingState.unskipItem}
            onGoTo={handleGoTo}
            onOpenGoTo={() => setShowGoToDialog(true)}
            onCloseGoTo={() => setShowGoToDialog(false)}
            onCloseShortcuts={() => setShowShortcutsOverlay(false)}
            onAcceptAll={mappingState.acceptAllDefaults}
            onEdit={handleEditFromMapping}
            onToggleCandidate={(iriHash) =>
              mappingState.toggleCandidate(mappingState.currentItemIndex, iriHash)
            }
            onSelectForDetail={mappingState.selectCandidateForDetail}
            onSetBranchState={mappingState.setBranchState}
            onTopNChange={(n: number) => mappingState.setTopN(n)}
            onDefaultTopNChange={(n: number) => mappingState.setDefaultTopN(n)}
            branchSortMode={mappingState.branchSortMode}
            customBranchOrder={mappingState.customBranchOrder}
            onSetBranchSortMode={mappingState.setBranchSortMode}
            onSetCustomBranchOrder={mappingState.setCustomBranchOrder}
            onSearch={handleSearch}
            isSearching={isSearching}
            onSetNote={mappingState.setNote}
            onStatusFilterChange={mappingState.setStatusFilter}
            onShowShortcuts={() => setShowShortcutsOverlay(true)}
            onExport={() => exportState.setShowExportModal(true)}
            onMappings={() => setShowMappingsView(true)}
            suggestionQueue={mappingState.suggestionQueue}
            onSuggestToFolio={handleSuggestToFolio}
            onRemoveSuggestion={mappingState.removeSuggestion}
            onEditSuggestion={(entry) => setEditingSuggestion(entry)}
            reviewQueue={mappingState.reviewQueue}
            onFlagForReview={handleFlagForReview}
            onRemoveReview={mappingState.removeReview}
            onNavigateToItem={handleNavigateToItem}
            searchFilterHashes={mappingState.searchFilterHashes}
            onClearSearchFilter={mappingState.clearSearchFilter}
            loadedItemCount={mappingState.loadedItemCount}
            isBatchLoading={mappingState.isBatchLoading}
            batchLoadingError={mappingState.batchLoadingError}
            isPipelineEnhancing={mappingState.isPipelineEnhancing}
            branchSearches={
              branchSearches[
                JSON.stringify([currentItemIndex, mappingResponse?.items[currentItemIndex]?.item_text])
              ]
            }
            checkedItemCount={mappingState.totalItems - mappingState.uncheckedItems.length}
            onOpenSubmission={() => {
              suggestionSubmit.resetSubmission();
              suggestionSubmit.setShowSubmissionModal(true);
            }}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <div className="text-center">
              {mappingState.isLoadingCandidates ? (
                <>
                  <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-2 border-gray-300 border-t-blue-600" />
                  <p className="text-sm text-gray-500">
                    Loading FOLIO ontology and searching for candidates...
                  </p>
                </>
              ) : (
                <p className="text-sm text-gray-700" role="alert">
                  The search did not finish. Your items are still here.
                </p>
              )}
              {mappingState.error && (
                <p className="mt-2 text-sm text-red-600">{mappingState.error}</p>
              )}
              {!mappingState.isLoadingCandidates && parseResult && (
                <button
                  onClick={() => void startSearch()}
                  className="mr-2 mt-4 rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700"
                >
                  Try again
                </button>
              )}
              <button
                onClick={() => setShowRestart(true)}
                className="mt-4 rounded bg-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-300"
              >
                Start Over
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <AppShell onOpenSettings={() => setShowSettings(true)} onOpenFolioModal={() => setShowFolioModal(true)} onNewTab={session.handleNewTab} onOpenSessionPicker={session.handleOpenSessionPicker} llmStatus={llmStatus} llmProviderLabel={llmProviderLabel} embeddingStatus={embeddingStatus} embeddingDetail={embeddingDetail} folioUpdateStatus={folioUpdateStatus} folioUpdateDetail={folioUpdateDetail}>
      {saveFailedBanner}
      {unreadableBanner}
      {settingsModal}
      {showMigrationNotice && (
        <div className="flex items-center justify-center gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-800">
          <span className="h-2 w-2 rounded-full bg-blue-500" />
          Saved API keys are now passwordless — re-enter your key once in Settings and it&apos;ll persist automatically.
          <button
            onClick={() => setShowMigrationNotice(false)}
            className="ml-2 text-blue-600 hover:text-blue-800"
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      )}
      {showFolioModal && owlUpdateRaw && (
        <FolioUpdateModal
          status={owlUpdateRaw}
          onCheck={handleFolioCheck}
          onForceUpdate={handleFolioForceUpdate}
          onClose={() => setShowFolioModal(false)}
          isChecking={isFolioChecking}
          isUpdating={isFolioUpdating}
        />
      )}
      {session.showSessionPicker && (
        <SessionPickerModal
          sessions={pickerSessions}
          currentTabId={activeTabId() ?? ''}
          onResume={handlePickerResume}
          onDelete={handlePickerDelete}
          onRename={(tabId, name) => {
            renameSession(tabId, name);
            setPickerSessions(readRegistry());
          }}
          onStartNew={session.handleNewTab}
          onClose={session.handleCloseSessionPicker}
        />
      )}

      {screen === 'input' && (
        <InputScreen
          fileDropZone={
            <FileDropZone
              onFile={(file) => {
                // An uploaded file is real work, so end any demo and allow the LLM.
                setIsDemoSession(false);
                void upload(file);
              }}
              isLoading={isLoading}
              selectedFileName={selectedFile?.name}
            />
          }
          textInput={
            <TextInput
              value={textInput}
              onChange={setTextInput}
              itemCount={itemCount}
              onSubmit={handleTextSubmit}
              disabled={isLoading}
              isTabular={isTabular}
            />
          }
          exemplarPanel={
            <ExemplarPanel
              exemplars={EXEMPLARS}
              isLoading={loadingExemplarId !== null}
              loadingId={loadingExemplarId}
              onSelect={handleExemplarSelect}
              exemplarMode={exemplarMode}
              onToggleMode={toggleExemplarMode}
            />
          }
          syntheticDataPanel={
            <SyntheticDataPanel
              llmConnected={llmStatus === 'connected'}
              isGenerating={isGeneratingSynthetic}
              error={syntheticError}
              onGenerate={handleGenerateSynthetic}
              onOpenSettings={() => setShowSettings(true)}
            />
          }
          branchOptions={
            <BranchOptionsPanel
              allBranches={allFolioBranches}
              branchStates={mappingState.inputBranchStates}
              branchSortMode={mappingState.branchSortMode}
              onSetBranchState={mappingState.setInputBranchState}
              onSetBranchSortMode={mappingState.setBranchSortMode}
            />
          }
          error={error}
          modelChooser={
            <ModelChooser
              isDesktop={isDesktop}
              keySaveStatuses={keySaveStatuses}
              activeProvider={llmState.activeProvider}
              configs={llmState.configs}
              modelsByProvider={llmState.modelsByProvider}
              llamafileStatus={llamafileStatus}
              llamafileModels={llamafile.models}
              onDownloadModel={llamafile.downloadModel}
              onDeleteModel={llamafile.deleteModel}
              onSetActiveModel={llamafile.setActiveModel}
              onSetActiveProvider={llmState.setActiveProvider}
              onUpdateConfig={llmState.updateConfig}
              onSetConnectionStatus={llmState.setConnectionStatus}
              onModelsLoaded={llmState.setModelsForProvider}
              testConnection={testConnection}
              fetchModels={fetchModels}
            />
          }
          sessionFileInput={
            <label className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 focus-within:outline focus-within:outline-2 focus-within:outline-blue-600">
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
              Resume Session
              <input
                type="file"
                accept=".json"
                onChange={handleSessionFileSelect}
                // A hidden input is out of the keyboard's reach.
                className="sr-only"
              />
            </label>
          }
        />
      )}

      {screen === 'confirming' && parseResult && (
        <>
          <ConfirmationScreen
            result={parseResult}
            onEdit={goToInput}
            onContinue={handleContinue}
            onTreatAsFlat={treatAsFlatList}
            onIncludeHeaderRow={includeHeaderRow}
            onIncludeTitle={includeTitle}
            onLeaveOutHeader={leaveOutHeader}
            onChooseColumn={canReadAgain ? handleChooseColumn : undefined}
            onChooseSheet={
              canReadAgain && selectedFile
                ? (sheet) => void upload(selectedFile, undefined, sheet)
                : undefined
            }
            isLoading={isLoading}
            error={error}
            existingReview={existingReview}
            onResumeReview={() => setScreen('mapping')}
          />
          {showLlmWarning && (
            <div className="mt-4 w-full max-w-2xl mx-auto rounded-lg border border-amber-300 bg-amber-50 p-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 text-amber-600" aria-hidden="true">&#9888;</span>
                <div className="flex-1">
                  <p className="text-sm font-medium text-amber-900">No LLM Connected</p>
                  <p className="mt-1 text-sm text-amber-700">
                    Results will use keyword matching only and may be significantly less accurate.
                  </p>
                  <div className="mt-3 flex gap-3">
                    <button
                      onClick={handleConfigureLlm}
                      className="rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700"
                    >
                      Configure LLM
                    </button>
                    <button
                      onClick={handleContinueAnyway}
                      disabled={isLoading}
                      className="rounded-md border border-amber-300 px-3 py-1.5 text-sm font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Continue Anyway
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
