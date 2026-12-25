import { test, expect } from './fixtures/browser';

for (const [device, viewport] of Object.entries({
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
})) {
  test(`a failed upload shows its message on screen (${device})`, async ({ session }) => {
    session.expectedConsoleErrors = [/422/];
    await session.page.setViewportSize(viewport);
    await session.page.context().route('**/api/parse/file', (route) =>
      route.fulfill({ status: 422, json: { detail: 'The file has no items.' } }),
    );
    await session.visit();
    await session.page.locator('input[type=file][accept*=csv]').setInputFiles({
      name: 'empty.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('\n'),
    });
    await expect(session.page.getByText('The file has no items.')).toBeInViewport();
  });
}
