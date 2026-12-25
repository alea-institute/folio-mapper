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
