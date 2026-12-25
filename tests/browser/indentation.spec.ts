import { test, expect } from './fixtures/browser';

test('the user can turn off the levels that come from cell indentation', async ({ session }) => {
  const { page } = session;
  await page.context().route('**/api/parse/file', (route) =>
    route.fulfill({
      json: {
        format: 'hierarchical',
        items: [
          { text: 'Litigation', index: 0, ancestry: [] },
          { text: 'Appeals', index: 1, ancestry: ['Litigation'] },
        ],
        hierarchy: [{ label: 'Litigation', depth: 0, children: [{ label: 'Appeals', depth: 1, children: [] }] }],
        total_items: 2, headers: null, source_filename: 'practices.xlsx', raw_preview: null, indented: true,
      },
    }),
  );
  await session.visit();
  await page.locator('input[type=file][accept*=csv]').setInputFiles({
    name: 'practices.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('stub'),
  });
  const notice = page.getByText('We read the indentation of the cells as levels.');
  await expect(notice).toBeVisible();
  await expect(page.getByRole('button', { name: 'Collapse' })).toBeVisible();
  await page.getByRole('button', { name: 'Ignore indentation' }).click();
  await expect(notice).toBeHidden();
  await expect(page.getByRole('listitem')).toHaveText([/Litigation/, /Appeals/]);
});
