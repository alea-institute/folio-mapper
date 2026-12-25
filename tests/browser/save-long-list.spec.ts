import { readFileSync, statSync } from 'node:fs';
import { test, expect } from './fixtures/browser';

const demo = JSON.parse(readFileSync('apps/web/src/exemplar/demos/personal-injury.demo.json', 'utf8'));
const session300 = {
  ...demo,
  screen: 'mapping',
  current_position: 299,
  selections: {},
  node_statuses: {},
  notes: {},
  mapping_response: {
    ...demo.mapping_response,
    total_items: 300,
    items: Array.from({ length: 300 }, (_, i) => ({
      ...demo.mapping_response.items[0],
      item_index: i,
      item_text: `Row ${i}`,
    })),
  },
};

// At 2,100 items, the full text passes the longest string that JavaScript can build.
test('Save writes a small file for a long list, and the file loads again', async ({ session }, info) => {
  const { page } = session;
  await session.visit();
  const upload = (file: string | { name: string; mimeType: string; buffer: Buffer }) =>
    page.locator('input[type=file][accept*=json]').first().setInputFiles(file);
  await upload({
    name: 'session.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(session300)),
  });
  await expect(page.getByText('Row 299', { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder('Add a note for this item...').fill('Last row');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save session' }).click();
  const saved = info.outputPath('saved.json');
  await (await download).saveAs(saved);
  expect(statSync(saved).size).toBeLessThan(3_000_000);

  await page.getByRole('button', { name: 'Restart' }).click();
  await page.getByRole('button', { name: 'Start over' }).click();
  await upload(saved);
  await expect(page.getByText('Row 299', { exact: true }).first()).toBeVisible();
  await expect(page.getByPlaceholder('Add a note for this item...')).toHaveValue('Last row');
});
