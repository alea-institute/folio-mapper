import type { BranchGroup, FolioCandidate, ItemMappingResult, MappingResponse, SessionFile } from '@folio-mapper/core';
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { Deflate, inflateSync, strFromU8, strToU8 } from 'fflate';
import { create } from 'zustand';
import { backUpSoon } from './session-backup';
import { dropSupersededSessions, roomListeners } from './session-registry';

/**
 * The wait after a change. A long session takes about a second to save, so it waits
 * longer, and saving never takes more than a small share of the time.
 */
const MIN_WAIT_MS = 1000;
const MAX_WAIT_MS = 5000;
const WAIT_PER_SAVE_MS = 5;
/** Another tab can make room at any time, and only a new try tells. */
const RETRY_MS = 15_000;

/** Longest stretch of a background save before the page gets its turn. */
const SLICE_MS = 8;

/**
 * `failed` is true while the browser refuses to store the current session.
 * `unreadable` is true once a saved session could not be read, until dismissed.
 */
export const useSaveStatus = create<{ failed: boolean; unreadable: boolean }>()(() => ({
  failed: false,
  unreadable: false,
}));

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

type PackedItem = Omit<ItemMappingResult, 'branch_groups'> & {
  branch_groups: (Omit<BranchGroup, 'candidates'> & { candidates: [number, number][] })[];
};

/** Collects the concepts of all items it packs. */
function createPacker() {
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

  const packItem = (item: ItemMappingResult): PackedItem => ({
    ...item,
    branch_groups: item.branch_groups.map((group) => ({
      ...group,
      candidates: group.candidates.map(packCandidate),
    })),
  });
  return { concepts, packItem };
}

