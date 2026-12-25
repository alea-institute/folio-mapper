import { test, expect } from './fixtures/browser';

test('a required branch says that its search runs or failed, not that it found nothing', async ({ session }) => {
  session.expectedConsoleErrors = [/503/];
  const { page } = session;
  const answers: (() => void)[] = [];
  await page.context().route('**/api/mapping/mandatory-fallback', async (route) => {
    await new Promise<void>((resolve) => { answers.push(resolve); });
    if (answers.length === 1) return route.fulfill({ status: 503, json: { detail: 'busy' } });
    await route.fulfill({
      json: { item_index: 0, fallback_results: [{ branch: 'Service', branch_color: '#138d75', candidates: [] }] },
    });
  });
  await session.visit();
  const rows = ['Filing', 'Appeal'];
  const file = {
    version: '1.3', created: '2026-12-25T00:00:00Z', updated: '2026-12-25T00:00:00Z',
    total_nodes: 2, current_position: 0, screen: 'mapping', text_input: rows.join('\n'),
    parse_result: {
      format: 'flat', items: rows.map((text, index) => ({ text, index, ancestry: [] })),
      hierarchy: null, total_items: 2, headers: null,
    },
    mapping_response: {
      items: [
        { item_index: 0, item_text: 'Filing', branch_groups: [], total_candidates: 0 }, null,
      ],
      total_items: 2, branches_available: [{ name: 'Service', color: '#138d75', concept_count: 1 }],
    },
    branch_states: { Service: 'mandatory' },
  };
  await page.locator('input[type=file][accept=".json"]').setInputFiles({
    name: 'session.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)),
  });

  const searching = page.getByText('Searching this branch…');
  const failed = page.getByText('The search of this branch failed.');
  const none = page.getByText(/^No candidates found/);
  await expect(searching).toBeVisible();
  answers[0]();
  await expect(failed).toBeVisible();
  await expect(none).toBeHidden();

  // The next visit to the item searches again.
  await page.getByRole('button', { name: /Next/ }).first().click();
  await page.getByRole('button', { name: /Prev/ }).first().click();
  await expect(searching).toBeVisible();
  answers[1]();
  await expect(none).toBeVisible();
});
