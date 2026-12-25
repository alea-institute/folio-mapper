import { act, renderHook } from '@testing-library/react';
import { fetchExportTreeData } from '@folio-mapper/core';
import type { ExportOptions, ParseResult } from '@folio-mapper/core';
import { expect, it, vi } from 'vitest';
import { useInputStore } from '../store/input-store';
import { useExport } from './useExport';

vi.mock('@folio-mapper/core', async (load) => ({
  ...(await load<typeof import('@folio-mapper/core')>()),
  fetchExportTreeData: vi.fn().mockResolvedValue({}),
}));

it('exports rows that share a label with their own item numbers', async () => {
  const leaf = { label: 'Appeals', depth: 1, children: [] };
  useInputStore.setState({
    parseResult: {
      format: 'hierarchical',
      items: ['Contracts', 'Appeals', 'Torts', 'Appeals'].map((text, index) => ({
        text, index, ancestry: [],
      })),
      hierarchy: [
        { label: 'Contracts', depth: 0, children: [leaf] },
        { label: 'Torts', depth: 0, children: [leaf] },
      ],
    } as unknown as ParseResult,
  });
  const { result } = renderHook(() => useExport());
  await act(() => result.current.handleFetchTreeData({} as ExportOptions).then(() => {}));
  const nodes = vi.mocked(fetchExportTreeData).mock.calls[0][0].input_hierarchy!;
  expect(nodes.map((n) => [n.item_index, n.children[0].item_index])).toEqual([[0, 1], [2, 3]]);
});
