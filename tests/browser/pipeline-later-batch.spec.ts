import type { BrowserSession } from './fixtures/browser';
import { test, expect } from './fixtures/browser';
import { save, settings, validate } from './helpers/key-vault';

type Item = { index: number; text: string };

/** Run seven items through the model. The request with items 1 and 2 fails while `failing` is set. */
async function runWithFailure(session: BrowserSession) {
  const { page } = session;
  session.expectedConsoleErrors = [/500/];
  await session.visit();
  await settings(page);
  await save(session);
  await validate(session, 'first');
  await page.getByRole('button', { name: 'Save & Close', exact: true }).click();

  const items = Array.from({ length: 7 }, (_, index) => ({ text: `Row ${index}`, index, ancestry: [] }));
  await page.context().route('**/api/parse/file', (route) =>
    route.fulfill({
      json: {
        format: 'flat', items, hierarchy: null, total_items: 7, headers: null,
        source_filename: 'list.csv', raw_preview: null,
      },
    }),
  );
  const mapping = (batch: Item[]) => ({
    items: batch.map((i) => ({
      item_index: i.index, item_text: i.text, branch_groups: [], total_candidates: 0,
    })),
    total_items: batch.length,
    branches_available: [],
  });
  await page.context().route('**/api/mapping/candidates', (route) =>
    route.fulfill({ json: mapping(route.request().postDataJSON().items) }),
  );
  const model = { failing: true, checked: [] as number[] };
  await page.context().route('**/api/pipeline/map', (route) => {
    const batch: Item[] = route.request().postDataJSON().items;
    if (batch.length === 2 && model.failing) return route.fulfill({ status: 500, json: { detail: 'failed' } });
    model.checked.push(...batch.map((i) => i.index));
    return route.fulfill({ json: { mapping: mapping(batch), pipeline_metadata: [] } });
  });

  await page.locator('input[type=file][accept*=csv]').setInputFiles({
    name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('Row\n'),
  });
  await page.getByRole('button', { name: /Continue/ }).first().click();
  await expect(
    page.getByText('The model did not check 2 of 7 items. Those items show search matches only.'),
  ).toBeVisible();
  expect(model.checked).toEqual([0, 3, 4, 5, 6]);
  return model;
}

test('a failed model request does not stop the later ones, and the app says what it missed', async ({ session }) => {
  const { page } = session;
  await runWithFailure(session);

  // The notice belongs to this run, so another session does not show it.
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const demo = page.getByRole('button', { name: 'Demo', exact: true });
  if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
  await page.getByRole('button', { name: /Personal Injury/ }).click();
  await expect(page.getByPlaceholder('Search and filter candidates...')).toBeVisible();
  await expect(page.getByText(/The model did not check/)).toHaveCount(0);
});

test('the user can have the missed items checked again', async ({ session }) => {
  const { page } = session;
  const model = await runWithFailure(session);
  const notice = page.getByText('The model did not check 2 of 7 items.');

  model.failing = false;
  model.checked = [];
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect.poll(() => model.checked).toEqual([1, 2]);
  await expect(notice).toBeHidden();
});

test('the toolbar counts the items that the model has checked', async ({ session }) => {
  const { page } = session;
  const model = await runWithFailure(session);
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.context().route('**/api/pipeline/map', async (route) => {
    await held;
    await route.fallback();
  });

  model.failing = false;
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByText('LLM enhancing... 5/7')).toBeVisible();
  answer();
  await expect(page.getByText(/LLM enhancing/)).toBeHidden();
});

test('missed items stay known after a reload, which disconnects the model', async ({ session }) => {
  const { page } = session;
  await runWithFailure(session);
  await page.reload();
  await expect(page.getByText('The model did not check 2 of 7 items.')).toBeVisible();
  await page.getByRole('button', { name: 'Connect model' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
