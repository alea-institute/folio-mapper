import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { MappingResponse, ParseItem } from '@folio-mapper/core';
import { useMappingStore } from '../store/mapping-store';
import { useMapping } from './useMapping';
import { loadSessionFromObject } from './useSession';

const { fetchCandidates, fetchPipelineCandidates, fetchMandatoryFallback } = vi.hoisted(() => ({
  fetchMandatoryFallback: vi.fn(),
  fetchCandidates: vi.fn(),
  fetchPipelineCandidates: vi.fn(),
}));
vi.mock('@folio-mapper/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@folio-mapper/core')>()),
  fetchCandidates,
  fetchPipelineCandidates,
  fetchMandatoryFallback,
}));

const parseItems = (...texts: string[]): ParseItem[] => texts.map((text, index) => ({ text, index, ancestry: [] }));
const respond = (items: ParseItem[]): MappingResponse => ({
  items: items.map((i) => ({ item_index: i.index, item_text: i.text, branch_groups: [], total_candidates: 0 })),
  total_items: items.length,
  branches_available: [],
});
const loadedTexts = () => useMappingStore.getState().mappingResponse?.items.map((i) => i.item_text);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const llm = { provider: 'openai', api_key: null, base_url: null, model: null };

describe('useMapping runs', () => {
  beforeEach(() => {
    useMappingStore.getState().resetMapping();
    fetchCandidates.mockReset().mockImplementation((items: ParseItem[]) => Promise.resolve(respond(items)));
    fetchPipelineCandidates.mockReset();
  });

  it.each(['loadCandidates', 'loadPipelineCandidates'] as const)(
    '%s ignores a first answer that arrives after the run is cancelled', async (load) => {
      const first = deferred<MappingResponse>();
      fetchCandidates.mockReturnValueOnce(first.promise);
      const { result } = renderHook(() => useMapping());

      await act(async () => {
        const run = load === 'loadCandidates'
          ? result.current.loadCandidates(parseItems('Old'))
          : result.current.loadPipelineCandidates(parseItems('Old'), llm);
        result.current.cancelBatchLoading();
        first.resolve(respond(parseItems('Old')));
        await run;
      });

      expect(useMappingStore.getState()).toMatchObject({ mappingResponse: null, isLoadingCandidates: false });
      expect(fetchPipelineCandidates).not.toHaveBeenCalled();
    },
  );

  it.each(['loadCandidates', 'loadPipelineCandidates'] as const)(
    '%s shows that it is loading until the first answer', async (load) => {
      const first = deferred<MappingResponse>();
      fetchCandidates.mockReturnValueOnce(first.promise);
      fetchPipelineCandidates.mockRejectedValue(new Error('No model'));
      const { result } = renderHook(() => useMapping());

      await act(async () => {
        const run = (load === 'loadCandidates'
          ? result.current.loadCandidates(parseItems('One'))
          : result.current.loadPipelineCandidates(parseItems('One'), llm));
        expect(useMappingStore.getState()).toMatchObject({ isLoadingCandidates: true, error: null });
        first.resolve(respond(parseItems('One')));
        await run;
      });
      expect(useMappingStore.getState().isLoadingCandidates).toBe(false);
    },
  );

  it('does not let a slow earlier run replace a later one', async () => {
    const first = deferred<MappingResponse>();
    fetchCandidates.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useMapping());

    await act(async () => {
      const earlier = result.current.loadCandidates(parseItems('Old'));
      await result.current.loadCandidates(parseItems('New'));
      first.resolve(respond(parseItems('Old')));
      await earlier;
    });

    expect(loadedTexts()).toEqual(['New']);
  });

  it('stops the enhancement indicator when a run is cancelled', async () => {
    const enhancement = deferred<never>();
    fetchPipelineCandidates.mockReturnValueOnce(enhancement.promise);
    const { result } = renderHook(() => useMapping());

    await act(async () => {
      void result.current.loadPipelineCandidates(parseItems('One'), llm);
      await vi.waitFor(() => expect(useMappingStore.getState().isPipelineEnhancing).toBe(true));
      result.current.cancelBatchLoading();
    });

    expect(useMappingStore.getState().isPipelineEnhancing).toBe(false);
  });
});

describe('an answer for one item that arrives after another list took its place', () => {
  const group = {
    branch: 'Location',
    branch_color: '#000',
    candidates: [{ label: 'Paris', iri: 'Rparis', iri_hash: 'Rparis', definition: null, synonyms: [],
      branch: 'Location', branch_color: '#000', hierarchy_path: [], score: 90 }],
  };
  const groups = () => useMappingStore.getState().mappingResponse?.items[0].branch_groups;

  beforeEach(() => {
    useMappingStore.getState().resetMapping();
    fetchCandidates.mockReset().mockImplementation((items: ParseItem[]) => Promise.resolve(respond(items)));
    fetchMandatoryFallback.mockReset();
  });

  it.each(['leaves', 'keeps'])('the user %s the list during a fallback', async (action) => {
    const answer = deferred<unknown>();
    fetchMandatoryFallback.mockReturnValueOnce(answer.promise);
    const { result } = renderHook(() => useMapping());

    await act(async () => {
      await result.current.loadCandidates(parseItems('Old'));
      const fallback = result.current.loadMandatoryFallback(0, 'Old', { Location: 'mandatory' }, []);
      if (action === 'leaves') await result.current.loadCandidates(parseItems('New'));
      answer.resolve({ item_index: 0, fallback_results: [group] });
      await fallback;
    });

    expect(groups()).toEqual(action === 'leaves' ? [] : [group]);
  });

  it.each(['leaves', 'keeps'])('the user %s the list during a search', async (action) => {
    const { result } = renderHook(() => useMapping());
    await act(() => result.current.loadCandidates(parseItems('Old')));
    const answer = deferred<MappingResponse>();
    fetchCandidates.mockReturnValueOnce(answer.promise);

    await act(async () => {
      const search = result.current.searchCandidates('Paris', 0);
      if (action === 'leaves') await result.current.loadCandidates(parseItems('New'));
      const response = respond(parseItems('Paris'));
      response.items[0].branch_groups = [group];
      answer.resolve(response);
      await search;
    });

    expect(groups()).toEqual(action === 'leaves' ? [] : [group]);
    expect(useMappingStore.getState().searchFilterHashes).toEqual(action === 'leaves' ? null : ['Rparis']);
  });
});

describe('loading a session over a running one', () => {
  it('stops the current run only for a valid session', () => {
    const onAccepted = vi.fn();
    expect(loadSessionFromObject({ not: 'a session' }, onAccepted)).toBeNull();
    expect(onAccepted).not.toHaveBeenCalled();

    const session = { version: '1.3', created: '', updated: '', total_nodes: 0, screen: 'input' };
    expect(loadSessionFromObject(session, onAccepted)).not.toBeNull();
    expect(onAccepted).toHaveBeenCalledOnce();
  });
});
