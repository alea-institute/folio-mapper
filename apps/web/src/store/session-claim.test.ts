import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** The part of the Web Locks API that several tabs of one origin share. */
class FakeLocks {
  private held = new Map<string, Promise<unknown>>();
  async request(name: string, { signal }: { signal: AbortSignal }, run: () => unknown) {
    const aborted = new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    });
    aborted.catch(() => {}); // An abort after the grant changes nothing.
    while (this.held.has(name)) await Promise.race([this.held.get(name), aborted]);
    const held = Promise.resolve(run()).finally(() => this.held.delete(name));
    this.held.set(name, held);
    await held;
  }
}

async function openTab() {
  vi.resetModules();
  return (await import('./session-claim')).claimSession;
}

beforeEach(() => vi.stubGlobal('navigator', { locks: new FakeLocks() }));
afterEach(() => vi.unstubAllGlobals());

it('refuses a session that another tab holds', async () => {
  const first = await openTab();
  const second = await openTab();
  expect(await first('a')).toBe(true);
  expect(await second('a')).toBe(false);
  expect(await second('b')).toBe(true);
});

it('frees a session when its tab moves to another', async () => {
  const first = await openTab();
  const second = await openTab();
  await first('a');
  await first('b');
  expect(await second('a')).toBe(true);
});

it('waits for a page that is closing', async () => {
  const closing = await openTab();
  const reloaded = await openTab();
  await closing('a');
  const claim = reloaded('a');
  setTimeout(() => void closing('other'), 50);
  expect(await claim).toBe(true);
});

it('claims without the Web Locks API', async () => {
  vi.stubGlobal('navigator', {});
  const claim = await openTab();
  expect(await claim('a')).toBe(true);
});
