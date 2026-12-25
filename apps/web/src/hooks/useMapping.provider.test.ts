import { act, renderHook } from '@testing-library/react';
import { fetchCandidates, fetchPipelineCandidates } from '@folio-mapper/core';
import type { ItemMappingResult, ParseItem, PipelineItemMetadata } from '@folio-mapper/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLLMStore } from '../store/llm-store';
import { useMappingStore } from '../store/mapping-store';
import { useMapping } from './useMapping';

vi.mock('@folio-mapper/core', async (load) => ({
  ...(await load<typeof import('@folio-mapper/core')>()),
  fetchCandidates: vi.fn(),
  fetchPipelineCandidates: vi.fn(),
}));

const items: ParseItem[] = [0, 1, 2, 3].map((index) => ({ text: `Row ${index}`, index, ancestry: [] }));
const llm = { provider: 'custom', api_key: null, base_url: null, model: null };

const answer = (batch: ParseItem[]) => ({
  items: batch.map(
    (i): ItemMappingResult => ({
      item_index: i.index, item_text: i.text, branch_groups: [], total_candidates: 0,
    }),
  ),
  total_items: batch.length,
  branches_available: [],
});

async function run(metadata: (item: ParseItem) => Partial<PipelineItemMetadata>, list = items) {
  vi.mocked(fetchPipelineCandidates).mockImplementation(async (batch) => ({
    mapping: answer(batch),
    pipeline_metadata: batch.map((i) => ({ item_index: i.index, ...metadata(i) }) as PipelineItemMetadata),
  }));
  const { result } = renderHook(() => useMapping());
  await act(() => result.current.loadPipelineCandidates(list, llm));
  return {
    batches: vi.mocked(fetchPipelineCandidates).mock.calls.length,
    status: useLLMStore.getState().configs.custom.connectionStatus,
  };
}

beforeEach(() => {
  vi.mocked(fetchCandidates).mockReset().mockImplementation(async (batch) => answer(batch));
  vi.mocked(fetchPipelineCandidates).mockReset();
  useLLMStore.getState().setConnectionStatus('custom', 'valid');
});

it('marks the provider disconnected and stops when it never answers', async () => {
  // The first batch holds one item, which could fail alone. The second settles it.
  expect(await run(() => ({ stage3_judged_count: 2, judge_unavailable: true }))).toEqual({
    batches: 2,
    status: 'invalid',
  });
});

it('marks the provider disconnected when it does not answer for a list of one', async () => {
  expect(await run(() => ({ stage3_judged_count: 2, judge_unavailable: true }), items.slice(0, 1))).toEqual({
    batches: 1,
    status: 'invalid',
  });
});

it.each([['first', 0], ['last', 3]])('goes on when only the %s item fails', async (_name, index) => {
  const one = (i: ParseItem) => ({ stage3_judged_count: 2, judge_unavailable: i.index === index });
  expect(await run(one)).toEqual({ batches: 3, status: 'valid' });
});

it('goes on when the provider fails for some items only', async () => {
  const some = (i: ParseItem) => ({ stage3_judged_count: 2, judge_unavailable: i.index === 1 });
  expect(await run(some)).toEqual({ batches: 3, status: 'valid' });
});

it('goes on when items had nothing to judge', async () => {
  expect(await run(() => ({ stage3_judged_count: 0 }))).toEqual({ batches: 3, status: 'valid' });
});

// Batches hold 1, 2, 4, 8, and 16 items.
const many: ParseItem[] = Array.from({ length: 31 }, (_, index) => ({ text: `Row ${index}`, index, ancestry: [] }));

async function runWithFailures(...failing: number[]) {
  let request = 0;
  vi.mocked(fetchPipelineCandidates).mockImplementation(async (batch) => {
    if (failing.includes(request++)) throw new Error('500');
    return {
      mapping: answer(batch),
      pipeline_metadata: batch.map(
        (i) => ({ item_index: i.index, stage3_judged_count: 2 }) as PipelineItemMetadata,
      ),
    };
  });
  const { result } = renderHook(() => useMapping());
  await act(() => result.current.loadPipelineCandidates(many, llm));
  return { requests: request, unchecked: useMappingStore.getState().uncheckedItems.length };
}

