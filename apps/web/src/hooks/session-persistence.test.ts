import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { MappingResponse } from '@folio-mapper/core';

// Several browser tabs share one localStorage. Each test boots tabs through the
// real stores and the real hook, with module state reset between tabs.

class FakeStorage {
  data = new Map<string, string>();
  constructor(public quota = Infinity) {}
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) {
    let used = k.length + v.length;
    for (const [key, value] of this.data) if (key !== k) used += key.length + value.length;
    if (used > this.quota) throw new DOMException('full', 'QuotaExceededError');
    this.data.set(k, v);
  }
  removeItem(k: string) { this.data.delete(k); }
  clear() { this.data.clear(); }
}

const REGISTRY = 'folio-mapper-session-registry';
let local: FakeStorage;
let ids = 0;

const registry = () => JSON.parse(local.getItem(REGISTRY) ?? '[]');

function response(items: number, candidates = 1): MappingResponse {
  return {
    items: Array.from({ length: items }, (_, i) => ({
      item_index: i,
      item_text: `Item ${i}`,
      total_candidates: candidates,
      branch_groups: [
        {
          branch: 'Area of Law',
          branch_color: '#111111',
          candidates: Array.from({ length: candidates }, (_, c) => ({
            label: `Concept ${c}`,
            iri: `https://example.org/R${c}`,
            iri_hash: `R${c}`,
            definition: 'A definition '.repeat(20),
            synonyms: ['One', 'Two'],
            branch: 'Area of Law',
            branch_color: '#111111',
            hierarchy_path: [{ label: 'Area of Law', iri_hash: 'RA' }],
            score: 90 - i - c,
          })),
        },
      ],
    })),
    total_items: items,
    branches_available: [],
  } as unknown as MappingResponse;
}

/** Open a tab. Pass the previous tab's sessionStorage to model a reload. */
async function openTab(session = new FakeStorage()) {
  vi.resetModules();
  vi.stubGlobal('sessionStorage', session);
  const { useMappingStore } = await import('../store/mapping-store');
  const { useInputStore } = await import('../store/input-store');
  const { useSession } = await import('./useSession');
  const { result, unmount } = renderHook(() => useSession());
  await act(async () => {});
  // Tests drive the stores directly; nothing here asserts on rendered output.
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  return { mapping: useMappingStore, input: useInputStore, hook: result, session, unmount };
}

type Tab = Awaited<ReturnType<typeof openTab>>;

/** One interval, and time for the save itself, which runs in short slices. */
const saveInterval = () => act(() => void vi.advanceTimersByTime(6000));

