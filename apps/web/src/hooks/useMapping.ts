import { useCallback, useRef } from 'react';
import {
  fetchCandidates,
  fetchMandatoryFallback,
  fetchPipelineCandidates,
} from '@folio-mapper/core';
import type {
  BranchState,
  LLMProviderType,
  ParseItem,
  PipelineItemMetadata,
  PipelineRequestConfig,
} from '@folio-mapper/core';
import { useMappingStore } from '../store/mapping-store';
import { useLLMStore } from '../store/llm-store';

/** Progressive batch sizes: 1, 2, 4, 8, then cap at 16.
 *  Ensures item 2 arrives almost immediately after item 1. */
const BATCH_SEQUENCE = [1, 2, 4, 8, 16];

/** One failed item can be a timeout or a refused text. Two in a row are the provider. */
const MAX_UNANSWERED_ITEMS = 2;

/** One failed request can be one bad batch. Two in a row are the server. */
const MAX_FAILED_REQUESTS = 2;

/** True for an item that was sent to the LLM provider and got no answer. */
function isUnanswered(item: PipelineItemMetadata): boolean {
  return item.stage3_judged_count > 0 && !!item.judge_unavailable;
}

/** Count the judged items of a batch, and those the LLM provider answered. */
function countAnswers(metadata: PipelineItemMetadata[]): { sent: number; answered: number } {
  const sent = metadata.filter((item) => item.stage3_judged_count > 0);
  return { sent: sent.length, answered: sent.filter((item) => !isUnanswered(item)).length };
}

/**
 * Hook to trigger candidate fetching and initialize mapping state.
 * Loads the first item immediately, then remaining items in background batches.
 */
