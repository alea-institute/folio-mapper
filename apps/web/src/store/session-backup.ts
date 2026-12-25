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
/** A browser that blocks IndexedDB may never answer, and the app must still start. */
const OPEN_LIMIT_MS = 1000;

let database: Promise<IDBDatabase | null> | null = null;
/** What this tab knows the backup to hold. */
const known = new Map<string, string>();
let complete = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  database ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      setTimeout(() => resolve(null), OPEN_LIMIT_MS);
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
  timer ??= setTimeout(() => {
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

/** Bring back what localStorage lost. Call this before anything reads a session. */
export async function restoreLostSessions(): Promise<void> {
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
    // Remove first, so that the rest has room.
    for (const key of readSessions().keys()) if (!backup.has(key)) localStorage.removeItem(key);
    backup.forEach((value, key) => key !== COUNT_KEY && localStorage.setItem(key, value));
    localStorage.setItem(COUNT_KEY, String(count));
  } catch (e) {
    console.warn('[session-backup] could not restore', e);
  }
}
