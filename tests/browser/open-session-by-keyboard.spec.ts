import { test, expect } from './fixtures/browser';

test('the keyboard reaches "Resume Session"', async ({ session }) => {
  const { page } = session;
  // Playwright needs a moment to catch file dialogs, so it listens from the start.
  let dialogs = 0;
  page.on('filechooser', () => { dialogs++; });
  await session.visit();
  const input = page.getByLabel('Resume Session');
  await page.getByLabel('Paste your items (one per line)').focus();
  for (let i = 0; i < 40; i++) {
    if (await input.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(input).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => dialogs).toBe(1);
});