beforeEach(() => {
  vi.useFakeTimers();
  local = new FakeStorage();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('crypto', { randomUUID: () => `tab-${++ids}` });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('tab identity', () => {
  it('lists a session that the user types long after the tab has opened', async () => {
    const { input } = await openTab();
    saveInterval(); // The empty results save first.
    act(() => input.getState().setTextInput('Contract Law'));
    saveInterval();
    expect(registry()).toMatchObject([{ totalNodes: 0, sourceFile: 'Pasted text' }]);

    // The user clears the text again, so nothing is left to come back to.
    act(() => input.getState().setTextInput(''));
    saveInterval();
    expect(registry()).toEqual([]);
    expect([...local.data.keys()].filter((key) => key.endsWith('-input'))).toEqual([]);
  });

  it('does not delete a review to make room for text that the user only typed', async () => {
    const reviews = ['a', 'b', 'c', 'd', 'e'].map((tabId, i) => ({
      tabId, updatedAt: `2026-01-0${i + 1}T00:00:00Z`, createdAt: '2026-01-01T00:00:00Z',
      totalNodes: 40, completed: 40, skipped: 0, sourceFile: `${tabId}.csv`,
    }));
    for (const { tabId } of reviews) local.setItem(`folio-mapper-session-${tabId}-mapping`, '{"state":{},"version":0}');
    local.setItem('folio-mapper-session-registry', JSON.stringify(reviews));

    const tab = new FakeStorage();
    tab.setItem('folio-tab-id', 'new');
    const { input } = await openTab(tab);
    saveInterval();
    act(() => input.getState().setTextInput('x'));
    saveInterval();
    expect(registry()).toHaveLength(6);
    expect(local.getItem('folio-mapper-session-a-mapping')).not.toBeNull();
  });

  it('lists the first session a new user creates', async () => {
    const tab = await openTab();
    tab.input.getState().setTextInput('Contract Law');
    tab.mapping.getState().startMapping(response(1), 1);
    saveInterval();
    expect(registry()).toMatchObject([{ totalNodes: 1, sourceFile: 'Pasted text' }]);
  });

  it('saves within about a second of a change', async () => {
    const { input } = await openTab();
    act(() => input.getState().setTextInput('first'));
    act(() => void vi.advanceTimersByTime(1100));
    expect(registry()).toHaveLength(1);
  });

  it('opens and saves on plain HTTP, where browsers offer no randomUUID', async () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => bytes.fill(++ids),
    });
    const first = await openTab();
    const second = await openTab();
    first.input.getState().setTextInput('first');
    second.input.getState().setTextInput('second');
    saveInterval();
    expect((await openTab(first.session)).input.getState().textInput).toBe('first');
    expect((await openTab(second.session)).input.getState().textInput).toBe('second');
  });

  it('keeps the work of two ordinary tabs apart', async () => {
    const first = await openTab();
    const second = await openTab();
    first.input.getState().setTextInput('first');
    second.input.getState().setTextInput('second');
    saveInterval();
    expect((await openTab(first.session)).input.getState().textInput).toBe('first');
    expect((await openTab(second.session)).input.getState().textInput).toBe('second');
  });

  it('keeps work saved under the shared placeholder keys when other sessions exist', async () => {
    const other = await openTab();
    other.input.getState().setTextInput('other');
    other.mapping.getState().startMapping(response(1), 1);
    saveInterval();
    local.setItem(
      'folio-mapper-session-placeholder-input',
      JSON.stringify({ state: { screen: 'input', textInput: 'orphan' }, version: 0 }),
    );
    const tab = await openTab();
    expect(tab.input.getState().textInput).toBe('orphan');
    saveInterval();
    expect(registry()).toHaveLength(2);
    expect(local.getItem('folio-mapper-session-placeholder-input')).toBeNull();
  });

  it('does not list a tab that holds no work', async () => {
    const tab = await openTab();
    tab.mapping.getState().setFolioStatus({ loaded: true, concept_count: 1, loading: false, error: null });
    saveInterval();
    expect(registry()).toEqual([]);
  });

  it('forgets a session the user starts over', async () => {
    const tab = await openTab();
    tab.input.getState().setTextInput('x');
    tab.mapping.getState().startMapping(response(1), 1);
    saveInterval();
    act(() => tab.hook.current.handleStartFresh());
    saveInterval();
    expect(registry()).toEqual([]);
  });
});

