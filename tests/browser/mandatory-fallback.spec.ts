import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures/browser';

const demo = JSON.parse(
  readFileSync('apps/web/src/exemplar/demos/family-law.demo.json', 'utf8'),
);

test('a mandatory branch without a match is searched once per item', async ({ session }) => {
  session.expectedConsoleErrors = [/503/];
  const requested: number[] = [];
  let lastBranches: string[] = [];
  await session.page.context().route('**/api/mapping/mandatory-fallback', async (route) => {
    const { item_index, branches } = route.request().postDataJSON();
    requested.push(item_index);
    lastBranches = branches;
    if (item_index === 2) return route.fulfill({ status: 503, json: { detail: 'busy' } });
    await route.fulfill({
      json: {
        item_index,
        fallback_results: branches.map((branch: string) => ({
          branch,
          branch_color: '#000000',
          candidates: [],
        })),
      },
    });
  });
  await session.visit();
  const file = demo.session ?? demo;
  await session.page.locator('input[type=file][accept*=json]').first().setInputFiles({
    name: 'session.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        ...file,
        screen: 'mapping',
        current_position: 0,
        branch_states: { ...file.branch_states, 'Legal Use Cases': 'mandatory' },
      }),
    ),
  });
  await expect.poll(() => requested.length).toBeGreaterThan(0);
  await session.page.waitForTimeout(1500);
  expect(requested).toEqual([0]);

  const go = async (name: RegExp) => {
    await session.page.getByRole('button', { name }).first().click();
    await session.page.waitForTimeout(500);
  };
  for (let i = 0; i < 2; i++) {
    await go(/Next/);
    await go(/Prev/);
  }
  expect(requested).toEqual([0, 1]);

  // A search that failed gets another try on the next visit.
  for (const name of [/Next/, /Next/, /Prev/, /Next/]) await go(name);
  expect(requested).toEqual([0, 1, 2, 2]);

  // One more mandatory branch does not repeat the search of the first.
  await go(/Prev/);
  await session.page.getByTitle('Branch Options').click();
  await session.page.getByRole('button', { name: /Language/ }).click();
  await expect.poll(() => lastBranches).toEqual(['Language']);
});

test('a match is searched again after a new run has replaced the item', async ({ session }) => {
  const { page } = session;
  const context = page.context();
  const items = [{ text: 'Row 0', index: 0, ancestry: [] }];
  await context.route('**/api/parse/file', (route) =>
    route.fulfill({
      json: {
        format: 'flat', items, hierarchy: null, total_items: 1, headers: null,
        source_filename: 'list.csv', raw_preview: null,
      },
    }),
  );
  let runs = 0;
  await context.route('**/api/mapping/candidates', (route) => {
    runs++;
    return route.fulfill({
      json: {
        items: [{ item_index: 0, item_text: 'Row 0', branch_groups: [], total_candidates: 0 }],
        total_items: 1,
        branches_available: ['Area of Law', 'Service'].map((name) => ({
          name, color: '#000000', concept_count: 1,
        })),
      },
    });
  });
  const requested: string[][] = [];
  const candidate = (demo.session ?? demo).mapping_response.items[0].branch_groups[0].candidates[0];
  const path = [{ label: 'Service', iri_hash: 'root' }, { label: 'Found by fallback', iri_hash: candidate.iri_hash }];
  await context.route('**/api/mapping/mandatory-fallback', (route) => {
    const { branches } = route.request().postDataJSON();
    requested.push(branches);
    return route.fulfill({
      json: {
        item_index: 0,
        fallback_results: branches.map((branch: string) => ({
          branch,
          branch_color: '#000000',
          candidates:
            branch === 'Service'
              ? [{ ...candidate, label: 'Found by fallback', branch, hierarchy_path: path }]
              : [],
        })),
      },
    });
  });

  await session.visit();
  await page.locator('input[type=file][accept*=csv]').setInputFiles({
    name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('Row\n'),
  });
  await page.getByRole('button', { name: /Continue/ }).first().click();
  await page.getByRole('button', { name: /Continue/ }).last().click();
  const found = page.getByText('Found by fallback', { exact: true });
  await expect(found).toBeVisible();

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  // #52 names this button "Search again" when the items are unchanged.
  await page.getByRole('button', { name: /Continue|Search again/ }).first().click();
  await expect.poll(() => runs).toBe(2);
  // The branch without a match keeps its answer. Poll, because the old item stays
  // on screen until the new run answers.
  await expect.poll(() => requested).toEqual([['Area of Law', 'Service'], ['Service']]);
  await expect(found).toBeVisible();
});