it('checks the later items after one failed request, and counts the items it missed', async () => {
  expect(await runWithFailures(1)).toEqual({ requests: 5, unchecked: 2 });
});

it('stops after two failed requests in a row, and counts all items left', async () => {
  expect(await runWithFailures(1, 2)).toEqual({ requests: 3, unchecked: 30 });
});

it('counts every item when the first request fails', async () => {
  expect(await runWithFailures(0)).toEqual({ requests: 1, unchecked: 31 });
});

it('reports nothing after a complete run, also when an earlier run failed', async () => {
  await runWithFailures(1);
  expect(await runWithFailures()).toEqual({ requests: 5, unchecked: 0 });
});

it.each([
  ['the only item', items.slice(0, 1), () => true, 1],
  ['one item of a list', items, (i: ParseItem) => i.index === 1, 1],
  ['every item', items, () => true, 4],
])('counts an item that the provider did not answer: %s', async (_name, list, failed, unchecked) => {
  await run((i) => ({ stage3_judged_count: 2, judge_unavailable: failed(i) }), list);
  expect(useMappingStore.getState().uncheckedItems.length).toBe(unchecked);
});

it('drops the count when another session is resumed', async () => {
  expect(await runWithFailures(1)).toMatchObject({ unchecked: 2 });
  localStorage.setItem(
    useMappingStore.persist.getOptions().name!,
    JSON.stringify({ state: { mappingResponse: { ...answer(items), total_items: 4 } }, version: 0 }),
  );
  await useMappingStore.persist.rehydrate();
  expect(useMappingStore.getState().uncheckedItems.length).toBe(0);
});

describe('checkUncheckedItems', () => {
  const sentItems = () =>
    vi.mocked(fetchPipelineCandidates).mock.calls.flatMap(([batch]) => batch.map((i) => i.index));

  it('sends only the items that the model did not check', async () => {
    await runWithFailures(1);
    await run((i) => ({ stage3_judged_count: 2, judge_unavailable: i.index === 3 }));
    expect(useMappingStore.getState().uncheckedItems).toEqual([3]);

    vi.mocked(fetchPipelineCandidates).mockClear().mockImplementation(async (batch) => ({
      mapping: answer(batch),
      pipeline_metadata: batch.map(
        (i) => ({ item_index: i.index, stage3_judged_count: 5 }) as PipelineItemMetadata,
      ),
    }));
    const { result } = renderHook(() => useMapping());
    await act(() => result.current.checkUncheckedItems(items, llm));
    expect(sentItems()).toEqual([3]);
    const { uncheckedItems, pipelineMetadata, isPipelineEnhancing } = useMappingStore.getState();
    expect(uncheckedItems).toEqual([]);
    expect(isPipelineEnhancing).toBe(false);
    // One entry per item: the second check replaces the first.
    expect(pipelineMetadata?.map((m) => [m.item_index, m.stage3_judged_count])).toEqual([
      [0, 2], [1, 2], [2, 2], [3, 5],
    ]);
  });

  it('keeps the items that fail again', async () => {
    await runWithFailures(1);
    vi.mocked(fetchPipelineCandidates).mockRejectedValue(new Error('500'));
    const { result } = renderHook(() => useMapping());
    await act(() => result.current.checkUncheckedItems(many, llm));
    expect(useMappingStore.getState().uncheckedItems).toEqual([1, 2]);
    expect(useLLMStore.getState().configs.custom.connectionStatus).toBe('invalid');
  });

  it('knows what is left when the user stops a run', async () => {
    const { result } = renderHook(() => useMapping());
    let batches = 0;
    vi.mocked(fetchPipelineCandidates).mockImplementation(async (batch) => {
      if (++batches === 3) result.current.cancelBatchLoading();
      return { mapping: answer(batch), pipeline_metadata: [] };
    });
    await act(() => result.current.loadPipelineCandidates(items, llm));
    expect(useMappingStore.getState().uncheckedItems).toEqual([3]);
  });
});
