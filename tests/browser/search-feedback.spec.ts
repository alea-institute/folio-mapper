import { readFileSync } from 'node:fs';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './fixtures/browser';
import { ORIGIN } from './fixtures/offline-api';

const demo = JSON.parse(readFileSync('apps/web/src/exemplar/demos/family-law.demo.json', 'utf8'));
const file = demo.session ?? demo;
const groups = file.mapping_response.items[0].branch_groups;
type Candidate = { label: string; score: number; branch: string };
const listed: Candidate[] = groups.flatMap((g: { candidates: Candidate[] }) => g.candidates);
listed.sort((a, b) => b.score - a.score);

async function open(page: Page, search: (route: Route) => Promise<void>) {
  await page.context().route('**/api/mapping/candidates', search);
  await page.goto(ORIGIN);
  await page.locator('input[type=file][accept*=json]').first().setInputFiles({
    name: 'session.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...file, screen: 'mapping', current_position: 0, selections: {} })),
  });
  await box(page).fill('custody');
  await box(page).press('Enter');
}

const box = (page: Page) => page.getByPlaceholder('Search and filter candidates...');

const answer = (branch_groups: unknown[]) => (route: Route) =>
  route.fulfill({
    json: {
      items: [{ item_index: 0, item_text: 'custody', branch_groups, total_candidates: 1 }],
      total_items: 1,
      branches_available: [],
    },
  });

test('a failed search says so', async ({ session }) => {
  session.expectedConsoleErrors = [/503/];
  await open(session.page, (route) => route.fulfill({ status: 503, json: { detail: 'busy' } }));
  const message = session.page.getByText('The search failed. Check your connection, then try again.');
  await expect(message).toBeVisible();
  await box(session.page).fill('custody order');
  await expect(message).toBeHidden();
});

test('a search without a match says so', async ({ session }) => {
  await open(session.page, answer([]));
  const message = session.page.getByText('FOLIO has no match for “custody”.');
  await expect(message).toBeVisible();
  await session.page.getByRole('button', { name: /Next/ }).first().click();
  await expect(message).toBeHidden();
});

test('a search filters to matches that were already listed', async ({ session }) => {
  // The match scores last, so the usual "Show 5" cutoff hides it.
  const match = listed[listed.length - 1];
  const other = listed.find((c) => c.branch !== match.branch)!;
  const group = groups.find((g: { candidates: Candidate[] }) => g.candidates.includes(match));
  await open(session.page, answer([{ ...group, candidates: [match] }]));
  await expect(session.page.getByTitle('Clear search filter')).toBeVisible();
  await expect(session.page.getByText(match.label, { exact: true }).first()).toBeVisible();
  await expect(session.page.getByText(other.label, { exact: true })).toHaveCount(0);
});
