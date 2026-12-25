import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/browser';

const items = (page: Page) => page.getByLabel('Paste your items (one per line)');

test('a damaged session file leaves the current work alone', async ({ session }) => {
  await session.visit();
  await items(session.page).fill('Contract Law');
  const damaged = {
    version: '1.3',
    created: '2026-12-25T00:00:00Z',
    updated: '2026-12-25T00:00:00Z',
    total_nodes: 1,
    screen: 'mapping',
    text_input: 'Something else',
    mapping_response: {},
  };
  await session.page.locator('input[type=file][accept*=json]').first().setInputFiles({
    name: 'session.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(damaged)),
  });
  await expect(session.page.getByText('Invalid session file format')).toBeVisible();
  await expect(items(session.page)).toHaveValue('Contract Law');
});

test('a session that cannot be shown offers a new one', async ({ session }) => {
  session.expectedConsoleErrors.push(/./); // React logs the crash.
  await session.visit();
  const { page } = session;
  await items(page).fill('Contract Law');
  await expect
    .poll(() => page.evaluate(() => JSON.stringify({ ...localStorage })))
    .toContain('Contract Law');
  // Damage the saved session the way a bug or an older version might.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('damaged')) return;
    sessionStorage.setItem('damaged', 'yes');
    for (const [key, value] of Object.entries(localStorage)) {
      if (!key.endsWith('-input')) continue;
      const saved = JSON.parse(value);
      saved.state.screen = 'confirming';
      saved.state.parseResult = { format: 'flat' };
      localStorage.setItem(key, JSON.stringify(saved));
    }
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'FOLIO Mapper cannot show this session' })).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: 'Open a New Session' }).click();
  await expect(items(page)).toHaveValue('');
});

test('a saved session that cannot be read stays, and the app says so', async ({ session }) => {
  await session.visit();
  const { page } = session;
  await items(page).fill('Contract Law');
  await page.reload(); // Leaving the page saves it.
  await expect(items(page)).toHaveValue('Contract Law');
  await page.addInitScript(() => {
    if (sessionStorage.getItem('damaged')) return;
    sessionStorage.setItem('damaged', 'yes');
    for (const key of Object.keys(localStorage)) {
      if (key.endsWith('-input')) localStorage.setItem(key, 'damaged text');
    }
  });
  await page.reload();
  const notice = page.getByRole('alert').filter({ hasText: 'could not be read in full' });
  await expect(notice).toBeVisible();
  await items(page).fill('Tort Law');
  await page.reload();
  await expect(items(page)).toHaveValue('Tort Law');
  await expect(notice).toBeHidden();
  expect(await page.evaluate(() => Object.values({ ...localStorage }))).toContain('damaged text');
});
