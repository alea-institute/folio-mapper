import type { Page } from '@playwright/test';
import type { BrowserSession } from './fixtures/browser';
import { test, expect } from './fixtures/browser';
import { ORIGIN } from './fixtures/offline-api';

const items = (page: Page) => page.getByLabel('Paste your items (one per line)');
const snapshot = (page: Page) => page.evaluate(() => ({ ...localStorage }));

/**
 * Do what a browser does that stops without a warning: localStorage falls back to
 * what it last wrote to disk, and the tab forgets who it is.
 */
async function crash(session: BrowserSession, onDisk: Record<string, string>) {
  await session.page.goto('about:blank');
  const page = await session.context.newPage();
  // Runs before the app, and only for its first page.
  await page.addInitScript((onDisk) => {
    if (sessionStorage.getItem('crashed')) return;
    sessionStorage.setItem('crashed', 'yes');
    localStorage.clear();
    Object.entries(onDisk).forEach(([key, value]) => localStorage.setItem(key, value));
  }, onDisk);
  await page.goto(ORIGIN);
  return page;
}

test('work saved shortly before a crash comes back', async ({ session }) => {
  await session.visit();
  const onDisk = await snapshot(session.page);
  await items(session.page).fill('Contract Law');
  await session.page.waitForTimeout(2500);

  const page = await crash(session, onDisk);
  await expect(items(page)).toHaveValue('Contract Law');
});

test('an older state on disk does not replace newer work', async ({ session }) => {
  await session.visit();
  await items(session.page).fill('Contract Law');
  await session.page.waitForTimeout(2500);
  const onDisk = await snapshot(session.page);
  await items(session.page).fill('Tort Law');
  await session.page.waitForTimeout(2500);

  const page = await crash(session, onDisk);
  await expect(items(page)).toHaveValue('Tort Law');
});

test('a session deleted before a crash stays deleted', async ({ session }) => {
  const { page } = session;
  await session.visit();
  await items(page).fill('Contract Law');
  await page.waitForTimeout(2500);
  const onDisk = await snapshot(page);
  await items(page).fill('');
  await page.waitForTimeout(2500);

  const next = await crash(session, onDisk);
  await expect(items(next)).toHaveValue('');
  expect(JSON.stringify(await snapshot(next))).not.toContain('Contract Law');
});

test('a slow restore keeps the work done meanwhile, and brings the lost session back', async ({ session }) => {
  await session.visit();
  const onDisk = await snapshot(session.page);
  await items(session.page).fill('Contract Law');
  await session.page.waitForTimeout(2500);

  // The app stops waiting after three seconds. The backup opens after six.
  await session.context.addInitScript(() => {
    if (location.protocol === 'about:' || sessionStorage.getItem('fast')) return;
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      if (args[0] !== 'folio-mapper-backup') return open.apply(this, args);
      const request = {} as IDBOpenDBRequest;
      setTimeout(() => {
        const real = open.apply(this, args);
        real.onsuccess = (event) => {
          Object.assign(request, { result: real.result });
          request.onsuccess?.(event);
        };
      }, 6000);
      return request;
    };
  });
  const page = await crash(session, onDisk);
  await expect(items(page)).toHaveValue('');
  await items(page).fill('Tort Law');
  await expect.poll(async () => JSON.stringify(await snapshot(page)), { timeout: 10_000 }).toContain('Contract Law');

  await page.evaluate(() => sessionStorage.setItem('fast', 'yes'));
  await page.reload();
  await expect(items(page)).toHaveValue('Tort Law');
  await page.getByRole('button', { name: /recent session/i }).click();
  await expect(page.getByRole('dialog', { name: 'Saved sessions' }).getByRole('button', { name: /^Resume/ })).toHaveCount(2);
});

test('a session comes back although it fits only after another one has shrunk', async ({ session }) => {
  const { page } = session;
  await session.visit();
  await page.waitForTimeout(1500);
  await page.goto('about:blank');
  const next = await session.context.newPage();
  await next.route(ORIGIN + '/seed', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await next.goto(ORIGIN + '/seed');
  await next.evaluate(async () => {
    const key = (id: string) => `folio-mapper-session-${id}`;
    const input = (text: string) => JSON.stringify({ state: { textInput: text }, version: 0 });
    const list = (...ids: string[]) =>
      JSON.stringify(ids.map((tabId) => ({ tabId, updatedAt: '2026-01-01T00:00:00Z', totalNodes: 1 })));
    localStorage.clear();
    localStorage.setItem(key('b-input'), input('b'.repeat(4_000_000)));
    localStorage.setItem(key('registry'), list('b'));

    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio-mapper-backup', 1);
      request.onsuccess = () => resolve(request.result);
    });
    const transaction = db.transaction('sessions', 'readwrite');
    const store = transaction.objectStore('sessions');
    store.clear();
    store.put(input('a'.repeat(3_000_000)), key('a-input'));
    store.put(input('short'), key('b-input'));
    store.put(list('a', 'b'), key('registry'));
    store.put(99, 'folio-mapper-backup-count');
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    db.close();
  });
  await next.goto(ORIGIN);
  await expect(items(next)).toBeVisible();
  // The app may already have resumed it, which moves it to another key.
  await expect.poll(() => next.evaluate(() => Object.values(localStorage).some((value) => value.includes('aaaa')))).toBe(true);
});

test('a backup that does not fit leaves the saved sessions alone', async ({ session }) => {
  const { page } = session;
  await session.visit();
  await page.waitForTimeout(1500);
  await page.goto('about:blank');
  const next = await session.context.newPage();
  await next.route(ORIGIN + '/seed', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await next.goto(ORIGIN + '/seed');
  await next.evaluate(async () => {
    const key = (id: string) => `folio-mapper-session-${id}`;
    const input = (text: string) => JSON.stringify({ state: { textInput: text }, version: 0 });
    const list = (...ids: string[]) =>
      JSON.stringify(ids.map((tabId) => ({ tabId, updatedAt: '2026-01-01T00:00:00Z', totalNodes: 1 })));
    localStorage.clear();
    localStorage.setItem(key('b-input'), input('b'.repeat(2_400_000)));
    localStorage.setItem(key('registry'), list('b'));

    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio-mapper-backup', 1);
      request.onsuccess = () => resolve(request.result);
    });
    const transaction = db.transaction('sessions', 'readwrite');
    const store = transaction.objectStore('sessions');
    store.clear();
    store.put(input('a'.repeat(3_000_000)), key('a-input'));
    store.put(input('b'.repeat(2_600_000)), key('b-input'));
    store.put(list('a', 'b'), key('registry'));
    store.put(99, 'folio-mapper-backup-count');
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    db.close();
  });
  await next.goto(ORIGIN);
  await expect(items(next)).toBeVisible();
  expect(await next.evaluate(() => Object.values(localStorage).some((value) => value.includes('bbbb')))).toBe(true);
});
