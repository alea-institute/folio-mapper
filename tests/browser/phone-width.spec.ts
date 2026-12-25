import { test, expect } from './fixtures/browser';

test('every review and export control fits a phone screen', async ({ session }) => {
  const { page } = session;
  await page.setViewportSize({ width: 390, height: 844 });
  await session.visit();
  const demo = page.getByRole('button', { name: 'Demo', exact: true });
  if (await demo.getAttribute('aria-pressed') !== 'true') await demo.click();
  await page.getByRole('button', { name: /Personal Injury/ }).click();
  await expect(page.getByPlaceholder('Search and filter candidates...', { exact: true })).toBeVisible();

  const outside = () => page.evaluate(() =>
    [...document.querySelectorAll('button, input, select, textarea')]
      .filter((control) => {
        const { left, right, width } = control.getBoundingClientRect();
        return width > 0 && (left < 0 || right > window.innerWidth);
      })
      .map((control) => control.getAttribute('aria-label') ?? control.textContent));

  expect(await outside(), 'review screen').toEqual([]);
  // The two columns stack, so the notes stay reachable by scrolling.
  const notes = page.getByPlaceholder('Add a note for this item...').first();
  await notes.scrollIntoViewIfNeeded();
  expect((await notes.boundingBox())!.width).toBeGreaterThan(300);
});
