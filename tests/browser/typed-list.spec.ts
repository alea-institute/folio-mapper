import { test, expect } from './fixtures/browser';
import { ORIGIN } from './fixtures/offline-api';

test('a list typed long after the app has opened comes back in a new tab', async ({ session }) => {
  await session.visit();
  const items = session.page.getByLabel('Paste your items (one per line)');
  await session.page.waitForTimeout(6000); // The app has saved its empty state by now.
  await items.fill('Contract Law');
  await session.page.close();

  const page = await session.context.newPage();
  await page.goto(ORIGIN);
  await expect(page.getByLabel('Paste your items (one per line)')).toHaveValue('Contract Law');
});
