import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/browser';

const CONTROLS = ['button', 'checkbox', 'combobox', 'radio', 'searchbox', 'slider', 'textbox'];

/** Controls whose name, as a screen reader gets it, holds no letter or digit. */
async function unnamed(page: Page): Promise<string[]> {
  const devtools = await page.context().newCDPSession(page);
  const { nodes } = await devtools.send('Accessibility.getFullAXTree');
  await devtools.detach();
  return nodes
    .filter((node) => !node.ignored && CONTROLS.includes(node.role?.value))
    .filter((node) => !/[\p{L}\p{N}]/u.test(node.name?.value ?? ''))
    .map((node) => `${node.role?.value} "${node.name?.value ?? ''}"`);
}

const concept = (label: string, iri_hash: string, path: string[]) => ({
  label, iri_hash, iri: `https://folio.openlegalstandard.org/${iri_hash}`, branch: 'Area of Law', score: 90,
  is_mapped: true, hierarchy_path: path,
  hierarchy_path_entries: path.map((entry) => ({ label: entry, iri_hash: `R${entry}` })),
});

test('every control on every main screen has a name', async ({ session }) => {
  const { page } = session;
  await page.context().route('**/api/mapping/concept/**', (route) => route.fulfill({ json: null }));
  await page.context().route('**/api/export/tree-data', (route) => route.fulfill({
    json: {
      branches: [{
        branch: 'Area of Law',
        branch_color: '#1A5276',
        concepts: [concept('Fraud', 'Rf', ['Area of Law', 'Torts', 'Fraud'])],
      }],
      total_concepts: 1, mapped_count: 1, ancestor_metadata: {},
    },
  }));
  await session.visit();
  expect(await unnamed(page), 'input').toEqual([]);

  await page.getByRole('button', { name: /LLM/ }).first().click();
  await expect(page.getByRole('radio', { name: 'Anthropic' })).toBeVisible();
  expect(await unnamed(page), 'model settings').toEqual([]);
  await page.keyboard.press('Escape');

  const demo = page.getByRole('button', { name: 'Demo', exact: true });
  if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
  await page.getByRole('button', { name: /Personal Injury/ }).click();
  await expect(page.getByPlaceholder('Search and filter candidates...')).toBeVisible();
  expect(await unnamed(page), 'review').toEqual([]);

  // A collapsed row says so, and its button names the row.
  const row = page.getByRole('button', { name: 'Collapse Constitutional and Civil Rights Law' });
  await row.click();
  await expect(page.getByRole('button', { name: 'Expand Constitutional and Civil Rights Law' }))
    .toHaveAttribute('aria-expanded', 'false');

  await page.getByRole('button', { name: 'Mappings', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Input-to-Output Mappings' })).toBeVisible();
  expect(await unnamed(page), 'mappings').toEqual([]);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByText('Fraud', { exact: true })).toBeVisible();
  expect(await unnamed(page), 'export').toEqual([]);
});
