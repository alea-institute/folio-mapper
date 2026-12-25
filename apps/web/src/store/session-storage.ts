import type { FolioCandidate, MappingResponse } from '@folio-mapper/core';
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { create } from 'zustand';
import { dropSupersededSessions } from './session-registry';

const SAVE_INTERVAL_MS = 5000;

/** True while the browser refuses to store the current session. */
export const useSaveStatus = create<{ failed: boolean }>()(() => ({ failed: false }));

// ─── Compact format ─────────────────────────────────────────────────────────
// Every item carries about 100 candidates, and items share most of them. Saving
// each concept once, and only its score per item, keeps large sessions within
// the browser's storage limit.

type Concept = Omit<FolioCandidate, 'score'>;

function sameConcept(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (k) =>
        a[k] === b[k] ||
        (typeof a[k] === 'object' && k in b && JSON.stringify(a[k]) === JSON.stringify(b[k])),
    )
  );
}

function packResponse(response: MappingResponse): unknown {
  const concepts: Concept[] = [];
  const indexesByHash = new Map<string, number[]>();

  const packCandidate = ({ score, ...concept }: FolioCandidate): [number, number] => {
    const known = indexesByHash.get(concept.iri_hash) ?? [];
    let index = known.find((i) => sameConcept({ ...concepts[i] }, concept));
    if (index === undefined) {
      index = concepts.push(concept) - 1;
      indexesByHash.set(concept.iri_hash, [...known, index]);
    }
    return [index, score];
  };

  // Array.from visits holes, which stand for items that have not loaded yet.
  const items = Array.from(response.items, (item) =>
    item
      ? {
          ...item,
          branch_groups: item.branch_groups.map((group) => ({
            ...group,
            candidates: group.candidates.map(packCandidate),
          })),
        }
      : null,
  );
  return { ...response, items, concepts };
}

interface PackedResponse extends Omit<MappingResponse, 'items'> {
  concepts: Concept[];
  items: ({ branch_groups: { candidates: [number, number][] }[] } | null)[];
}

function unpackResponse({ concepts, items, ...rest }: PackedResponse): MappingResponse {
  return {
    ...rest,
    items: items.map(
      (item) =>
        item && {
          ...item,
          branch_groups: item.branch_groups.map((group) => ({
            ...group,
            candidates: group.candidates.map(([index, score]) => ({ ...concepts[index], score })),
          })),
        },
    ),
  } as MappingResponse;
}

function serialize(value: StorageValue<unknown>): string {
  const state = value.state as { mappingResponse?: MappingResponse | null };
  if (!state.mappingResponse?.items) return JSON.stringify(value);
  return JSON.stringify({
    ...value,
    state: { ...state, mappingResponse: packResponse(state.mappingResponse) },
  });
}

function deserialize<S>(raw: string): StorageValue<S> {
  const value = JSON.parse(raw);
  // Sessions saved before the compact format have no `concepts` list.
  if (Array.isArray(value?.state?.mappingResponse?.concepts)) {
    value.state.mappingResponse = unpackResponse(value.state.mappingResponse);
  }
  return value;
}

// ─── Storage ────────────────────────────────────────────────────────────────

function sameFields(a: object, b: object): boolean {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((k) => left[k] === right[k]);
}

const flushers: (() => void)[] = [];
const discarders: (() => void)[] = [];
const failedKeys = new Set<string>();

/** Save every unsaved change now, instead of at the next interval. */
export function flushSessionStorage(): void {
  flushers.forEach((flush) => flush());
}

/** Drop every unsaved change. What is already saved stays. */
export function discardUnsavedChanges(): void {
  discarders.forEach((discard) => discard());
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushSessionStorage);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSessionStorage();
  });
}

function reportSave(name: string, saved: boolean): void {
  if (saved) failedKeys.delete(name);
  else failedKeys.add(name);
  const failed = failedKeys.size > 0;
  if (useSaveStatus.getState().failed !== failed) useSaveStatus.setState({ failed });
}

/**
 * Session storage for the Zustand `persist` middleware.
 *
 * It saves at most once per interval, and at once when the page is hidden or
 * closed. Between saves it holds a reference to the newest state, so a change
 * costs a field comparison instead of a full serialization.
 *
 * @param opts.onWrite - Called after a successful write with the key name. The
 *   session registry stamps `updatedAt` here, so it records the last save.
 */
export function createSessionStorage<S extends object>(opts?: {
  onWrite?: (name: string) => void;
}): PersistStorage<S> {
  const pending = new Map<string, StorageValue<S>>();
  const saved = new Map<string, S>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const write = (name: string, value: StorageValue<S>) => {
    const raw = serialize(value);
    try {
      localStorage.setItem(name, raw);
    } catch (firstError) {
      // Redundant copies of resumed sessions are the only data safe to drop.
      try {
        if (!dropSupersededSessions(name)) throw firstError;
        localStorage.setItem(name, raw);
      } catch (e) {
        console.warn('[session-storage] could not save', name, e);
        reportSave(name, false);
        return;
      }
    }
    pending.delete(name);
    saved.set(name, value.state);
    reportSave(name, true);
    opts?.onWrite?.(name);
  };

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    for (const [name, value] of [...pending]) write(name, value);
  };
  flushers.push(flush);
  discarders.push(() => pending.clear());

  return {
    getItem(name) {
      const raw = localStorage.getItem(name);
      if (raw === null) return null;
      const value = deserialize<S>(raw);
      saved.set(name, value.state);
      return value;
    },

    setItem(name, value) {
      const latest = pending.get(name)?.state ?? saved.get(name);
      if (latest && sameFields(latest, value.state)) return;
      pending.set(name, value);
      timer ??= setTimeout(flush, SAVE_INTERVAL_MS);
    },

    removeItem(name) {
      pending.delete(name);
      saved.delete(name);
      reportSave(name, true);
      localStorage.removeItem(name);
    },
  };
}