describe('autosave', () => {
  it('saves unsaved changes when the page closes', async () => {
    const tab = await openTab();
    tab.input.getState().setTextInput('typed a second ago');
    window.dispatchEvent(new Event('pagehide'));
    expect((await openTab(tab.session)).input.getState().textInput).toBe('typed a second ago');
  });

  it('saves within one interval while other state keeps changing', async () => {
    const tab = await openTab();
    tab.mapping.getState().startMapping(response(1), 1);
    for (let i = 0; i < 6; i++) {
      tab.mapping.getState().setNote(0, `note ${i}`);
      vi.advanceTimersByTime(1000);
    }
    expect((await openTab(tab.session)).mapping.getState().notes[0]).toBeTruthy();
  });

  it('restores items, scores, and unloaded holes exactly', async () => {
    const tab = await openTab();
    const full = response(4, 5);
    const items = [...full.items];
    delete items[2];
    tab.mapping.setState({ mappingResponse: { ...full, items } });
    saveInterval();
    const restored = (await openTab(tab.session)).mapping.getState().mappingResponse!;
    expect(restored.items[2]).toBeNull();
    expect(restored).toEqual({ ...full, items: [items[0], items[1], null, items[3]] });
  });

  it('stores a shared concept once', async () => {
    const tab = await openTab();
    tab.mapping.getState().startMapping(response(50, 20), 50);
    saveInterval();
    const saved = [...local.data].find(([k]) => k.endsWith('-mapping'))![1];
    expect(saved.length).toBeLessThan(JSON.stringify(response(50, 20)).length / 10);
  });

  it('still reads a session saved before the compact format', async () => {
    const session = new FakeStorage();
    session.setItem('folio-tab-id', 'old');
    local.setItem(
      'folio-mapper-session-old-mapping',
      JSON.stringify({ state: { mappingResponse: response(2, 2) }, version: 0 }),
    );
    expect((await openTab(session)).mapping.getState().mappingResponse).toEqual(response(2, 2));
  });

  /** Every item brings its own concepts, as unrelated rows of a long list do. */
  function longList(items: number): MappingResponse {
    const long = response(items, 40);
    long.items.forEach((item, i) =>
      item.branch_groups[0].candidates.forEach((candidate, c) => {
        candidate.iri_hash = `R${i}-${c}`;
        candidate.label = `Größe ${i}-${c} 契約`;
      }),
    );
    return long;
  }

  it('keeps a list whose text is larger than the storage limit', async () => {
    local = new FakeStorage(5_000_000);
    vi.stubGlobal('localStorage', local);
    const list = longList(400);
    expect(JSON.stringify(list).length).toBeGreaterThan(6_000_000);

    const tab = await openTab();
    tab.mapping.getState().startMapping(list);
    saveInterval();
    tab.unmount();

    const reloaded = await openTab(tab.session);
    expect(reloaded.mapping.getState().mappingResponse).toEqual(list);
  });

  it('saves only characters that every browser stores unchanged', async () => {
    const tab = await openTab();
    tab.mapping.getState().startMapping(longList(100));
    saveInterval();
    const raw = [...local.data].find(([key]) => key.endsWith('-mapping'))![1];
    expect(raw.startsWith('{')).toBe(false);
    // Lone surrogates and control characters do not survive in all of them.
    const unsafe = [...raw].filter((c) => c < ' ' || (c >= '\ud800' && c <= '\udfff'));
    expect(unsafe).toEqual([]);
  });

  it('lets the page work while it saves a long list', async () => {
    const tab = await openTab();
    tab.mapping.getState().startMapping(longList(400));
    const turns: number[] = [];
    while (vi.getTimerCount() > 0) {
      const start = performance.now();
      vi.advanceTimersToNextTimer();
      turns.push(performance.now() - start);
    }
    const total = turns.reduce((sum, ms) => sum + ms, 0);
    expect(Math.max(...turns)).toBeLessThan(total / 3);
  });

  it('keeps a change made during a save, also when the page closes', async () => {
    for (const end of [saveInterval, () => window.dispatchEvent(new Event('pagehide'))]) {
      const tab = await openTab();
      tab.mapping.getState().startMapping(longList(200));
      vi.advanceTimersByTime(5000);
      tab.mapping.getState().setNote(0, 'late');
      end();
      const { mapping } = await openTab(tab.session);
      expect(mapping.getState().notes[0]).toBe('late');
      expect(mapping.getState().mappingResponse?.items).toHaveLength(200);
    }
  });

  it('saves in one go while the page is hidden, where browsers slow timers down', async () => {
    const tab = await openTab();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    tab.mapping.getState().startMapping(longList(400));
    vi.advanceTimersByTime(5000);
    expect(vi.getTimerCount()).toBe(0);
    const { mapping } = await openTab(tab.session);
    expect(mapping.getState().mappingResponse?.items).toHaveLength(400);
  });

  it('saves again after a save that failed with an error', async () => {
    const { createSessionStorage } = await import('../store/session-storage');
    const storage = createSessionStorage<object>();
    void storage.setItem('list', { state: { mappingResponse: { items: [{}] } } });
    expect(() => vi.advanceTimersByTime(6000)).toThrow();
    void storage.setItem('list', { state: { mappingResponse: longList(3) } });
    saveInterval();
    expect(local.getItem('list')).toContain('Item 2');
  });

  it('does not bring back a session that was removed during a save', async () => {
    const { createSessionStorage } = await import('../store/session-storage');
    const storage = createSessionStorage<object>();
    void storage.setItem('gone', { state: { mappingResponse: longList(200) } });
    vi.advanceTimersByTime(5000);
    storage.removeItem('gone');
    saveInterval();
    expect(local.getItem('gone')).toBeNull();
  });

  it('saves an ordinary list as readable text', async () => {
    const tab = await openTab();
    tab.mapping.getState().startMapping(response(20, 5));
    saveInterval();
    const raw = [...local.data].find(([key]) => key.endsWith('-mapping'))![1];
    expect(JSON.parse(raw).state.mappingResponse.items).toHaveLength(20);
  });

  it('reports a session the browser cannot store, until a save succeeds', async () => {
    const tab = await openTab();
    const { useSaveStatus } = await import('../store/session-storage');
    local = new FakeStorage(3000);
    vi.stubGlobal('localStorage', local);
    tab.input.getState().setTextInput('x'.repeat(4000));
    saveInterval();
    expect(useSaveStatus.getState().failed).toBe(true);
    tab.input.getState().setTextInput('short');
    saveInterval();
    expect(useSaveStatus.getState().failed).toBe(false);
  });

  it('saves both parts of a session that another tab has deleted', async () => {
    const tab = await openTab();
    tab.input.getState().setTextInput('Contract Law');
    tab.mapping.getState().startMapping(response(2), 2);
    saveInterval();
    const keys = () => [...local.data.keys()].filter((key) => /-(mapping|input)$/.test(key)).sort();
    const before = keys();
    expect(before).toHaveLength(2);

    // Another tab deletes it. Without a change here, it stays deleted.
    (await import('../store/session-registry')).deleteFromRegistry(registry()[0].tabId);
    window.dispatchEvent(new Event('pagehide'));
    expect(keys()).toEqual([]);

    tab.mapping.getState().setNote(0, 'still at work');
    saveInterval();
    expect(keys()).toEqual(before);
    expect(local.getItem(before[0])).toContain('Contract Law');
    expect(registry()).toMatchObject([{ totalNodes: 2, sourceFile: 'Pasted text' }]);
  });

  it('saves what did not fit once there is room, without a new edit of it', async () => {
    const tab = await openTab();
    const { useSaveStatus } = await import('../store/session-storage');
    const reported = () => useSaveStatus.getState().failed;
    const savedInput = () => [...local.data].find(([key]) => key.endsWith('-input'))?.[1] ?? '';
    local = new FakeStorage(3000);
    vi.stubGlobal('localStorage', local);
    tab.input.getState().setTextInput('x'.repeat(4000));
    saveInterval();
    expect(reported()).toBe(true);

    // Room returns, and another part of the session saves.
    local.quota = 5000;
    tab.mapping.getState().setNote(0, 'note');
    saveInterval();
    expect(reported()).toBe(false);
    expect(savedInput()).toContain('xxx');

    tab.input.getState().setTextInput('z'.repeat(6000));
    saveInterval();
    expect(reported()).toBe(true);
    // The user deletes another session. The save follows at once.
    local.quota = 7000;
    (await import('../store/session-registry')).deleteFromRegistry('another');
    act(() => void vi.advanceTimersByTime(1500));
    expect(reported()).toBe(false);

    tab.input.getState().setTextInput('y'.repeat(9000));
    saveInterval();
    expect(reported()).toBe(true);
    // Room returns while nothing changes here, as when another tab deletes a session.
    local.quota = Infinity;
    act(() => void vi.advanceTimersByTime(20_000));
    expect(reported()).toBe(false);
    expect(savedInput()).toContain('yyy');
  });
});

