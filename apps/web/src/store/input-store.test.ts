import { describe, it, expect, beforeEach } from 'vitest';
import { useInputStore } from './input-store';
import type { ParseResult } from '@folio-mapper/core';
import { buildInputHierarchy } from '../lib/input-hierarchy';

const mockFlatResult: ParseResult = {
  format: 'flat',
  items: [
    { text: 'Contract Law', index: 0, ancestry: [] },
    { text: 'Tort Law', index: 1, ancestry: [] },
  ],
  hierarchy: null,
  total_items: 2,
  headers: null,
  source_filename: 'test.csv',
  raw_preview: null,
};

const mockHierarchicalResult: ParseResult = {
  format: 'hierarchical',
  items: [
    { text: 'Securities', index: 0, ancestry: ['Litigation', 'Class Action'] },
    { text: 'Personal Injury', index: 1, ancestry: ['Litigation', 'Individual'] },
  ],
  hierarchy: [
    {
      label: 'Litigation',
      depth: 0,
      children: [
        {
          label: 'Class Action',
          depth: 1,
          children: [{ label: 'Securities', depth: 2, children: [] }],
        },
        {
          label: 'Individual',
          depth: 1,
          children: [{ label: 'Personal Injury', depth: 2, children: [] }],
        },
      ],
    },
  ],
  total_items: 2,
  headers: null,
  source_filename: 'hierarchical.csv',
  raw_preview: null,
};

describe('input-store', () => {
  beforeEach(() => {
    useInputStore.getState().reset();
  });

  it('starts with correct defaults', () => {
    const state = useInputStore.getState();
    expect(state.screen).toBe('input');
    expect(state.textInput).toBe('');
    expect(state.selectedFile).toBeNull();
    expect(state.parseResult).toBeNull();
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  it('setParseResult transitions to confirming screen', () => {
    useInputStore.getState().setParseResult(mockFlatResult);
    const state = useInputStore.getState();
    expect(state.screen).toBe('confirming');
    expect(state.parseResult).toBe(mockFlatResult);
    expect(state.isLoading).toBe(false);
  });

  it('goToInput returns to input screen', () => {
    useInputStore.getState().setParseResult(mockFlatResult);
    useInputStore.getState().goToInput();
    expect(useInputStore.getState().screen).toBe('input');
  });

  it('treatAsFlatList converts hierarchical to flat', () => {
    useInputStore.getState().setParseResult(mockHierarchicalResult);
    useInputStore.getState().treatAsFlatList();

    const state = useInputStore.getState();
    expect(state.parseResult!.format).toBe('flat');
    expect(state.parseResult!.hierarchy).toBeNull();
    expect(state.parseResult!.items[0].ancestry).toEqual([]);
    expect(state.parseResult!.items[0].index).toBe(0);
    expect(state.parseResult!.items[1].index).toBe(1);
  });

  it('treatAsFlatList does nothing for non-hierarchical', () => {
    useInputStore.getState().setParseResult(mockFlatResult);
    useInputStore.getState().treatAsFlatList();
    expect(useInputStore.getState().parseResult!.format).toBe('flat');
  });

  it('reset clears all state', () => {
    useInputStore.getState().setTextInput('hello');
    useInputStore.getState().setParseResult(mockFlatResult);
    useInputStore.getState().reset();

    const state = useInputStore.getState();
    expect(state.screen).toBe('input');
    expect(state.textInput).toBe('');
    expect(state.parseResult).toBeNull();
  });

  it('setLoading clears error', () => {
    useInputStore.getState().setError('some error');
    useInputStore.getState().setLoading(true);
    expect(useInputStore.getState().error).toBeNull();
  });

  it('includeHeaderRow makes the column names the first item', () => {
    useInputStore.getState().setParseResult({ ...mockFlatResult, headers: ['Agency Law', 'Code'] });
    useInputStore.getState().includeHeaderRow();
    const { parseResult } = useInputStore.getState();
    expect(parseResult?.items.map((i) => [i.index, i.text])).toEqual([
      [0, 'Agency Law'],
      [1, 'Contract Law'],
      [2, 'Tort Law'],
    ]);
    expect(parseResult).toMatchObject({ total_items: 3, headers: null });
  });

  it('includeTitle makes the title the first item, above the column names', () => {
    const store = useInputStore.getState();
    store.setParseResult({ ...mockFlatResult, title: 'Litigation', headers: ['Agency Law', 'Code'] });
    store.includeTitle();
    store.includeTitle();
    store.includeHeaderRow();
    const { parseResult } = useInputStore.getState();
    expect(parseResult?.items.map((i) => [i.index, i.text])).toEqual([
      [0, 'Litigation'],
      [1, 'Agency Law'],
      [2, 'Contract Law'],
      [3, 'Tort Law'],
    ]);
    expect(parseResult?.total_items).toBe(4);
  });

  it('includeTitle adds the title to an outline as an entry of its own', () => {
    const child = { label: 'Leases', depth: 1, children: [] };
    useInputStore.getState().setParseResult({
      ...mockFlatResult,
      format: 'hierarchical',
      title: 'Litigation',
      hierarchy: [{ label: 'Corporate', depth: 0, children: [child] }],
      items: [
        { text: 'Corporate', index: 0, ancestry: [] },
        { text: 'Leases', index: 1, ancestry: ['Corporate'] },
      ],
    });
    useInputStore.getState().includeTitle();
    const tree = buildInputHierarchy(useInputStore.getState().parseResult);
    expect(tree).toMatchObject([
      { label: 'Litigation', item_index: 0, children: [] },
      { label: 'Corporate', item_index: 1, children: [{ label: 'Leases', item_index: 2 }] },
    ]);
  });

  it('includeHeaderRow takes the label from the item column', () => {
    useInputStore
      .getState()
      .setParseResult({ ...mockFlatResult, headers: ['A1', 'Agency Law'], label_column: 1 });
    useInputStore.getState().includeHeaderRow();
    expect(useInputStore.getState().parseResult?.items[0].text).toBe('Agency Law');
  });

  it('leaves a column name out of a one-column list, and brings it back', () => {
    for (const format of ['flat', 'text_multi'] as const) {
      const original = { ...mockFlatResult, format };
      useInputStore.getState().setParseResult(original);
      useInputStore.getState().leaveOutHeader();
      expect(useInputStore.getState().parseResult).toMatchObject({
        headers: ['Contract Law'],
        items: [{ text: 'Tort Law', index: 0 }],
        total_items: 1,
      });
      // The last item always stays.
      useInputStore.getState().leaveOutHeader();
      expect(useInputStore.getState().parseResult?.items).toHaveLength(1);
      useInputStore.getState().includeHeaderRow();
      expect(useInputStore.getState().parseResult).toEqual(original);
    }
  });
});
