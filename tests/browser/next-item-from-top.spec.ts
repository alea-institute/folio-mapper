import { test, expect } from './fixtures/browser';

for (const [screen, width, height] of [['phone', 390, 844], ['desktop', 1280, 500]] as const) {
  test(`the next item opens at its top on a ${screen} screen`, async ({ session }) => {
    const { page } = session;
    await page.setViewportSize({ width, height });
    await session.visit();
    const demo = page.getByRole('button', { name: 'Demo', exact: true });
    if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
    await page.getByRole('button', { name: /Personal Injury/ }).click();

    const first = page.getByRole('checkbox').first();
    await expect(first).toBeInViewport();
    // Late results can replace the rows while the page scrolls.
    await expect(async () => {
      await page.getByRole('checkbox').last().scrollIntoViewIfNeeded({ timeout: 1000 });
      await expect(first).not.toBeInViewport({ timeout: 500 });
    }).toPass();

    await page.getByRole('button', { name: /Next/ }).click();
    await expect(page.getByText(/^2 of \d+$/)).toBeVisible();
    await expect(page.getByText('Your Input')).toBeInViewport();
    await expect(first).toBeInViewport();
  });
}
