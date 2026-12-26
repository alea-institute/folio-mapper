import { test, expect } from './fixtures/browser';

test('the user can leave the column name out of a one-column list', async ({ session }) => {
  const { page } = session;
  await page.context().route('**/api/parse/file', (route) =>
    route.fulfill({
      json: {
        format: 'flat',
        items: ['Practice', 'Bankruptcy', 'Tax Law'].map((text, index) => ({ text, index, ancestry: [] })),
        hierarchy: null, total_items: 3, headers: null, source_filename: 'practices.csv', raw_preview: null,
      },
    }),
  );
  await session.visit();
  await page.locator('input[type=file][accept*=csv]').setInputFiles({
    name: 'practices.csv', mimeType: 'text/csv', buffer: Buffer.from('stub'),
  });
  // Nothing is left out until the user says so.
  await expect(page.getByText('3 items detected')).toBeVisible();
  await page.getByRole('button', { name: 'Column name? Leave it out' }).click();
  await expect(page.getByText('2 items detected')).toBeVisible();
  await expect(page.getByText('not as an item: Practice')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Column name? Leave it out' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Include it as an item' }).click();
  await expect(page.getByRole('listitem').first()).toContainText('Practice');
  await expect(page.getByText('3 items detected')).toBeVisible();
});
