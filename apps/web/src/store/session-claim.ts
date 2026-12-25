// Which open tab owns a session. Two tabs share an id when the user duplicates
// one: the browser copies sessionStorage, and with it the tab's identity.

/** A reloading page frees its claim within milliseconds; an open tab never does. */
const WAIT_MS = 500;

let release: (() => void) | null = null;
let latest = 0;

/**
 * Claim a session for this tab until the tab closes or claims another.
 *
 * Returns false if another open tab holds it. Without the Web Locks API (a page
 * served over plain HTTP) no tab can tell, so every claim succeeds.
 */
export async function claimSession(tabId: string): Promise<boolean> {
  const claim = ++latest;
  release?.();
  release = null;
  if (typeof navigator === 'undefined' || !navigator.locks) return true;

  return new Promise((resolve) => {
    const signal = AbortSignal.timeout(WAIT_MS);
    navigator.locks
      .request(`folio-mapper-session-${tabId}`, { signal }, () => {
        resolve(true);
        // A newer claim replaced this one while it waited.
        if (claim !== latest) return;
        return new Promise<void>((done) => {
          release = done;
        });
      })
      .catch(() => resolve(!signal.aborted));
  });
}
