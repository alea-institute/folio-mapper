import { test, expect } from './fixtures/browser';

test('Restart asks before it deletes the review', async ({ session }) => {
  const { page } = session;
  await session.visit();
  const demo = page.getByRole('button', { name: 'Demo', exact: true });
  if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
  await page.getByRole('button', { name: /Personal Injury/ }).click();
  const search = page.getByPlaceholder('Search and filter candidates...');
  await expect(search).toBeVisible();

  const restart = page.getByRole('button', { name: 'Restart' });
  await restart.click();
  const question = page.getByRole('dialog', { name: 'Start over?' });
  await expect(question).toBeVisible();
  await expect(search).toBeVisible();

  // Enter right after the click must not confirm by accident.
  await page.keyboard.press('Enter');
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(restart).toBeFocused();
  await expect(search).toBeVisible();

  await restart.click();
  await question.getByRole('button', { name: 'Start over' }).click();
  await expect(search).toBeHidden();
  await expect(page.getByRole('button', { name: 'Parse Text' })).toBeVisible();
});