describe('resuming', () => {
  async function saveSession(text: string) {
    const tab = await openTab();
    act(() => tab.hook.current.handleStartFresh());
    tab.input.getState().setTextInput(text);
    tab.mapping.getState().startMapping(response(1), 1);
    saveInterval();
    return tab;
  }

  it('does not push out other sessions when new tabs keep resuming the last one', async () => {
    await saveSession('older work');
    vi.advanceTimersByTime(1000);
    await saveSession('latest work');
    for (let i = 0; i < 8; i++) {
      vi.advanceTimersByTime(1000);
      const tab = await openTab();
      expect(tab.input.getState().textInput).toBe('latest work');
      tab.mapping.getState().setNote(0, `day ${i}`);
      saveInterval();
    }
    const texts = registry().map(
      (r: { tabId: string }) =>
        JSON.parse(local.getItem(`folio-mapper-session-${r.tabId}-input`)!).state.textInput,
    );
    expect(texts).toContain('older work');
    expect(texts).toHaveLength(5);
  });

  it.each([
    ['a new search', (tab: Tab) => tab.mapping.getState().startMapping(response(1), 1)],
    ['another list', (tab: Tab) => tab.input.getState().setParseResult(null)],
    ['other text', (tab: Tab) => tab.input.getState().setTextInput('other work')],
  ])('keeps the original once its copy holds %s', async (_name, replace) => {
    for (const text of ['oldest work', 'older work', 'finished review']) {
      const tab = await saveSession(text);
      tab.mapping.getState().setNote(0, text);
      saveInterval();
    }
    const copy = await openTab();
    expect(copy.input.getState().textInput).toBe('finished review');
    replace(copy);
    copy.mapping.getState().setNote(0, 'changed');
    saveInterval();
    await saveSession('newer work');
    await saveSession('newest work');

    const notes = registry().map(
      (r: { tabId: string }) =>
        JSON.parse(local.getItem(`folio-mapper-session-${r.tabId}-mapping`)!).state.notes[0],
    );
    expect(notes).toHaveLength(5);
    expect(notes).toContain('finished review');
    expect(notes).not.toContain('oldest work');
  });

  /** Fill the list with a last session, and open a tab that resumes a copy of it. */
  async function copyOfLastInFullList() {
    for (const text of ['one', 'two', 'three', 'four']) {
      await saveSession(text);
      vi.advanceTimersByTime(1000);
    }
    const original = await saveSession('last');
    vi.advanceTimersByTime(1000);
    const copy = await openTab();
    expect(copy.input.getState().textInput).toBe('last');
    expect(registry()).toHaveLength(5);
    return { original, copy };
  }

  it('keeps the last session in a full list once its copy holds other text', async () => {
    const { original, copy } = await copyOfLastInFullList();
    copy.input.getState().setTextInput('other work');
    copy.mapping.getState().startMapping(response(2), 2);
    saveInterval();
    const reloaded = await openTab(original.session);
    expect(reloaded.input.getState().textInput).toBe('last');
    expect(reloaded.mapping.getState().mappingResponse?.items).toHaveLength(1);
    expect(registry()).toHaveLength(5);
  });

  it('shows the same work when the original of a copy reloads with a full list', async () => {
    const { original, copy } = await copyOfLastInFullList();
    expect((await openTab(original.session)).input.getState().textInput).toBe('last');
    expect((await openTab(copy.session)).input.getState().textInput).toBe('last');
  });

  it('does not bring back a session the user started over', async () => {
    const original = await saveSession('last');
    vi.advanceTimersByTime(1000);
    const copy = await openTab();
    act(() => original.hook.current.handleStartFresh());
    copy.input.getState().setTextInput('other work');
    copy.mapping.getState().setNote(0, 'x');
    saveInterval();
    expect((await openTab(original.session)).input.getState().textInput).toBe('');
    expect(registry()).toHaveLength(1);
  });

  it('opens the last session when storage has no room for a second copy', async () => {
    const tab = await saveSession('x'.repeat(2000));
    tab.unmount();
    const used = [...local.data].reduce((n, [k, v]) => n + k.length + v.length, 0);
    const small = new FakeStorage(used + 500);
    local.data.forEach((v, k) => small.setItem(k, v));
    local = small;
    vi.stubGlobal('localStorage', local);
    const next = await openTab();
    expect(next.input.getState().textInput).toBe('x'.repeat(2000));
    expect(next.mapping.getState().mappingResponse?.items).toHaveLength(1);
    expect(registry()).toHaveLength(1);
  });

  it('saves the current session before the picker replaces it', async () => {
    const other = await saveSession('other');
    const tab = await saveSession('mine');
    tab.mapping.getState().setNote(0, 'just typed');
    const mine = tab.session.getItem('folio-tab-id');
    act(() => tab.hook.current.handlePickerResume(other.session.getItem('folio-tab-id')!));
    await act(async () => {});
    expect(tab.input.getState().textInput).toBe('other');
    expect(local.getItem(`folio-mapper-session-${mine}-mapping`)).toContain('just typed');
  });

  it('does not keep the current results when the resumed session has none', async () => {
    const tab = await saveSession('mine');
    local.setItem(
      'folio-mapper-session-textonly-input',
      JSON.stringify({ state: { screen: 'input', textInput: 'text only' }, version: 0 }),
    );
    act(() => tab.hook.current.handlePickerResume('textonly'));
    await act(async () => {});
    expect(tab.input.getState().textInput).toBe('text only');
    expect(tab.mapping.getState().mappingResponse).toBeNull();
  });
});

