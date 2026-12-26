import { test, expect } from './fixtures/browser';

test('a required branch gets its answer after the same list is searched again', async ({ session }) => {
  const { page } = session;
  const items = [{ text: 'Filing', index: 0, ancestry: [] }];
  await page.context().route('**/api/parse/text', (route) =>
    route.fulfill({ json: { format: 'flat', items, hierarchy: null, total_items: 1, headers: null } }),
  );
  await page.context().route('**/api/mapping/candidates', (route) =>
    route.fulfill({
      json: {
        items: [{ item_index: 0, item_text: 'Filing', branch_groups: [], total_candidates: 0 }],
        total_items: 1, branches_available: [{ name: 'Service', color: '#138d75', concept_count: 1 }],
      },
    }),
  );
  let answer!: () => void;
  const waited = new Promise<void>((resolve) => { answer = resolve; });
  await page.context().route('**/api/mapping/mandatory-fallback', async (route) => {
    await waited;
    const candidate = {
      label: 'Litigation Service', iri: 'https://folio.openlegalstandard.org/Rlit', iri_hash: 'Rlit',
      definition: null, synonyms: [], branch: 'Service', branch_color: '#138d75', score: 60,
      hierarchy_path: [{ label: 'Service', iri_hash: 'Rservice' }, { label: 'Litigation Service', iri_hash: 'Rlit' }],
    };
    await route.fulfill({
      json: { item_index: 0, fallback_results: [{ branch: 'Service', branch_color: '#138d75', candidates: [candidate] }] },
    });
  });
  await session.visit();
  await page.getByRole('textbox').first().fill('Filing');
  await page.getByRole('button', { name: 'Parse Text' }).click();
  const search = page.waitForRequest('**/api/mapping/mandatory-fallback');
  await page.getByRole('button', { name: /^Continue/ }).first().click();
  await page.getByRole('button', { name: 'Continue Anyway' }).click();
  await search;

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: /Search again|Start a new review|^Continue/ }).last().click();
  await expect(page.getByPlaceholder('Search and filter candidates...')).toBeVisible();
  answer();
  await expect(page.getByRole('checkbox', { name: 'Litigation Service' })).toBeVisible();
});
