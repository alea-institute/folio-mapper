import { test, expect } from './fixtures/browser';

const row = (text: string) => ({ text, index: 0, ancestry: [] });

test('a slow text does not replace the session that the user opened meanwhile', async ({ session }) => {
  const { page } = session;
  await session.visit();

  let answer!: () => void;
  const opened = new Promise<void>((resolve) => { answer = resolve; });
  await page.context().route('**/api/parse/text', async (route) => {
    await opened;
    await route.fulfill({
      json: { format: 'flat', items: [row('Slow Text')], hierarchy: null, total_items: 1, headers: null },
    });
  });
  await page.getByRole('textbox').first().fill('Slow Text');
  await page.getByRole('button', { name: 'Parse Text' }).click();

  const file = {
    version: '1.3', created: '2026-12-25T00:00:00Z', updated: '2026-12-25T00:00:00Z',
    total_nodes: 1, current_position: 0, screen: 'mapping', text_input: 'Contract Law',
    parse_result: { format: 'flat', items: [row('Contract Law')], hierarchy: null, total_items: 1, headers: null },
    mapping_response: {
      items: [{ item_index: 0, item_text: 'Contract Law', branch_groups: [], total_candidates: 0 }],
      total_items: 1, branches_available: [],
    },
  };
  await page.locator('input[type=file][accept=".json"]').setInputFiles({
    name: 'session.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)),
  });
  const search = page.getByPlaceholder('Search and filter candidates...');
  await expect(search).toBeVisible();

  const answered = page.waitForResponse('**/api/parse/text');
  answer();
  await (await answered).finished();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  await expect(search).toBeVisible();
  await expect(page.getByText('Slow Text')).toBeHidden();
});
