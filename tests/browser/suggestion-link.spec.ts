import { test, expect } from './fixtures/browser';

for (const clipboard of ['works', 'is blocked'] as const) {
  test(`a long batch of suggestions opens a link that GitHub accepts (clipboard ${clipboard})`, async ({ session }) => {
    const { page } = session;
    await page.context().addInitScript((blocked) => {
      const seen = { opened: [] as string[], copied: [] as string[] };
      Object.assign(window, { seen });
      window.open = (url) => {
        seen.opened.push(String(url));
        return null;
      };
      const writeText = async (text: string) => {
        if (blocked) throw new DOMException('blocked', 'NotAllowedError');
        seen.copied.push(text);
      };
      Object.defineProperty(Navigator.prototype, 'clipboard', { value: { writeText } });
    }, clipboard === 'is blocked');
    await session.visit();
    const demo = page.getByRole('button', { name: 'Demo', exact: true });
    if ((await demo.getAttribute('aria-pressed')) !== 'true') await demo.click();
    await page.getByRole('button', { name: /Personal Injury/ }).click();

    const seen = () =>
      page.evaluate(() => (window as unknown as { seen: { opened: string[]; copied: string[] } }).seen);
    const submit = async (count: number) => {
      await page.getByRole('button', { name: new RegExp(`Submit to ALEA \\(${count} item`) }).click();
      const dialog = page.getByRole('dialog', { name: 'Submit suggestions to ALEA' });
      await dialog.getByRole('button', { name: 'Submit', exact: true }).click();
      await dialog.getByRole('button', { name: 'Copy & Open GitHub' }).click();
      return dialog;
    };

    await page.getByRole('button', { name: 'Suggest', exact: true }).click();
    const short = await submit(1);
    await expect.poll(async () => (await seen()).opened.length).toBe(1);
    expect(new URL((await seen()).opened[0]).searchParams.get('body')).toContain('Requested Concepts');
    await expect(short.getByRole('status')).toBeEmpty();
    await short.getByRole('button', { name: 'Close' }).last().click();

    for (let i = 2; i <= 12; i++) {
      await page.keyboard.press('ArrowRight');
      await page.getByRole('button', { name: 'Suggest', exact: true }).click();
    }
    const long = await submit(12);
    await expect.poll(async () => (await seen()).opened.length).toBe(2);
    const { opened, copied } = await seen();
    expect(opened[1].length).toBeLessThan(8000);
    if (clipboard === 'works') {
      expect(copied[1]).toContain('### 12.');
      await expect(long.getByRole('status')).toHaveText(
        'This text is too long for a link. Paste it into the GitHub page.',
      );
    } else {
      await expect(long.getByRole('status')).toContainText('the browser blocked the copy');
    }
  });
}
