import { act, renderHook } from '@testing-library/react';
import type { ParseResult } from '@folio-mapper/core';
import { beforeEach, expect, it, vi } from 'vitest';
import { useInputStore } from '../store/input-store';
import { useFileUpload } from './useFileUpload';

const { parseFile } = vi.hoisted(() => ({ parseFile: vi.fn() }));
vi.mock('@folio-mapper/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@folio-mapper/core')>()),
  parseFile,
}));

const list = (name: string) =>
  ({ format: 'flat', items: [], total_items: 0, source_filename: name }) as unknown as ParseResult;
const shown = () => useInputStore.getState().parseResult?.source_filename;

/** Start an upload whose answer waits, replace the input, then let the answer arrive. */
async function uploadThen(replace: () => void, fails = false) {
  let settle!: () => void;
  parseFile.mockReturnValueOnce(new Promise((resolve, reject) => {
    settle = () => (fails ? reject(new Error('Too slow')) : resolve(list('slow.csv')));
  }));
  const { result } = renderHook(() => useFileUpload());
  await act(async () => {
    const upload = result.current.upload(new File([''], 'slow.csv'));
    replace();
    settle();
    await upload;
  });
}

beforeEach(() => useInputStore.getState().reset());

it('shows an uploaded list', async () => {
  await uploadThen(() => {});
  expect(shown()).toBe('slow.csv');
});

it('keeps the session that the user opened during an upload', async () => {
  await uploadThen(() => useInputStore.getState().setParseResult(list('session.csv')));
  expect(shown()).toBe('session.csv');
});

it('shows no error in the session that the user opened during an upload', async () => {
  await uploadThen(() => useInputStore.getState().setParseResult(list('session.csv')), true);
  expect(useInputStore.getState().error).toBeNull();
});

it('shows the later of two uploads', async () => {
  parseFile.mockResolvedValue(list('later.csv'));
  const { result } = renderHook(() => useFileUpload());
  let later: Promise<void> | undefined;
  await uploadThen(() => { later = result.current.upload(new File([''], 'later.csv')); });
  await act(() => later!);
  expect(useInputStore.getState()).toMatchObject({ isLoading: false, parseResult: { source_filename: 'later.csv' } });
});
