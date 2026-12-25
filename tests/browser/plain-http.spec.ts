import { test, expect } from './fixtures/browser';

test('suggesting and flagging an item works on plain HTTP', async ({ session }) => {
  const { page } = session;
  // Browsers offer both only on HTTPS and localhost, where this test runs.
  await page.context().addInitScript(() => {
    Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined });
    Object.defineProperty(Navigator.prototype, 'clipboard', { value: undefined });
  });
  await session.visit();
  const demo = page.getByRole('button', { name: 'Demo', exact: true });
  if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
  await page.getByRole('button', { name: /Personal Injury/ }).click();

  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByText('No items flagged for review.')).toHaveCount(0);

  await page.getByRole('button', { name: 'Suggest', exact: true }).click();
  await expect(page.getByText('No suggestions queued.')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'FOLIO Mapper' }).first()).toBeVisible();
});
