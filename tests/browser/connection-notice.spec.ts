import { test, expect } from './fixtures/browser';
import { save, settings, validate } from './helpers/key-vault';

test('the notice about a lost connection goes once the model answers again', async ({ session }) => {
  const { page } = session;
  session.expectedConsoleErrors = [/500/];
  await session.visit();
  await settings(page);
  await save(session);
  await validate(session, 'first');
  await page.getByRole('button', { name: 'Save & Close', exact: true }).click();

  const items = [{ text: 'Contract Law', index: 0, ancestry: [] }];
  await page.context().route('**/api/parse/file', (route) => route.fulfill({
    json: {
      format: 'flat', items, hierarchy: null, total_items: 1, headers: null,
      source_filename: 'list.csv', raw_preview: null,
    },
  }));
  await page.context().route('**/api/mapping/candidates', (route) => route.fulfill({
    json: {
      items: [{ item_index: 0, item_text: 'Contract Law', branch_groups: [], total_candidates: 0 }],
      total_items: 1,
      branches_available: [],
    },
  }));
  await page.context().route('**/api/pipeline/map', (route) =>
    route.fulfill({ status: 500, json: { detail: 'failed' } }));
  await page.locator('input[type=file][accept*=csv]').setInputFiles({
    name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('Row\n'),
  });
  await page.getByRole('button', { name: /Continue/ }).first().click();
  const lost = page.getByText(/LLM connection lost/);
  await expect(lost).toBeVisible();

  // The notice would also end by itself after six seconds. Reconnecting is faster.
  await page.getByRole('button', { name: 'Connect model' }).click();
  await validate(session, 'first');
  await expect(lost).toBeHidden({ timeout: 8000 });
});
