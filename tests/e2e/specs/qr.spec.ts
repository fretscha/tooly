import { expect, test } from '../fixtures.ts';

// The fixture already fails any test with a CSP violation, console error or uncaught error: with the image on screen
// that proves `img-src data:` is enough for the QR code too.
test.describe('QR code generator', () => {
  test('shows the code through an img that renders, next to its source', async ({ page, site }) => {
    await site.gotoTool('qr', { mode: 'text' });
    await page.getByLabel('Text to encode', { exact: true }).fill('hello');
    const image = page.getByRole('img', { name: 'QR code (SVG)', exact: true });
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/);
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
    const source = await image.evaluate((element: HTMLImageElement) => atob(element.src.split(',')[1] ?? ''));
    expect(source.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 290 290">')).toBe(true);
    await expect(page.locator('#tool-root svg, #tool-root object, #tool-root iframe')).toHaveCount(0);
  });

  test('says so when the text does not fit the error correction level', async ({ page, site }) => {
    await site.gotoTool('qr', { mode: 'text' });
    await page.getByLabel('Error correction', { exact: true }).selectOption('H');
    await page.getByLabel('Text to encode', { exact: true }).fill('a'.repeat(2_000));
    // A tool error that names a field is shown at that field.
    await expect(page.locator('#qr-field-text-error')).toContainText('does not fit a QR code');
  });

  test('refuses a colour that carries markup and writes none of it into the code', async ({ page, site }) => {
    await site.gotoTool('qr', { mode: 'text' });
    await page.getByLabel('Text to encode', { exact: true }).fill('hello');
    const image = page.getByRole('img', { name: 'QR code (SVG)', exact: true });
    await expect(image).toBeVisible();
    await page.getByLabel('Foreground colour', { exact: true }).fill('red" onload="window.__ran=1');
    await expect(page.locator('#qr-field-foreground-error')).not.toBeEmpty();
    // The image on screen is the last valid one: the refused colour reached nothing.
    const source = await image.evaluate((element: HTMLImageElement) => atob(element.src.split(',')[1] ?? ''));
    expect(source).not.toContain('onload');
    expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
  });

  test('puts the escaped Wi-Fi string next to the code', async ({ page, site }) => {
    await site.gotoTool('qr', { mode: 'wifi' });
    await page.getByLabel('Network name (SSID)', { exact: true }).fill('My;Net');
    await page.getByLabel('Password', { exact: true }).fill('p:ss1234');
    await page.getByRole('button', { name: /^(Run|Generate|Submit)/ }).click();
    await expect(page.getByRole('img', { name: 'QR code (SVG)', exact: true })).toBeVisible();
    await expect(page.getByText('WIFI:T:WPA;S:My\\;Net;P:p\\:ss1234;;', { exact: false }).first()).toBeVisible();
  });
});
