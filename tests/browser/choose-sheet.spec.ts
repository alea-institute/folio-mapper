import { test, expect } from './fixtures/browser';

const result = (sheet: string, items: string[]) => ({
  format: 'flat',
  items: items.map((text, index) => ({ text, index, ancestry: [] })),
  hierarchy: null,
  total_items: items.length,
  headers: null,
  source_filename: 'practices.xlsx',
  raw_preview: null,
  sheets: ['Read me', 'Practices'],
  sheet,
});

test('a workbook saved on its cover sheet can still give its list', async ({ session }) => {
  const { page } = session;
  await page.context().route('**/api/parse/file', (route) => {
    const chosen = /name="sheet"\r\n\r\nPractices\r\n/.test(route.request().postData() ?? '');
    return route.fulfill({
      json: chosen ? result('Practices', ['Bankruptcy', 'Tax Law']) : result('Read me', ['Please review the second sheet.']),
    });
  });
  await session.visit();
  await page.locator('input[type=file][accept*=csv]').setInputFiles({
    name: 'practices.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('stub'),
  });
  const sheets = page.getByRole('group', { name: 'Sheet' });
  await expect(sheets.getByRole('button', { name: 'Read me' })).toHaveAttribute('aria-pressed', 'true');
  await sheets.getByRole('button', { name: 'Practices' }).click();
  await expect(page.getByText('Bankruptcy')).toBeVisible();
  await expect(page.getByText('2 items detected')).toBeVisible();
  await expect(sheets.getByRole('button', { name: 'Practices' })).toHaveAttribute('aria-pressed', 'true');
});
