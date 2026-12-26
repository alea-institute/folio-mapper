import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/browser';

const items = (page: Page) => page.getByLabel('Paste your items (one per line)');
const picker = (page: Page) => page.getByRole('dialog', { name: 'Saved sessions' });
const open = (page: Page) => page.getByRole('button', { name: /recent session/i }).click();

test('Delete asks before it deletes a saved session', async ({ session }) => {
  await session.visit();
  await items(session.page).fill('Contract Law');
  await session.page.reload(); // Leaving the page saves it.
  await expect(items(session.page)).toHaveValue('Contract Law');
  const [page] = await Promise.all([
    session.context.waitForEvent('page'),
    session.page.getByRole('button', { name: 'New tab' }).click(),
  ]);

  await open(page);
  const remove = picker(page).getByRole('button', { name: 'Delete session: Pasted text' });
  await remove.click();
  const question = page.getByRole('dialog', { name: 'Delete “Pasted text”?' });
  await expect(question).toBeVisible();
  // Enter confirms nothing, and Escape closes only the question.
  await page.keyboard.press('Enter');
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(remove).toBeFocused();

  await remove.click();
  await question.getByRole('button', { name: 'Delete session' }).click();
  await expect(remove).toBeHidden();
  await expect(picker(page)).toBeVisible();
});

test('deleting the open session also clears it from the screen', async ({ session }) => {
  const { page } = session;
  await session.visit();
  await items(page).fill('Contract Law');
  await page.reload();
  await open(page);
  await picker(page).getByRole('button', { name: 'Delete session: Pasted text' }).click();
  await page.getByRole('dialog', { name: /^Delete/ }).getByRole('button', { name: 'Delete session' }).click();
  await expect(picker(page)).toBeHidden();
  await expect(items(page)).toHaveValue('');
});

test('"Start Over" after a failed search asks first', async ({ session }) => {
  const { page } = session;
  session.expectedConsoleErrors = [/500/];
  await page.context().route('**/api/mapping/candidates', (route) => route.fulfill({ status: 500, json: { detail: 'failed' } }));
  await page.context().route('**/api/parse/text', (route) =>
    route.fulfill({
      json: {
        format: 'text_multi', items: [{ text: 'Tax', index: 0, ancestry: [] }, { text: 'Tort', index: 1, ancestry: [] }],
        hierarchy: null, total_items: 2, headers: null, source_filename: null, raw_preview: null,
      },
    }),
  );
  await session.visit();
  await items(page).fill('Tax\nTort');
  await page.getByRole('button', { name: 'Parse Text' }).click();
  await page.getByRole('button', { name: /Continue/ }).first().click();
  await page.getByRole('button', { name: 'Continue Anyway' }).click();
  const notice = page.getByText('The search did not finish. Your items are still here.');
  await expect(notice).toBeVisible();

  await page.getByRole('button', { name: 'Start Over' }).click();
  const question = page.getByRole('dialog', { name: 'Start over?' });
  await expect(question).toContainText('your list of 2 items');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(notice).toBeVisible();
  await page.getByRole('button', { name: 'Start Over' }).click();
  await question.getByRole('button', { name: 'Start over' }).click();
  await expect(items(page)).toHaveValue('');
});
