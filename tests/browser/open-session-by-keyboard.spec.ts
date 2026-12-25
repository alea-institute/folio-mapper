import { test, expect } from './fixtures/browser';

test('the keyboard reaches "Resume Session"', async ({ session }) => {
  const { page } = session;
  await session.visit();
  const input = page.getByLabel('Resume Session');
  await page.getByLabel('Paste your items (one per line)').focus();
  for (let i = 0; i < 40; i++) {
    if (await input.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(input).toBeFocused();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
  expect(chooser.isMultiple()).toBe(false);
});
