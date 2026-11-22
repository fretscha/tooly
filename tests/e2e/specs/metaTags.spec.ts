import { expect, test } from '../fixtures.ts';

test.describe('Meta tags', () => {
  test('writes the tags of the typed fields as text', async ({ page, site }) => {
    await site.gotoTool('meta-tags', { mode: 'generate' });
    await page.getByLabel('Title', { exact: true }).fill('Tom & "Jerry"');
    await expect(page.getByLabel('Meta tags', { exact: true })).toHaveValue(
      [
        '<title>Tom &amp; &quot;Jerry&quot;</title>',
        '<meta property="og:title" content="Tom &amp; &quot;Jerry&quot;">',
        '<meta property="og:type" content="website">',
        '<meta name="twitter:card" content="summary_large_image">',
        '<meta name="twitter:title" content="Tom &amp; &quot;Jerry&quot;">',
      ].join('\n'),
    );
  });

  test('turns markup in a value into text, never into elements', async ({ page, site }) => {
    await site.gotoTool('meta-tags', { mode: 'generate' });
    await page.getByLabel('Site name', { exact: true }).fill('"><script>window.__ran=1</script><i id="smuggled">');
    await expect(page.getByLabel('Meta tags', { exact: true })).toHaveValue(/&quot;&gt;&lt;script&gt;window\.__ran=1/);
    expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
    await expect(page.locator('#smuggled')).toHaveCount(0);
    await expect(page.locator('script', { hasText: '__ran' })).toHaveCount(0);
  });

  test('refuses an address that is not an absolute http or https URL, at its field', async ({ page, site }) => {
    await site.gotoTool('meta-tags', { mode: 'generate' });
    await page.getByLabel('Page address (URL)', { exact: true }).fill('javascript:alert(1)');
    await expect(page.locator('#meta-tags-field-url-error')).toContainText('absolute http or https URL');
  });
});
