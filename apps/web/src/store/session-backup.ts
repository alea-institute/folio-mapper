// A second copy of the saved sessions, for when the browser or the computer stops
// without a warning.
//
// Chromium keeps localStorage in memory and limits how fast it goes to disk: the
// first write waits five seconds, and later ones a minute or, for a long list,
// several. A browser that stops before then loses them all. IndexedDB reaches the
// disk within milliseconds. Both hold the same count of backups, and that count goes
// to disk together with the sessions, so a lower one in localStorage tells that it
// lost writes.

const DATABASE = 'folio-mapper-backup';
const STORE = 'sessions';
/** Covers the data of every session, and the list of sessions. */
const PREFIX = 'folio-mapper-session-';
const COUNT_KEY = 'folio-mapper-backup-count';
const REGISTRY_KEY = 'folio-mapper-session-registry';
/** A browser that blocks IndexedDB may never answer, and the app must still start. */
const START_LIMIT_MS = 3000;

let database: Promise<IDBDatabase | null> | null = null;
/** What this tab knows the backup to hold. */
const known = new Map<string, string>();
let complete = false;
let timer: ReturnType<typeof setTimeout> | null = null;
/** No backup runs before this ends, because it would replace what is still to come back. */
let restored: Promise<void> = Promise.resolve();

function openDatabase(): Promise<IDBDatabase | null> {
  database ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return database;
}

const readCount = () => Number(localStorage.getItem(COUNT_KEY)) || 0;

function readSessions(): Map<string, string> {
  const sessions = new Map<string, string>();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    const value = key?.startsWith(PREFIX) ? localStorage.getItem(key) : null;
    if (key && value !== null) sessions.set(key, value);
  }
  return sessions;
}

const done = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });

async function backUp(): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  try {
    const transaction = db.transaction(STORE, 'readwrite');
    const store = transaction.objectStore(STORE);
    // The first backup of a tab replaces everything, whatever an earlier one left.
    if (!complete) {
      store.openCursor().onsuccess = (event) => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
        if (!cursor) return;
        if (cursor.key !== COUNT_KEY && localStorage.getItem(String(cursor.key)) === null) cursor.delete();
        cursor.continue();
      };
    }
    const sessions = readSessions();
    for (const [key, value] of sessions) if (known.get(key) !== value) store.put(value, key);
    for (const key of known.keys()) if (!sessions.has(key)) store.delete(key);
    const stored = store.get(COUNT_KEY);
    stored.onsuccess = () => {
      const count = Math.max(readCount(), Number(stored.result) || 0) + 1;
      try {
        localStorage.setItem(COUNT_KEY, String(count));
      } catch {
        // No room is left for even a number. A count that only the backup has would
        // tell the next start that localStorage lost something.
        return;
      }
      store.put(count, COUNT_KEY);
    };
    await done(transaction);
    complete = true;
    known.clear();
    sessions.forEach((value, key) => known.set(key, value));
  } catch (e) {
    // The sessions are still in localStorage, as they were without a backup.
    console.warn('[session-backup] could not back up', e);
    complete = false;
    known.clear();
  }
}

/** Copy what changed in the saved sessions, once the current task is done. */
export function backUpSoon(): void {
  if (typeof indexedDB === 'undefined') return;
  timer ??= setTimeout(async () => {
    await restored;
    timer = null;
    void backUp();
  });
}

if (typeof window !== 'undefined') {
  // Another tab saved this and backs it up itself.
  window.addEventListener('storage', ({ key, newValue }) => {
    if (!key?.startsWith(PREFIX)) return;
    if (newValue === null) known.delete(key);
    else known.set(key, newValue);
  });
}

type Records = Map<string, { tabId: string }>;

/** The list of sessions, by tab. An unreadable list counts as empty, as in the app. */
function recordsOf(registry: string | undefined): Records {
  try {
    const list: { tabId: string }[] = JSON.parse(registry ?? '[]');
    return new Map(list.map((record) => [record.tabId, record]));
  } catch {
    return new Map();
  }
}

/** The backup's list, with every change that the app made since it started. */
function mergeRegistry(backup?: string, atStart?: string, now?: string): string {
  const [records, old, current] = [backup, atStart, now].map(recordsOf);
  for (const tabId of old.keys()) if (!current.has(tabId)) records.delete(tabId);
  for (const [tabId, record] of current) {
    if (JSON.stringify(record) !== JSON.stringify(old.get(tabId))) records.set(tabId, record);
  }
  return JSON.stringify([...records.values()]);
}

/** @param atStart - The sessions as the app found them. It may have changed some since. */
async function restore(atStart: Map<string, string>): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  try {
    const store = db.transaction(STORE).objectStore(STORE);
    const all = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const count = Number(await all(store.get(COUNT_KEY))) || 0;
    if (count <= readCount()) return;
    const [keys, values] = await Promise.all([all(store.getAllKeys()), all(store.getAll())]);
    const backup = new Map(keys.map((key, i) => [String(key), String(values[i])]));
    backup.delete(COUNT_KEY);

    const now = readSessions();
    if (now.get(REGISTRY_KEY) !== atStart.get(REGISTRY_KEY)) {
      backup.set(REGISTRY_KEY, mergeRegistry(...[backup, atStart, now].map((m) => m.get(REGISTRY_KEY))));
      atStart.delete(REGISTRY_KEY);
      now.delete(REGISTRY_KEY);
    }
    const lost = [...new Set([...backup.keys(), ...now.keys()])].filter(
      (key) => now.get(key) === atStart.get(key) && now.get(key) !== backup.get(key),
    );
    // The ones that shrink go first and make room for the others. One that does not fit
    // leaves its older version in place.
    const growth = (key: string) => (backup.get(key)?.length ?? 0) - (atStart.get(key)?.length ?? 0);
    for (const key of lost.sort((a, b) => growth(a) - growth(b))) {
      try {
        if (backup.has(key)) localStorage.setItem(key, backup.get(key)!);
        else localStorage.removeItem(key);
      } catch (e) {
        console.warn('[session-backup] no room to restore', key, e);
      }
    }
    localStorage.setItem(COUNT_KEY, String(count));
  } catch (e) {
    console.warn('[session-backup] could not restore', e);
  }
}

/**
 * Bring back what localStorage lost. Call this before anything reads a session.
 *
 * A slow disk can take longer than the app may wait. The rest then happens behind the
 * running app, which finds the sessions in its list of recent ones.
 */
export async function restoreLostSessions(): Promise<void> {
  restored = restore(readSessions());
  let limit: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([restored, new Promise((resolve) => { limit = setTimeout(resolve, START_LIMIT_MS); })]);
  clearTimeout(limit);
}
