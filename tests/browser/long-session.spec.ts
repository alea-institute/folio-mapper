import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures/browser';

const demo = JSON.parse(readFileSync('apps/web/src/exemplar/demos/family-law.demo.json', 'utf8'));
const file = demo.session ?? demo;

/** 400 items, each with concepts of its own: about 14 million characters as text. */
function longSession() {
  const source = file.mapping_response.items[0].branch_groups[0];
  const items = Array.from({ length: 400 }, (_, i) => ({
    item_index: i,
    item_text: `Row ${i}`,
    total_candidates: 40,
    branch_groups: [
      {
        ...source,
        candidates: Array.from({ length: 40 }, (_, c) => ({
          ...source.candidates[0],
          iri_hash: `R${i}x${c}`,
          label: `Concept ${i}x${c}`,
          hierarchy_path: [
            { label: source.branch, iri_hash: 'root' },
            { label: `Concept ${i}x${c}`, iri_hash: `R${i}x${c}` },
          ],
          definition: `Definition ${i * 7919 + c * 104729} `.repeat(20),
          score: 90 - c,
        })),
      },
    ],
  }));
  return {
    ...file,
    screen: 'mapping',
    current_position: 399,
    selections: {},
    node_statuses: {},
    mapping_response: { ...file.mapping_response, items, total_items: 400 },
  };
}

test('a list of 400 items survives a reload', async ({ session }) => {
  const { page } = session;
  await session.visit();
  await page.locator('input[type=file][accept*=json]').first().setInputFiles({
    name: 'session.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(longSession())),
  });
  await expect(page.getByText('Row 399', { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder('Add a note for this item...').fill('Written before the reload');

  await page.reload();

  await expect(page.getByText('Row 399', { exact: true }).first()).toBeVisible();
  await expect(page.getByPlaceholder('Add a note for this item...')).toHaveValue('Written before the reload');
  await expect(page.getByText('Concept 399x0', { exact: true }).first()).toBeVisible();
});
