import { expect, test } from '../fixtures.ts';

// The fixture already fails any test with a CSP violation, console error or uncaught error: with the image on screen
// that proves `img-src data:` is enough and that nothing else was needed.
test.describe('SVG placeholder', () => {
  test('shows the SVG through an img that renders, next to its source', async ({ page, site }) => {
    await site.gotoTool('svg-placeholder', { mode: 'generate', text: 'Hello', width: '300', height: '200' });
    const image = page.getByRole('img', { name: 'SVG', exact: true });
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/);
    // Loaded and decoded, not a broken image.
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(300);
    await expect(page.getByText('>Hello</text>', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeVisible();
    await expect(page.locator('#tool-root svg, #tool-root object, #tool-root iframe')).toHaveCount(0);
  });

  test('turns markup in the text into text, never into elements', async ({ page, site }) => {
    const hostile = '</text><script>window.__ran=1</script><rect id="smuggled"/>';
    await site.gotoTool('svg-placeholder', { mode: 'generate', text: hostile });
    const image = page.getByRole('img', { name: 'SVG', exact: true });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(600);
    const source = await image.evaluate((element: HTMLImageElement) => atob(element.src.split(',')[1] ?? ''));
    expect(source).toContain('&lt;/text&gt;&lt;script&gt;');
    expect(source).not.toContain('<script');
    expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
    // The page has scripts of its own; none may be the smuggled one, and no element may carry the smuggled id.
    await expect(page.locator('#smuggled')).toHaveCount(0);
    await expect(page.locator('script', { hasText: '__ran' })).toHaveCount(0);
  });

  test('shows umlauts and emoji', async ({ page, site }) => {
    await site.gotoTool('svg-placeholder', { mode: 'generate', text: 'Grüße 😀' });
    const image = page.getByRole('img', { name: 'SVG', exact: true });
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(600);
  });
});