export function useMapping() {
  const {
    startMapping,
    appendMappingItems,
    setBatchLoading,
    setPipelineEnhancing,
    setLoadingCandidates,
    setError,
    mergeFallbackResults,
    mergeSearchResults,
  } = useMappingStore();

  const abortRef = useRef<AbortController | null>(null);

  const stopBatchLoading = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setBatchLoading(false);
    setPipelineEnhancing(false);
    setLoadingCandidates(false);
  }, [setBatchLoading, setPipelineEnhancing, setLoadingCandidates]);

  // A search runs beside the batches. Its answer names only a row number, which
  // means another item once another list takes the place of this one.
  const listRef = useRef(0);
  /** Stop everything that is still on its way for the current list. */
  const cancelBatchLoading = useCallback(() => {
    listRef.current++;
    stopBatchLoading();
  }, [stopBatchLoading]);

  const loadCandidates = useCallback(
    async (items: ParseItem[], mandatoryBranches?: string[], llmConfig?: PipelineRequestConfig | null) => {
      // Cancel any in-flight batches from a previous run
      cancelBatchLoading();

      // Register the run before its first request, so that leaving or restarting
      // while that request is open also discards its answer.
      const controller = new AbortController();
      abortRef.current = controller;

      setLoadingCandidates(true);
      setError(null);

      try {
        // Batch 1: first item only — show mapping screen immediately
        const firstBatch = items.slice(0, 1);
        const response = await fetchCandidates(firstBatch, 0, 10, mandatoryBranches, llmConfig);
        if (controller.signal.aborted) return;
        startMapping(response, items.length);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load candidates');
        setLoadingCandidates(false);
        return;
      }

      // Remaining items in background batches
      if (items.length <= 1) {
        setBatchLoading(false);
        return;
      }

      const remaining = items.slice(1);

      let offset = 0;
      let step = 0;
      while (offset < remaining.length) {
        if (controller.signal.aborted) break;

        const size = BATCH_SEQUENCE[Math.min(step, BATCH_SEQUENCE.length - 1)];
        const batch = remaining.slice(offset, offset + size);
        try {
          const response = await fetchCandidates(batch, 0, 10, mandatoryBranches, llmConfig);
          if (controller.signal.aborted) break;
          appendMappingItems(response.items);
        } catch (err) {
          if (controller.signal.aborted) break;
          // Non-fatal: log and continue with next batch
          console.warn('Batch loading error:', err);
          setBatchLoading(true, err instanceof Error ? err.message : 'Batch loading error');
        }
        offset += size;
        step++;
      }

      if (!controller.signal.aborted) {
        setBatchLoading(false);
      }
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    },
    [startMapping, appendMappingItems, setBatchLoading, setLoadingCandidates, setError, cancelBatchLoading],
  );

  /** Send items to the model in batches, and add its answers to the results. */
  const runPipeline = useCallback(
    async (
      items: ParseItem[],
      llmConfig: PipelineRequestConfig,
      branches: string[],
      controller: AbortController,
    ) => {
      setPipelineEnhancing(true);

      let offset = 0;
      let step = 0;
      let unanswered = 0;
      let everAnswered = false;
      let failedInARow = 0;
      while (offset < items.length) {
        const size = BATCH_SEQUENCE[Math.min(step, BATCH_SEQUENCE.length - 1)];
        const batch = items.slice(offset, offset + size);
        try {
          const response = await fetchPipelineCandidates(batch, llmConfig, 0, 10, branches);
          if (controller.signal.aborted) return;
          const { sent, answered } = countAnswers(response.pipeline_metadata);
          unanswered = answered > 0 ? 0 : unanswered + sent;
          everAnswered ||= answered > 0;
          if (unanswered >= MAX_UNANSWERED_ITEMS) {
            // The server answers even when the provider does not. More batches would
            // fail the same way, so say so and keep the keyword results.
            useLLMStore.getState().setConnectionStatus(llmConfig.provider as LLMProviderType, 'invalid');
            break;
          }
          failedInARow = 0;
          appendMappingItems(response.mapping.items, response.pipeline_metadata);
          // The server also answers for an item that the provider did not check.
          const missed = new Set(
            response.pipeline_metadata.filter(isUnanswered).map((item) => item.item_index),
          );
          const checked = new Set(
            batch.map((item) => item.index).filter((index) => !missed.has(index)),
          );
          useMappingStore.setState(({ uncheckedItems }) => ({
            uncheckedItems: uncheckedItems.filter((index) => !checked.has(index)),
          }));
        } catch (err) {
          if (controller.signal.aborted) return;
          // Pipeline enhancement failed — symbolic results remain. Not fatal.
          console.warn('Pipeline enhancement error:', err);
          // Mark provider as invalid if first batch fails
          if (offset === 0) {
            useLLMStore.getState().setConnectionStatus(llmConfig.provider as LLMProviderType, 'invalid');
            break;
          }
          if (++failedInARow >= MAX_FAILED_REQUESTS) break;
        }
        offset += size;
        step++;
      }
      // A list too short for the check above still has to report the failure.
      if (unanswered > 0 && !everAnswered) {
        useLLMStore.getState().setConnectionStatus(llmConfig.provider as LLMProviderType, 'invalid');
      }
      setPipelineEnhancing(false);
      abortRef.current = null;
    },
    [appendMappingItems, setPipelineEnhancing],
  );

  const loadPipelineCandidates = useCallback(
    async (items: ParseItem[], llmConfig: PipelineRequestConfig, mandatoryBranches?: string[]) => {
      // Cancel any in-flight batches from a previous run
      cancelBatchLoading();

      // Register the run before its first request, so that leaving or restarting
      // while that request is open also discards its answer.
      const controller = new AbortController();
      abortRef.current = controller;

      setLoadingCandidates(true);
      setError(null);

      const branches = mandatoryBranches ?? [];

      // Phase 1: Load symbolic (keyword + embedding) results IMMEDIATELY
      // so the user sees candidates while the LLM pipeline runs in the background.
      try {
        const firstBatch = items.slice(0, 1);
        const symbolicResponse = await fetchCandidates(firstBatch, 0, 10, branches, llmConfig);
        if (controller.signal.aborted) return;
        startMapping(symbolicResponse, items.length);
        // Each batch below removes the items that the model checked, so a run that
        // stops early leaves the right ones.
        useMappingStore.setState({ uncheckedItems: items.map((item) => item.index) });
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load candidates');
        setLoadingCandidates(false);
        return;
      }

      // Load remaining items via symbolic search in background batches
      if (items.length > 1) {
        const remaining = items.slice(1);
        let offset = 0;
        let step = 0;
        while (offset < remaining.length) {
          if (controller.signal.aborted) break;
          const size = BATCH_SEQUENCE[Math.min(step, BATCH_SEQUENCE.length - 1)];
          const batch = remaining.slice(offset, offset + size);
          try {
            const response = await fetchCandidates(batch, 0, 10, branches, llmConfig);
            if (controller.signal.aborted) break;
            appendMappingItems(response.items);
          } catch (err) {
            if (controller.signal.aborted) break;
            console.warn('Symbolic batch loading error:', err);
          }
          offset += size;
          step++;
        }
      }

      if (controller.signal.aborted) return;
      setBatchLoading(false);

      // Phase 2: Enhance ALL items with LLM pipeline in background.
      // Symbolic results are already visible — pipeline upgrades scores and adds LLM-found candidates.
      await runPipeline(items, llmConfig, branches, controller);
    },
    [startMapping, appendMappingItems, setBatchLoading, setLoadingCandidates, setError, cancelBatchLoading, runPipeline],
  );

  /** Send the items that the model did not check to it again. */
  const checkUncheckedItems = useCallback(
    async (items: ParseItem[], llmConfig: PipelineRequestConfig, mandatoryBranches?: string[]) => {
      stopBatchLoading();
      const { uncheckedItems } = useMappingStore.getState();
      const controller = new AbortController();
      abortRef.current = controller;
      await runPipeline(
        items.filter((item) => uncheckedItems.includes(item.index)),
        llmConfig,
        mandatoryBranches ?? [],
        controller,
      );
    },
    [stopBatchLoading, runPipeline],
  );

  /**
   * Load every item that has no results, after a failed request or a visit that
   * ended early. One bad row must not hold back the others, so it goes on after
   * a failure, but it stops when the server looks unreachable.
   */
  const loadMissingItems = useCallback(
    async (items: ParseItem[], mandatoryBranches?: string[], llmConfig?: PipelineRequestConfig | null) => {
      stopBatchLoading();
      const loaded = useMappingStore.getState().mappingResponse?.items ?? [];
      const missing = items.filter((item) => !loaded[item.index]);
      const controller = new AbortController();
      abortRef.current = controller;
      setBatchLoading(true);

      let failure: string | undefined;
      let failuresInARow = 0;
      let offset = 0;
      for (let step = 0; offset < missing.length && failuresInARow < 3; step++) {
        const size = BATCH_SEQUENCE[Math.min(step, BATCH_SEQUENCE.length - 1)];
        const batch = missing.slice(offset, offset + size);
        offset += size;
        try {
          const response = await fetchCandidates(batch, 0, 10, mandatoryBranches, llmConfig);
          if (controller.signal.aborted) return;
          appendMappingItems(response.items);
          failuresInARow = 0;
        } catch (err) {
          if (controller.signal.aborted) return;
          failuresInARow++;
          failure = err instanceof Error ? err.message : 'Failed to load candidates';
        }
      }
      setBatchLoading(false, failure);
      abortRef.current = null;
    },
    [appendMappingItems, setBatchLoading, stopBatchLoading],
  );

  /** Returns the branches that the search answered without a match. Throws when it fails. */
  const loadMandatoryFallback = useCallback(
    async (
      itemIndex: number,
      itemText: string,
      branchStates: Record<string, BranchState>,
      existingBranchNames: string[],
      llmConfig?: PipelineRequestConfig | null,
    ) => {
      // Find mandatory branches that have no existing candidates for this item
      const mandatoryWithNoCandidates = Object.entries(branchStates)
        .filter(([name, state]) => state === 'mandatory' && !existingBranchNames.includes(name))
        .map(([name]) => name);

      if (mandatoryWithNoCandidates.length === 0) return [];

      const response = await fetchMandatoryFallback(
        itemText,
        itemIndex,
        mandatoryWithNoCandidates,
        llmConfig,
      );
      // The answer belongs to the item's text. It still fits when the user searches the
      // same list again, and no second request asks for it then.
      const row = useMappingStore.getState().mappingResponse?.items[response.item_index];
      if (row?.item_text !== itemText) return [];
      mergeFallbackResults(response.item_index, response.fallback_results);
      const found = response.fallback_results.filter((r) => r.candidates.length > 0);
      return mandatoryWithNoCandidates.filter((b) => !found.some((r) => r.branch === b));
    },
    [mergeFallbackResults],
  );

  /** Returns the number of matches. */
  const searchCandidates = useCallback(
    async (query: string, itemIndex: number, llmConfig?: PipelineRequestConfig | null) => {
      const syntheticItem: ParseItem = { text: query, index: 0, ancestry: [] };
      const list = listRef.current;

      const response = llmConfig
        ? (await fetchPipelineCandidates([syntheticItem], llmConfig, 0, 10)).mapping
        : await fetchCandidates([syntheticItem], 0, 10);
      if (list === listRef.current) mergeSearchResults(itemIndex, response);
      const groups = response.items[0]?.branch_groups ?? [];
      return groups.reduce((sum, g) => sum + g.candidates.length, 0);
    },
    [mergeSearchResults],
  );

  return { loadCandidates, loadPipelineCandidates, loadMissingItems, checkUncheckedItems, loadMandatoryFallback, searchCandidates, cancelBatchLoading };
}
