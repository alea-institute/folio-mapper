import { test, expect } from './fixtures/browser';

test('a phone can skip an item and take the skip back', async ({ session }) => {
  const { page } = session;
  await page.setViewportSize({ width: 390, height: 844 });
  await session.visit();
  const demo = page.getByRole('button', { name: 'Demo', exact: true });
  if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
  await page.getByRole('button', { name: /Personal Injury/ }).click();
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible();

  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(page.getByText(/^2 of \d+$/)).toBeVisible();
  await page.getByRole('button', { name: /Prev/ }).click();
  const skipped = page.getByRole('button', { name: 'Skipped', pressed: true });
  await expect(skipped).toBeVisible();
  await skipped.click();
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Skip', exact: true, pressed: false })).toBeVisible();

  const outside = await page.evaluate(() =>
    [...document.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().right > window.innerWidth).length);
  expect(outside).toBe(0);
});
