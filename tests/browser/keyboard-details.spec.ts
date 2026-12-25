import { test, expect } from './fixtures/browser';

const PARENT = 'R07tQM5sYugYGBPQS571s5';
const concept = {
  label: 'Fraud', iri_hash: 'Rfraud', iri: 'https://folio.openlegalstandard.org/Rfraud',
  branch: 'Area of Law', branch_color: '#1A5276', score: 90, is_mapped: true,
  definition: 'A false statement made to gain something.',
  synonyms: [], alternative_labels: [], examples: [], translations: {}, see_also: [],
  hierarchy_path: ['Area of Law', 'Fraud'],
  hierarchy_path_entries: [{ label: 'Area of Law', iri_hash: 'Rroot' }, { label: 'Fraud', iri_hash: 'Rfraud' }],
};

test('the keyboard opens the same details as the mouse', async ({ session }) => {
  const { page } = session;
  await page.context().route('**/api/mapping/concept/**', (route) => route.fulfill({
    json: route.request().url().includes(PARENT)
      ? { ...concept, label: 'Parent', iri_hash: PARENT, definition: 'Rights of persons.', hierarchy_path: [], children: [], siblings: [], related: [] }
      : null,
  }));
  await page.context().route('**/api/export/tree-data', (route) => route.fulfill({
    json: {
      branches: [{ branch: 'Area of Law', branch_color: '#1A5276', concepts: [concept] }],
      total_concepts: 1, mapped_count: 1, ancestor_metadata: {},
    },
  }));
  await session.visit();
  const demo = page.getByRole('button', { name: 'Demo', exact: true });
  if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
  await page.getByRole('button', { name: /Personal Injury/ }).click();

  // Review: Space on a checkbox selects the row and shows its details, as a click on the row does.
  const label = page.getByText('Constitutional and Civil Rights Law', { exact: true });
  await label.locator('xpath=..').getByRole('checkbox').focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Rights of persons.')).toBeVisible();

  // Current selections: Enter on a concept shows its details, and does not go to the next item.
  const count = page.getByText(/^1 of \d+$/).first();
  const selected = page.getByRole('button', { name: /^Personal Injury Ruleset/ }).first();
  await selected.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Rights of persons.')).toBeHidden();
  await expect(count).toBeVisible();

  // Mappings view: another item, then one of its concepts.
  await page.getByRole('button', { name: 'Mappings', exact: true }).click();
  const mappings = page.getByRole('dialog', { name: 'Input-to-Output Mappings' });
  const second = mappings.locator('[data-item-index="1"]');
  await second.getByRole('button').last().focus();
  await page.keyboard.press('Enter');
  await expect(second).toHaveClass(/bg-blue-100/);
  await page.keyboard.press('Escape');

  // Export: a concept of the tree.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: /^Fraud/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('A false statement made to gain something.')).toBeVisible();
});