function packResponse(response: MappingResponse) {
  const { concepts, packItem } = createPacker();
  // Array.from visits holes, which stand for items that have not loaded yet.
  const items = Array.from(response.items, (item) => (item ? packItem(item) : null));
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

// ─── Session file ───────────────────────────────────────────────────────────
// Written in full, 2,000 items make a file of 530 MB, and a slightly longer list
// makes a text that JavaScript cannot build. Longer lists therefore use the
// compact format. Its items have a name of their own, so that an earlier version
// of the app rejects the file instead of misreading it.

const COMPACT_FROM_ITEMS = 100;

export function sessionToText(session: SessionFile): string {
  const response = session.mapping_response;
  if (!response || response.items.length < COMPACT_FROM_ITEMS) return JSON.stringify(session, null, 2);
  const { items: compact_items, ...rest } = packResponse(response);
  return JSON.stringify({ ...session, mapping_response: { ...rest, compact_items } });
}

/** Undo the compact format. Returns null for a damaged file, and other data as it is. */
export function expandSession(data: unknown): unknown {
  const session = data as { mapping_response?: { compact_items?: PackedResponse['items'] } } | null;
  if (!session?.mapping_response?.compact_items) return data;
  try {
    const { compact_items: items, ...rest } = session.mapping_response;
    const packed = { ...rest, items } as PackedResponse;
    const known = (candidate: [number, number]) => candidate[0] in packed.concepts;
    if (!items.every((item) => !item || item.branch_groups.every((g) => g.candidates.every(known)))) return null;
    return { ...session, mapping_response: unpackResponse(packed) };
  } catch {
    return null;
  }
}

// ─── Compression ────────────────────────────────────────────────────────────
// A few hundred unrelated items still fill the browser's storage as text. Text
// this long is compressed to about a seventh. Shorter sessions stay readable,
// also for an earlier version of the app.

const COMPRESS_FROM_LENGTH = 500_000;
const COMPRESSED = 'deflate:';

/** Pack bytes into characters of 15 bits, clear of controls and surrogates. */
function createTextPacker() {
  const parts: string[] = [];
  let length = 0;
  let buffer = 0;
  let bits = 0;
  return {
    add(bytes: Uint8Array) {
      const codes: string[] = [];
      for (const byte of bytes) {
        buffer = (buffer << 8) | byte;
        bits += 8;
        if (bits >= 15) {
          bits -= 15;
          codes.push(String.fromCharCode((buffer >> bits) + 0x20));
          buffer &= (1 << bits) - 1;
        }
      }
      length += bytes.length;
      parts.push(codes.join(''));
    },
    /** The number of bytes, a colon, and the text. */
    finish() {
      if (bits > 0) parts.push(String.fromCharCode((buffer << (15 - bits)) + 0x20));
      return `${length}:${parts.join('')}`;
    },
  };
}

function textToBytes(text: string, start: number, length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let buffer = 0;
  let bits = 0;
  let at = 0;
  for (let i = start; at < length; i++) {
    buffer = (buffer << 15) | (text.charCodeAt(i) - 0x20);
    bits += 15;
    while (bits >= 8 && at < length) {
      bits -= 8;
      bytes[at++] = buffer >> bits;
      buffer &= (1 << bits) - 1;
    }
  }
  return bytes;
}

function decompress(raw: string): string {
  if (!raw.startsWith(COMPRESSED)) return raw;
  const start = raw.indexOf(':', COMPRESSED.length) + 1;
  const length = Number(raw.slice(COMPRESSED.length, start - 1));
  return strFromU8(inflateSync(textToBytes(raw, start, length)));
}

/** The JSON of an object without its closing brace, ready for one more field. */
function openObject(fields: object): string {
  const json = JSON.stringify(fields).slice(0, -1);
  return json === '{' ? json : `${json},`;
}

/**
 * Turn a session into the text to store. It yields between small steps, because
 * a list of 2,000 items takes about a second, and the page must not wait for it.
 */
function* serializeInSteps(value: StorageValue<unknown>): Generator<void, string> {
  const { state, ...rest } = value as { state: { mappingResponse?: MappingResponse | null } };
  const parts: string[] = [];
  if (!state.mappingResponse?.items) {
    parts.push(JSON.stringify(value));
  } else {
    const { mappingResponse, ...otherState } = state;
    const { items, ...response } = mappingResponse;
    const { concepts, packItem } = createPacker();
    parts.push(
      `${openObject(rest)}"state":${openObject(otherState)}"mappingResponse":${openObject(response)}"items":[`,
    );
    for (let i = 0; i < items.length; i++) {
      // A hole stands for an item that has not loaded yet.
      parts.push((i ? ',' : '') + JSON.stringify(items[i] ? packItem(items[i]) : null));
      yield;
    }
    parts.push('],"concepts":[');
    for (let i = 0; i < concepts.length; i++) {
      parts.push((i ? ',' : '') + JSON.stringify(concepts[i]));
      if (i % 100 === 99) yield;
    }
    parts.push(']}}}');
  }

  if (parts.reduce((sum, part) => sum + part.length, 0) < COMPRESS_FROM_LENGTH) return parts.join('');
  const text = createTextPacker();
  const deflate = new Deflate({ level: 3 }, (chunk) => text.add(chunk));
  for (const part of parts) {
    deflate.push(strToU8(part));
    yield;
  }
  deflate.push(new Uint8Array(0), true);
  return COMPRESSED + text.finish();
}

function serialize(value: StorageValue<unknown>): string {
  const steps = serializeInSteps(value);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

function deserialize<S>(raw: string): StorageValue<S> {
  const value = JSON.parse(decompress(raw));
  if (typeof value?.state !== 'object' || value.state === null) throw new Error('no saved state');
  // Sessions saved before the compact format have no `concepts` list.
  if (Array.isArray(value?.state?.mappingResponse?.concepts)) {
    value.state.mappingResponse = unpackResponse(value.state.mappingResponse);
  }
  return value;
}

/** True when `name` holds data that this version of the app cannot read. */
export function isUnreadable(name: string): boolean {
  const raw = localStorage.getItem(name);
  if (raw === null) return false;
  try {
    deserialize(raw);
    return false;
  } catch {
    return true;
  }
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
const retriers: (() => void)[] = [];
const completers: ((savedName: string) => void)[] = [];
const failedKeys = new Set<string>();

/** Save every unsaved change now, instead of at the next interval. */
export function flushSessionStorage(): void {
  flushers.forEach((flush) => flush());
}

/** Save again what did not fit, after something else made room. */
function retryFailedSaves(): void {
  if (failedKeys.size > 0) retriers.forEach((retry) => retry());
}
roomListeners.push(retryFailedSaves);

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

/** What the keys of a session's two parts share. */
const sessionOf = (name: string) => name.replace(/-(?:mapping|input)$/, '');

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
  const saved = new Map<string, StorageValue<S>>();
  const unreadable = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let wait = MIN_WAIT_MS;
  /** True while the timer only waits to try a failed save again. */
  let retrying = false;
  let work: { name: string; value: StorageValue<S>; steps: Generator<void, string> }[] = [];

  const write = (name: string, value: StorageValue<S>, raw: string) => {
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
    // A background save can end after a newer change, which still has to be saved.
    if (pending.get(name) === value) pending.delete(name);
    saved.set(name, value);
    reportSave(name, true);
    opts?.onWrite?.(name);
    backUpSoon();
    // Saving an empty session deletes it, and then nothing is left to complete.
    if (localStorage.getItem(name) !== null) completers.forEach((complete) => complete(name));
    // What fits here may also leave room for a part that did not fit before.
    retryFailedSaves();
  };

  const schedule = (ms: number) => {
    if (timer) clearTimeout(timer);
    retrying = ms === RETRY_MS;
    timer = setTimeout(saveInBackground, ms);
  };

  /** Also ends a background save. Whatever it had not stored is still pending. */
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    work = [];
  };

  const flush = () => {
    stop();
    for (const [name, value] of [...pending]) write(name, value, serialize(value));
    if (pending.size > 0) schedule(RETRY_MS);
  };
  flushers.push(flush);
  retriers.push(() => {
    if (![...pending.keys()].some((name) => failedKeys.has(name)) || work.length > 0) return;
    schedule(wait);
  });
  // Another tab can delete a session that is open here. The next save brings it back,
  // and it needs both parts, not only the one that has changed.
  completers.push((savedName) => {
    for (const [name, value] of saved) {
      if (sessionOf(name) !== sessionOf(savedName) || pending.has(name) || localStorage.getItem(name) !== null) continue;
      pending.set(name, value);
      write(name, value, serialize(value));
    }
  });
  discarders.push(() => {
    stop();
    pending.clear();
  });

  const saveInBackground = () => {
    const started = new Map(pending);
    const startedAt = performance.now();
    retrying = false;
    work = [...pending].map(([name, value]) => ({ name, value, steps: serializeInSteps(value) }));
    const runSlice = () => {
      // Without this, an error below would leave the timer set and end autosave.
      timer = null;
      // A hidden page has nothing to keep responsive. Browsers slow its timers down to
      // one a second or a minute, so slices would take minutes there.
      const end = document.visibilityState === 'hidden' ? Infinity : performance.now() + SLICE_MS;
      while (work.length > 0) {
        const { name, value, steps } = work[0];
        const step = steps.next();
        if (step.done) {
          work.shift();
          write(name, value, step.value);
        }
        if (performance.now() >= end) {
          if (timer) clearTimeout(timer);
          timer = setTimeout(runSlice);
          return;
        }
      }
      wait = Math.min(MAX_WAIT_MS, Math.max(MIN_WAIT_MS, (performance.now() - startedAt) * WAIT_PER_SAVE_MS));
      // Changes made during this save wait for the next one.
      const changed = [...pending].some(([name, value]) => started.get(name) !== value);
      if (pending.size > 0) schedule(changed ? wait : RETRY_MS);
    };
    runSlice();
  };

  return {
    getItem(name) {
      const raw = localStorage.getItem(name);
      if (raw === null) return null;
      let value: StorageValue<S>;
      try {
        value = deserialize<S>(raw);
      } catch (e) {
        // A newer version of the app may still read it, so nothing may replace it.
        console.warn('[session-storage] could not read', name, e);
        unreadable.add(name);
        return null;
      }
      unreadable.delete(name);
      saved.set(name, value);
      return value;
    },

    setItem(name, value) {
      if (unreadable.has(name)) return;
      const latest = pending.get(name) ?? saved.get(name);
      if (latest && sameFields(latest.state, value.state)) return;
      pending.set(name, value);
      if (!timer || retrying) schedule(wait);
    },

    removeItem(name) {
      // A background save must not bring it back.
      work = work.filter((job) => job.name !== name);
      pending.delete(name);
      saved.delete(name);
      unreadable.delete(name);
      reportSave(name, true);
      localStorage.removeItem(name);
      backUpSoon();
    },
  };
}
