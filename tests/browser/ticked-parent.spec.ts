import { test, expect } from './fixtures/browser';

test('a selected parent concept reaches the Mappings view and the export', async ({ session }) => {
  const { page } = session;
  await page.context().route('**/api/mapping/concept/**', (route) => route.fulfill({ json: null }));
  let rows: { selected_concepts: { label: string; iri: string; branch: string; score: number | null }[] }[] = [];
  await page.context().route('**/api/export/tree-data', (route) => {
    rows = route.request().postDataJSON().rows;
    return route.fulfill({ json: { branches: [], total_concepts: 0, mapped_count: 0, ancestor_metadata: {} } });
  });
  await session.visit();
  const demo = page.getByRole('button', { name: 'Demo', exact: true });
  if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
  await page.getByRole('button', { name: /Personal Injury/ }).click();

  // The tree shows this concept only as the parent of a candidate.
  const parent = 'Constitutional and Civil Rights Law';
  await page.getByText(parent, { exact: true }).click();

  await page.getByRole('button', { name: 'Mappings', exact: true }).click();
  const mappings = page.getByRole('dialog', { name: 'Input-to-Output Mappings' });
  await expect(mappings.getByText(parent, { exact: true }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect.poll(() => rows.length).toBeGreaterThan(0);
  expect(rows[0].selected_concepts).toContainEqual(expect.objectContaining({
    label: parent,
    iri: 'https://folio.openlegalstandard.org/R07tQM5sYugYGBPQS571s5',
    branch: 'Area of Law',
    score: null,
  }));
});
