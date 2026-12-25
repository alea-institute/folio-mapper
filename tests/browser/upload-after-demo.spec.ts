import { test, expect } from './fixtures/browser';
import { save, settings, validate } from './helpers/key-vault';

test('a file uploaded after a demo uses the connected model', async ({ session }) => {
  const { page } = session;
  await session.visit();
  await settings(page);
  await save(session);
  await validate(session, 'first');
  await page.getByRole('button', { name: 'Save & Close', exact: true }).click();

  const demo = page.getByRole('button', { name: 'Demo', exact: true });
  if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
  await page.getByRole('button', { name: /Personal Injury/ }).click();
  await expect(page.getByPlaceholder('Search and filter candidates...')).toBeVisible();

  // Back to the input screen, by way of the confirmation screen.
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();

  const items = [{ text: 'Contract Law', index: 0, ancestry: [] }];
  await page.context().route('**/api/parse/file', (route) =>
    route.fulfill({
      json: {
        format: 'flat', items, hierarchy: null, total_items: 1, headers: null,
        source_filename: 'list.csv', raw_preview: null,
      },
    }),
  );
  const mapping = {
    items: [{ item_index: 0, item_text: 'Contract Law', branch_groups: [], total_candidates: 0 }],
    total_items: 1,
    branches_available: [],
  };
  const used: string[] = [];
  await page.context().route('**/api/mapping/candidates', (route) => {
    used.push('without model');
    return route.fulfill({ json: mapping });
  });
  await page.context().route('**/api/pipeline/map', (route) => {
    used.push('with model');
    return route.fulfill({ json: { mapping, pipeline_metadata: [] } });
  });

  await page.locator('input[type=file][accept*=csv]').setInputFiles({
    name: 'list.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Contract Law\n'),
  });
  await expect(page.getByText('Contract Law', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Continue|Search/ }).first().click();
  await expect.poll(() => used).toContain('with model');
});
