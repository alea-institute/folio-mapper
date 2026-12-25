import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ParseResult, Screen } from '@folio-mapper/core';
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

  setScreen: (screen: Screen) => void;
  setTextInput: (text: string) => void;
  setSelectedFile: (file: File | null) => void;
  setParseResult: (result: ParseResult | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  goToInput: () => void;
  treatAsFlatList: () => void;
  includeHeaderRow: () => void;
  reset: () => void;
}

const forgetSource = () => forgetCopySource(useInputStore.persist.getOptions().name);

const sessionStorageAdapter = createSessionStorage<Partial<InputState>>();

export const useInputStore = create<InputState>()(
  persist(
    (set, get) => ({
      screen: 'input',
      textInput: '',
      selectedFile: null,
      parseResult: null,
      isLoading: false,
      error: null,

      setScreen: (screen) => set({ screen }),
      setTextInput: (text) => {
        if (text !== get().textInput) forgetSource();
        set({ textInput: text });
      },
      setSelectedFile: (file) => set({ selectedFile: file }),

      setParseResult: (result) => {
        forgetSource();
        set(
          result
            ? { parseResult: result, screen: 'confirming', isLoading: false, error: null }
            : { parseResult: null, isLoading: false, error: null },
        );
      },

      setLoading: (loading) => set({ isLoading: loading, error: null }),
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
        if (!parseResult || parseResult.format !== 'flat' || !text) return;

        const items = [{ text, index: 0, ancestry: [] }, ...parseResult.items].map(
          (item, index) => ({ ...item, index }),
        );
        set({ parseResult: { ...parseResult, headers: null, items, total_items: items.length } });
      },

      reset: () =>
        set({
          screen: 'input',
          textInput: '',
          selectedFile: null,
          parseResult: null,
          isLoading: false,
          error: null,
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
        };
      },
    },
  ),
);
