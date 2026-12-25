// Session registry — pure named functions over localStorage, no framework imports.
// Maintains an index of all saved per-tab sessions, enforces LRU cap (D-09),
// and stores only UI metadata (no secrets, no auth tokens) per the threat model.

export interface SessionRecord {
  tabId: string;
  updatedAt: string;     // ISO 8601; bumped only inside debounced setItem, never in store actions
  createdAt: string;     // ISO 8601; set once on first upsert
  totalNodes: number;    // From mapping state (for % progress display)
  completed: number;     // Completed node count
  skipped: number;       // Skipped node count
  sourceFile: string | null;  // Auto-derived display name (filename or null)
  customName?: string | null; // User-supplied name; overrides sourceFile in display
  /**
   * The session this one was resumed from, as it stood at that moment. Removed
   * once this session holds other work.
   */
  copiedFrom?: { tabId: string; updatedAt: string };
}

export const REGISTRY_KEY = 'folio-mapper-session-registry';
export const MAX_SESSIONS = 5;

/**
 * Read and parse the session registry from localStorage.
 * Returns [] on missing key or JSON parse failure (JSON.parse safety pattern).
 */
export function readRegistry(): SessionRecord[] {
  try {
    const raw = localStorage.getItem(REGISTRY_KEY);
    if (!raw) return [];
    // WR-02: validate shape — a corrupted/non-array value (object, number, or a
    // truncated write) must not crash downstream .findIndex / .sort / registry[0].
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is SessionRecord => r != null && typeof r.tabId === 'string',
    );
  } catch {
    return [];
  }
}

/**
 * True when a newer session continues this one, and this one has not changed
 * since. Deleting it loses nothing.
 */
function isSuperseded(record: SessionRecord, registry: SessionRecord[]): boolean {
  return registry.some(
    (r) =>
      r.copiedFrom?.tabId === record.tabId && r.copiedFrom.updatedAt === record.updatedAt,
  );
}

/**
 * Record that the session stored under `key` no longer continues the one it was
 * resumed from: its input or its results were replaced. The original is then the
 * only copy of that work, so it must not count as superseded.
 */
export function forgetCopySource(key: string | undefined): void {
  const registry = readRegistry();
  const record = registry.find((r) => r.copiedFrom && key?.includes(r.tabId));
  if (!record) return;
  delete record.copiedFrom;
  try {
    localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry));
  } catch (e) {
    console.warn('[session-registry] could not update the registry', e);
  }
}

/**
 * Delete every superseded session to free space, except the one that owns
 * `keepKey`. Returns false when there was nothing to delete.
 */
export function dropSupersededSessions(keepKey: string): boolean {
  const registry = readRegistry();
  const superseded = registry.filter(
    (r) => isSuperseded(r, registry) && !keepKey.includes(r.tabId),
  );
  superseded.forEach((r) => deleteFromRegistry(r.tabId));
  return superseded.length > 0;
}

/**
 * Upsert a session record into the registry.
 *
 * D-14: The supplied record already has updatedAt stamped by the caller (the
 *       debounced write path stamps it at write time — Pitfall 3 guard).
 * D-09: After upsert, sort descending by updatedAt and evict down to
 *       MAX_SESSIONS: superseded copies first, then the oldest sessions.
 *       Evicted records have their two namespaced data keys removed from
 *       localStorage.
 *
 * CRITICAL (Pitfall 4): The supplied record's updatedAt is "now" (from the
 * debounced write), so the current tab is always rank 0 and is NEVER evicted.
 */
export function upsertRegistry(record: SessionRecord): void {
  const registry = readRegistry();

  // Replace existing record for this tabId, or append if new
  const idx = registry.findIndex((r) => r.tabId === record.tabId);
  if (idx >= 0) {
    registry[idx] = record;
  } else {
    registry.push(record);
  }

  // Sort descending by updatedAt — most-recently-modified is rank 0
  registry.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  // Enforce the cap. Every ordinary new tab resumes a copy of the last session,
  // so without the superseded check those copies push out the user's other work.
  while (registry.length > MAX_SESSIONS) {
    const superseded = registry.filter((r, i) => i > 0 && isSuperseded(r, registry));
    const e = superseded.pop() ?? registry[registry.length - 1];
    registry.splice(registry.indexOf(e), 1);
    localStorage.removeItem(`folio-mapper-session-${e.tabId}-mapping`);
    localStorage.removeItem(`folio-mapper-session-${e.tabId}-input`);
  }

  // Persist the trimmed array with QuotaExceeded guard (Pitfall 3 / session-storage.ts pattern)
  try {
    localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry));
  } catch (e) {
    if (e instanceof DOMException && e.name === 'QuotaExceededError') {
      console.warn('[session-registry] localStorage quota exceeded, skipping registry write');
    } else {
      throw e;
    }
  }
}

/**
 * Remove a session record from the registry and delete its two namespaced
 * data keys from localStorage.
 */
export function deleteFromRegistry(tabId: string): void {
  const registry = readRegistry().filter((r) => r.tabId !== tabId);
  // Remove the evicted session's data keys
  localStorage.removeItem(`folio-mapper-session-${tabId}-mapping`);
  localStorage.removeItem(`folio-mapper-session-${tabId}-input`);
  // Write updated registry back (no QuotaExceeded risk on delete — we're shrinking)
  try {
    localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry));
  } catch (e) {
    if (e instanceof DOMException && e.name === 'QuotaExceededError') {
      console.warn('[session-registry] localStorage quota exceeded, skipping registry write on delete');
    } else {
      throw e;
    }
  }
}

/**
 * Set (or clear) a custom display name on the given session record.
 *
 * Behaviour:
 *  - Trims the supplied name. If the trimmed value is non-empty it is stored as
 *    customName; an empty/whitespace-only name clears customName back to null.
 *  - No-op when tabId is not found in the registry (no throw).
 *  - Does NOT mutate updatedAt — renaming must not bump the session to rank 0.
 *  - Does NOT re-sort — ordering is the responsibility of upsertRegistry's write path.
 */
export function renameSession(tabId: string, name: string): void {
  const registry = readRegistry();
  const idx = registry.findIndex((r) => r.tabId === tabId);
  if (idx < 0) return; // no-op for unknown tabId

  const trimmed = name.trim();
  registry[idx] = {
    ...registry[idx],
    customName: trimmed.length > 0 ? trimmed : null,
  };

  try {
    localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry));
  } catch (e) {
    if (e instanceof DOMException && e.name === 'QuotaExceededError') {
      console.warn('[session-registry] localStorage quota exceeded, skipping registry write on rename');
    } else {
      throw e;
    }
  }
}
