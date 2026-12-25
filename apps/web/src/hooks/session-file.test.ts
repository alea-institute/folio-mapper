import type { ItemMappingResult, MappingResponse, ParseResult, SessionFile } from '@folio-mapper/core';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useInputStore } from '../store/input-store';
import { useMappingStore } from '../store/mapping-store';
import { sessionToText } from '../store/session-storage';
import { loadSessionFromObject, useSession } from './useSession';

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

/** Each row lists the same 150 candidates, with scores of its own. */
const longFile = (rows: number) => {
  const candidates = (index: number) => Array.from({ length: 150 }, (_, c) => ({
    label: `Concept ${c}`,
    iri: `https://folio.openlegalstandard.org/R${c}`,
    iri_hash: `R${c}`,
    definition: 'A definition of common length. '.repeat(8),
    synonyms: ['One name', 'Another name'],
    branch: 'Area of Law',
    branch_color: '#123456',
    hierarchy_path: [{ label: 'Area of Law', iri_hash: 'Rroot' }, { label: `Concept ${c}`, iri_hash: `R${c}` }],
    score: (index + c) % 100,
  }));
  const items = Array.from({ length: rows }, (_, i) => ({
    ...row(i),
    branch_groups: [{ branch: 'Area of Law', branch_color: '#123456', candidates: candidates(i) }],
  }));
  return file({ screen: 'mapping', mapping_response: response(...items) }) as unknown as SessionFile;
};

it('a long list makes a small file that loads again in full', () => {
  const session = longFile(200);
  const text = sessionToText(session);
  expect(text.length).toBeLessThan(2_000_000);
  expect(loadSessionFromObject(JSON.parse(text))).toEqual(session);
  expect(useMappingStore.getState().mappingResponse).toEqual(session.mapping_response);
});

it('a short list keeps the format that earlier versions read', () => {
  const session = longFile(99);
  expect(JSON.parse(sessionToText(session))).toEqual(session);
});

it.each([
  ['a concept', (r: { concepts: unknown[] }) => r.concepts.pop()],
  ['the concepts', (r: { concepts?: unknown[] }) => delete r.concepts],
])('a long file that lost %s is rejected', (_, damage) => {
  const data = JSON.parse(sessionToText(longFile(100)));
  damage(data.mapping_response);
  expect(loadSessionFromObject(data)).toBeNull();
  expect(useMappingStore.getState().totalItems).toBe(10);
});

it('a saved file keeps the items that the model did not check', async () => {
  const save = vi.fn<(file: Blob) => string>(() => 'blob:session');
  Object.assign(URL, { createObjectURL: save, revokeObjectURL: () => {} });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  useInputStore.getState().setScreen('mapping');
  useMappingStore.setState({ uncheckedItems: [3, 7] });

  renderHook(() => useSession()).result.current.downloadSession();
  click.mockRestore();
  const text = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(save.mock.calls[0][0]);
  });
  useMappingStore.getState().resetMapping();
  loadSessionFromObject(JSON.parse(text));
  expect(useMappingStore.getState().uncheckedItems).toEqual([3, 7]);

  // An earlier version did not save the list.
  loadSessionFromObject({ ...JSON.parse(text), unchecked_items: undefined });
  expect(useMappingStore.getState().uncheckedItems).toEqual([]);
});