describe('a saved session that cannot be read', () => {
  const keyOf = (tab: Tab, part: string) =>
    `folio-mapper-session-${tab.session.getItem('folio-tab-id')}-${part}`;

  async function savedTab() {
    const tab = await openTab();
    tab.input.getState().setTextInput('my list');
    tab.input.getState().setScreen('mapping');
    tab.mapping.getState().startMapping(response(2), 2);
    saveInterval();
    return tab;
  }

  const damages: [string, string][] = [
    ['cut-off text', '{"state":{"mappingRes'],
    ['a compressed format it does not know', 'zip2:9:abc'],
    ['no state', '{}'],
  ];

  describe.each(damages)('%s', (_name, damaged) => {
    it.each(['reload', 'new tab'])('stays as it is after a %s', async (how) => {
      const before = await savedTab();
      const [mappingKey, inputKey] = [keyOf(before, 'mapping'), keyOf(before, 'input')];
      const input = local.getItem(inputKey);
      local.setItem(mappingKey, damaged);

      const tab = await openTab(how === 'reload' ? before.session : undefined);
      expect(tab.input.getState()).toMatchObject({ textInput: 'my list', screen: 'input' });
      tab.input.getState().setTextInput('new work');
      // The app does this at every start, and it makes the store save.
      tab.mapping.getState().setFolioStatus({ loaded: true, concept_count: 1, loading: false, error: null });
      saveInterval();

      expect(local.getItem(mappingKey)).toBe(damaged);
      expect(local.getItem(inputKey)).toBe(input);
      const next = await openTab(tab.session);
      expect(next.input.getState().textInput).toBe('new work');
    });
  });

  it('keeps the results when only the input is damaged', async () => {
    const before = await savedTab();
    const inputKey = keyOf(before, 'input');
    local.setItem(inputKey, 'damaged');
    const tab = await openTab(before.session);
    expect(tab.mapping.getState().mappingResponse?.items).toHaveLength(2);
    expect(tab.input.getState().screen).toBe('mapping');
    saveInterval();
    expect(local.getItem(inputKey)).toBe('damaged');
  });

  it('leaves the current work open when the picker cannot read any of another session', async () => {
    const other = await savedTab();
    const otherId = other.session.getItem('folio-tab-id')!;
    const tab = await openTab();
    act(() => tab.hook.current.handleStartFresh());
    tab.input.getState().setTextInput('current work');
    local.setItem(keyOf(other, 'mapping'), 'damaged');
    local.setItem(keyOf(other, 'input'), 'damaged');
    act(() => tab.hook.current.handlePickerResume(otherId));
    expect(tab.input.getState().textInput).toBe('current work');
    const { useSaveStatus } = await import('../store/session-storage');
    expect(useSaveStatus.getState().unreadable).toBe(true);
  });
});
