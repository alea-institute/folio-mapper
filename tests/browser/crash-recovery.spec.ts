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
