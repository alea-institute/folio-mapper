import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { fetchCandidates, fetchExportTreeData } from '@folio-mapper/core';
import type { ExportOptions, ItemMappingResult, ParseItem, ParseResult } from '@folio-mapper/core';
import { MappingsView } from '@folio-mapper/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useExport } from '../hooks/useExport';
import { useMapping } from '../hooks/useMapping';
import { useInputStore } from '../store/input-store';
import { useMappingStore } from '../store/mapping-store';

vi.mock('@folio-mapper/core', async (load) => ({
  ...(await load<typeof import('@folio-mapper/core')>()),
  fetchCandidates: vi.fn(),
  fetchExportTreeData: vi.fn(),
}));

const parseItems: ParseItem[] = Array.from({ length: 12 }, (_, index) => ({
  text: `Row ${index}`,
  index,
  ancestry: [],
}));

const answer = (items: ParseItem[]) => ({
  items: items.map(
    (item): ItemMappingResult => ({
      item_index: item.index,
      item_text: item.text,
      branch_groups: [],
      total_candidates: 0,
    }),
  ),
  total_items: items.length,
  branches_available: [],
});

const state = () => useMappingStore.getState();
const loadedRows = () => state().mappingResponse!.items.flatMap((i) => (i ? [i.item_index] : []));

/** Rows 0 to 3 have results. The rest never arrived. */
beforeEach(() => {
  vi.mocked(fetchCandidates).mockReset().mockImplementation(async (items) => answer(items));
  useInputStore.setState({
    parseResult: { format: 'flat', items: parseItems, hierarchy: null } as unknown as ParseResult,
  });
  state().resetMapping();
  state().startMapping(answer(parseItems.slice(0, 4)), 12);
  state().setBatchLoading(false);
});

afterEach(cleanup);

describe('loadMissingItems', () => {
  const load = async () => {
    const { result } = renderHook(() => useMapping());
    await act(() => result.current.loadMissingItems(parseItems));
  };

  it('requests only the rows without results', async () => {
    await load();
    const asked = vi.mocked(fetchCandidates).mock.calls.flatMap(([items]) => items.map((i) => i.index));
    expect(asked).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    expect(loadedRows()).toHaveLength(12);
    expect(state().isBatchLoading).toBe(false);
  });

  it('loads the other rows when one row fails, and reports the failure', async () => {
    vi.mocked(fetchCandidates).mockImplementation(async (items) => {
      if (items.some((i) => i.index === 4)) throw new Error('Broken row');
      return answer(items);
    });
    await load();
    expect(loadedRows()).toEqual([0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11]);
    expect(state().batchLoadingError).toBe('Broken row');
  });

  it('stops when nothing answers', async () => {
    vi.mocked(fetchCandidates).mockRejectedValue(new Error('Failed to fetch'));
    await load();
    expect(fetchCandidates).toHaveBeenCalledTimes(3);
    expect(state().isBatchLoading).toBe(false);
  });
});

describe('rows without results', () => {
  it('stay in the export, in order', async () => {
    const { result } = renderHook(() => useExport());
    await act(() => result.current.handleFetchTreeData({} as ExportOptions).then(() => {}));
    const { rows } = vi.mocked(fetchExportTreeData).mock.calls[0][0];
    expect(rows.map((r) => r.source_text)).toEqual(parseItems.map((i) => i.text));
    expect(rows[11]).toMatchObject({ item_index: 11, selected_concepts: [], status: 'pending' });
  });

  it('do not break the Mappings view', () => {
    render(
      <MappingsView
        inputHierarchy={parseItems.map((i) => ({
          label: i.text, depth: 0, item_index: i.index, children: [],
        }))}
        mappingResponse={state().mappingResponse!}
        selections={{ 5: ['R1'] }}
        branchStates={{}}
        onClose={vi.fn()}
      />,
    );
    act(() => screen.getByText('Row 5').click());
    expect(screen.getByText('Row 5')).toBeInTheDocument();
  });

  it('are not completed by moving past them', () => {
    state().goToItem(5);
    state().nextItem();
    expect(state().currentItemIndex).toBe(6);
    expect(state().nodeStatuses[5]).toBeUndefined();
  });
});
