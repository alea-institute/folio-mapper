import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/browser';
import { ORIGIN } from './fixtures/offline-api';

const tabId = (page: Page) => page.evaluate(() => sessionStorage.getItem('folio-tab-id'));
const items = (page: Page) => page.getByLabel('Paste your items (one per line)');

test('a duplicated tab keeps its own copy of the session', async ({ session }) => {
  await session.visit();
  const original = session.page;
  await items(original).fill('Contract Law');
  await original.reload(); // Leaving the page saves it.
  await expect(items(original)).toHaveValue('Contract Law');
  const id = await tabId(original);
  expect(id).toBeTruthy();

  // "Duplicate tab" opens the page with a copy of the original's sessionStorage.
  const duplicate = await session.context.newPage();
  await duplicate.addInitScript((id) => {
    if (!sessionStorage.getItem('folio-tab-id')) sessionStorage.setItem('folio-tab-id', id!);
  }, id);
  await duplicate.goto(ORIGIN);
  await expect(items(duplicate)).toHaveValue('Contract Law');
  await expect.poll(() => tabId(duplicate)).not.toBe(id);

  await items(duplicate).fill('Tort Law');
  await items(original).fill('Property Law');
  await duplicate.reload();
  await original.reload();
  await expect(items(duplicate)).toHaveValue('Tort Law');
  await expect(items(original)).toHaveValue('Property Law');
});

test('a reload keeps the tab its own session', async ({ session }) => {
  await session.visit();
  await items(session.page).fill('Contract Law');
  await session.page.reload();
  const id = await tabId(session.page);
  for (let i = 0; i < 3; i++) {
    await session.page.reload();
    await expect(items(session.page)).toHaveValue('Contract Law');
    await session.page.waitForTimeout(700); // Longer than the wait for another tab.
    expect(await tabId(session.page)).toBe(id);
  }
});

test('work typed in a duplicate at once stays out of the original', async ({ session }) => {
  await session.visit();
  const original = session.page;
  await items(original).fill('Contract Law');
  await original.reload();
  const id = await tabId(original);
  // Until the original holds its session again, the duplicate could claim it first.
  // The original would then move to a new id, which also keeps both apart.
  await expect
    .poll(() => original.evaluate(async () => (await navigator.locks.query()).held?.map((l) => l.name)))
    .toContain(`folio-mapper-session-${id}`);

  // window.open copies sessionStorage, as "Duplicate tab" does.
  const [duplicate] = await Promise.all([
    session.context.waitForEvent('page'),
    original.evaluate(() => void window.open('/')),
  ]);
  await items(duplicate).fill('Tort Law'); // Before the tab learns that it is a duplicate.
  await expect.poll(() => tabId(duplicate)).not.toBe(id);

  await original.reload();
  await duplicate.reload();
  await expect(items(original)).toHaveValue('Contract Law');
  await expect(items(duplicate)).toHaveValue('Tort Law');
});
