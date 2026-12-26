import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ParseItem, ParseResult, Screen } from '@folio-mapper/core';
import { createSessionStorage } from './session-storage';
import { forgetCopySource } from './session-registry';
import { INPUT_KEY, tabIdentity } from './tab-identity';

interface InputState {
  screen: Screen;
  textInput: string;
  selectedFile: File | null;
  parseResult: ParseResult | null;
  isLoading: boolean;
  error: string | null;
  /** Counts the inputs that took each other's place. See `watchInput`. */
  inputVersion: number;

  setScreen: (screen: Screen) => void;
  setTextInput: (text: string) => void;
  setSelectedFile: (file: File | null) => void;
  setParseResult: (result: ParseResult | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  goToInput: () => void;
  treatAsFlatList: () => void;
  includeHeaderRow: () => void;
  /** Turns the first item into a column name. `includeHeaderRow` brings it back. */
  leaveOutHeader: () => void;
  includeTitle: () => void;
  reset: () => void;
}

const forgetSource = () => forgetCopySource(useInputStore.persist.getOptions().name);

/** Called after the input is saved. The mapping store lists the session here. */
export const inputSaved: { listener?: (name: string) => void } = {};

const sessionStorageAdapter = createSessionStorage<Partial<InputState>>({
  onWrite: (name) => inputSaved.listener?.(name),
});

const insertItem = (items: ParseItem[], at: number, text: string): ParseItem[] =>
  [...items.slice(0, at), { text, index: at, ancestry: [] }, ...items.slice(at)].map(
    (item, index) => ({ ...item, index }),
  );

/**
 * Tells whether the input is still the one that this call saw. Reading a file or
 * a text takes a while, and the user can open another session in the meantime.
 */
export function watchInput(): () => boolean {
  const { inputVersion } = useInputStore.getState();
  return () => useInputStore.getState().inputVersion === inputVersion;
}

export const useInputStore = create<InputState>()(
  persist(
    (set, get) => ({
      screen: 'input',
      textInput: '',
      selectedFile: null,
      parseResult: null,
      isLoading: false,
      error: null,
      inputVersion: 0,

      setScreen: (screen) => set({ screen }),
      setTextInput: (text) => {
        if (text !== get().textInput) forgetSource();
        set({ textInput: text });
      },
      setSelectedFile: (file) => set({ selectedFile: file }),

      setParseResult: (result) => {
        forgetSource();
        set({
          parseResult: result,
          ...(result && { screen: 'confirming' }),
          isLoading: false,
          error: null,
          inputVersion: get().inputVersion + 1,
        });
      },

      setLoading: (loading) =>
        set({ isLoading: loading, error: null, inputVersion: get().inputVersion + 1 }),
      setError: (error) => set({ error, isLoading: false }),

      goToInput: () => set({ screen: 'input' }),

      treatAsFlatList: () => {
        const { parseResult } = get();
        if (!parseResult || parseResult.format !== 'hierarchical') return;

        set({
          parseResult: {
            ...parseResult,
            format: 'flat',
            hierarchy: null,
            indented: false,
            items: parseResult.items.map((item, i) => ({
              ...item,
              index: i,
              ancestry: [],
            })),
          },
        });
      },

      includeHeaderRow: () => {
        const { parseResult } = get();
        const headers = parseResult?.headers;
        const text = headers?.[parseResult?.label_column ?? 0] || headers?.find(Boolean);
        if (!parseResult || parseResult.format === 'hierarchical' || !text) return;

        // The header row stands below the title.
        const at = parseResult.title_is_item ? 1 : 0;
        const items = insertItem(parseResult.items, at, text);
        set({ parseResult: { ...parseResult, headers: null, items, total_items: items.length } });
      },

      leaveOutHeader: () => {
        const { parseResult } = get();
        if (!parseResult || parseResult.format === 'hierarchical' || parseResult.headers) return;
        const [first, ...rest] = parseResult.items;
        if (rest.length === 0) return;

        const items = rest.map((item, index) => ({ ...item, index }));
        set({ parseResult: { ...parseResult, headers: [first.text], items, total_items: items.length } });
      },

      includeTitle: () => {
        const { parseResult } = get();
        if (!parseResult?.title || parseResult.title_is_item) return;

        const { title, hierarchy } = parseResult;
        const items = insertItem(parseResult.items, 0, title);
        set({
          parseResult: {
            ...parseResult,
            title_is_item: true,
            hierarchy: hierarchy && [{ label: title, depth: 0, children: [] }, ...hierarchy],
            items,
            total_items: items.length,
          },
        });
      },

      reset: () =>
        set({
          screen: 'input',
          textInput: '',
          selectedFile: null,
          parseResult: null,
          isLoading: false,
          error: null,
          inputVersion: get().inputVersion + 1,
        }),
    }),
    {
      name: INPUT_KEY,
      storage: sessionStorageAdapter,
      skipHydration: tabIdentity.isNewTab,
      partialize: (state) => ({
        screen: state.screen,
        textInput: state.textInput,
        parseResult: state.parseResult,
      }),
      merge: (persisted, current) => {
        const p = persisted as Partial<InputState> | undefined;
        if (!p) return current;
        return {
          ...current,
          ...p,
          // Reset transient fields
          selectedFile: null,
          isLoading: false,
          error: null,
          inputVersion: current.inputVersion + 1,
        };
      },
    },
  ),
);
