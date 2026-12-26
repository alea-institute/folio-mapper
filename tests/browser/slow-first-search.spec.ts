import { test, expect } from './fixtures/browser';

test('a slow first search says that it runs, not that it failed', async ({ session }) => {
  const { page } = session;
  const items = [{ text: 'Contract Law', index: 0, ancestry: [] }];
  await page.context().route('**/api/parse/text', (route) =>
    route.fulfill({ json: { format: 'flat', items, hierarchy: null, total_items: 1, headers: null } }),
  );
  let answer!: () => void;
  const waited = new Promise<void>((resolve) => { answer = resolve; });
  await page.context().route('**/api/mapping/candidates', async (route) => {
    await waited;
    await route.fulfill({
      json: {
        items: [{ item_index: 0, item_text: 'Contract Law', branch_groups: [], total_candidates: 0 }],
        total_items: 1, branches_available: [],
      },
    });
  });
  await session.visit();
  await page.getByRole('textbox').first().fill('Contract Law');
  await page.getByRole('button', { name: 'Parse Text' }).click();
  await page.getByRole('button', { name: /^Continue/ }).first().click();
  await page.getByRole('button', { name: 'Continue Anyway' }).click();

  await expect(page.getByText('Loading FOLIO ontology and searching for candidates...')).toBeVisible();
  await expect(page.getByText('The search did not finish.')).toBeHidden();
  answer();
  await expect(page.getByPlaceholder('Search and filter candidates...')).toBeVisible();
});
