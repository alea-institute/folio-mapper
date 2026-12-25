import type { ItemMappingResult, MappingResponse, ParseResult } from '@folio-mapper/core';
import { beforeEach, expect, it } from 'vitest';
import { useInputStore } from '../store/input-store';
import { useMappingStore } from '../store/mapping-store';
import { loadSessionFromObject } from './useSession';

const row = (index: number): ItemMappingResult => ({
  item_index: index,
  item_text: `Row ${index}`,
  branch_groups: [],
  total_candidates: 0,
});
const response = (...items: ItemMappingResult[]): MappingResponse => ({
  items,
  total_items: items.length,
  branches_available: [],
});
const file = (parts: object) => ({
  version: '1.1',
  created: '2026-12-24T00:00:00Z',
  updated: '2026-12-24T00:00:00Z',
  total_nodes: 0,
  current_position: 0,
  screen: 'input',
  text_input: '',
  parse_result: null,
  mapping_response: null,
  ...parts,
});

/** Another session is open: ten rows, reviewed up to the last one. */
beforeEach(() => {
  useInputStore.getState().reset();
  useInputStore.getState().setTextInput('Old text');
  useInputStore.getState().setParseResult({ format: 'flat', items: [] } as unknown as ParseResult);
  useMappingStore.getState().resetMapping();
  useMappingStore.getState().startMapping(response(...Array.from({ length: 10 }, (_, i) => row(i))));
  useMappingStore.setState({
    notes: { 0: 'Old note' },
    selectedCandidateIri: 'Rold',
    searchFilterHashes: ['Rold'],
  });
});

it('a file saved before the search does not keep the previous review', () => {
  loadSessionFromObject(file({ text_input: 'New text' }));
  expect(useInputStore.getState()).toMatchObject({ screen: 'input', textInput: 'New text', parseResult: null });
  expect(useMappingStore.getState()).toMatchObject({ mappingResponse: null, totalItems: 0, notes: {} });
});

it('a file made from an upload does not keep the previous text', () => {
  loadSessionFromObject(file({ screen: 'mapping', mapping_response: response(row(0), row(1)) }));
  expect(useInputStore.getState()).toMatchObject({ screen: 'mapping', textInput: '' });
});

it('a loaded review starts without the previous search filter, detail, or count', () => {
  loadSessionFromObject(file({ screen: 'mapping', mapping_response: response(row(0), row(1)) }));
  expect(useMappingStore.getState()).toMatchObject({
    totalItems: 2,
    loadedItemCount: 2,
    selectedCandidateIri: null,
    searchFilterHashes: null,
  });
});

it('a rejected file changes nothing', () => {
  expect(loadSessionFromObject({ version: '1.1' })).toBeNull();
  expect(useInputStore.getState().textInput).toBe('Old text');
  expect(useMappingStore.getState().totalItems).toBe(10);
});
