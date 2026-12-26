import { test, expect } from './fixtures/browser';

const candidate = (branch: string, label: string) => ({
  label, iri: `https://folio.openlegalstandard.org/R${label}`, iri_hash: `R${label}`, definition: null,
  synonyms: [], branch, branch_color: '#138d75', score: 90,
  hierarchy_path: [{ label: branch, iri_hash: 'Rroot' }, { label, iri_hash: `R${label}` }],
});
const group = (branch: string, label: string) => ({
  branch, branch_color: '#138d75', candidates: [candidate(branch, label)],
});
const parse_result = {
  format: 'flat', items: [{ text: 'Filing', index: 0, ancestry: [] }], hierarchy: null, total_items: 1, headers: null,
};

test('an excluded branch leaves the selections, the Mappings view, and the export', async ({ session }) => {
  const { page } = session;
  const exported: string[][] = [];
  await page.context().route('**/api/export/**', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.rows) exported.push(body.rows[0].selected_concepts.map((c: { label: string }) => c.label));
    await route.fulfill({ json: { branches: [], total_concepts: 0, mapped_count: 0, ancestor_metadata: {} } });
  });
  await page.context().route('**/api/mapping/concept/**', (route) => route.fulfill({ json: null }));
  await session.visit();
  const file = {
    version: '1.3', created: '2026-12-25T00:00:00Z', updated: '2026-12-25T00:00:00Z',
    total_nodes: 1, current_position: 0, screen: 'mapping', text_input: 'Filing', parse_result,
    mapping_response: {
      items: [{
        item_index: 0, item_text: 'Filing', total_candidates: 2,
        branch_groups: [group('Event', 'Lawsuit'), group('Service', 'Litigation')],
      }],
      total_items: 1,
      branches_available: ['Event', 'Service'].map((name) => ({ name, color: '#138d75', concept_count: 1 })),
    },
    selections: { 0: ['RLawsuit', 'RLitigation'] },
  };
  await page.locator('input[type=file][accept=".json"]').setInputFiles({
    name: 'session.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)),
  });

  const selections = page.getByRole('heading', { name: 'Current Selection(s)' }).locator('..');
  await expect(selections).toHaveText(/2$/);
  await page.getByRole('button', { name: 'Branch options' }).click();
  const branch = page.getByRole('dialog').getByRole('button', { name: /Event/ });
  await branch.click();
  await branch.click();
  await page.keyboard.press('Escape');
  await expect(selections).toHaveText(/1$/);

  await page.getByRole('button', { name: 'Mappings', exact: true }).click();
  const view = page.getByRole('dialog', { name: 'Input-to-Output Mappings' });
  await expect(view.locator('[data-item-index="0"]')).toHaveText('Filing1 concept');
  await expect(view.getByRole('button', { name: 'Litigation', exact: true })).toBeVisible();
  await expect(view.getByRole('button', { name: 'Lawsuit', exact: true })).toBeHidden();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Export', exact: true }).first().click();
  await expect.poll(() => exported.at(-1)).toEqual(['Litigation']);
});
