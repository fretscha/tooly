import { expect, test } from '../fixtures.ts';

// The fixture already fails any test with a CSP violation, console error or uncaught error. The HTML is shown as
// text, so nothing in it may become an element of the page.
test.describe('Markdown to HTML', () => {
  test('shows the HTML source of the Markdown as text', async ({ page, site }) => {
    await site.gotoTool('markdown', { mode: 'to-html' });
    await page.getByLabel('Markdown', { exact: true }).fill('# Hi\n\nSome *text*.');
    await expect(page.getByLabel('HTML', { exact: true })).toHaveValue(/^<h1>Hi<\/h1>\n<p>Some <em>text<\/em>\.<\/p>$/);
  });

  test('escapes raw HTML and empties an unsafe link, and no element appears on the page', async ({ page, site }) => {
    await site.gotoTool('markdown', { mode: 'to-html' });
    await page
      .getByLabel('Markdown', { exact: true })
      .fill('<script>window.__ran=1</script>\n\n[x](javascript:window.__ran=1)');
    const output = page.getByLabel('HTML', { exact: true });
    await expect(output).toHaveValue(/^&lt;script&gt;window\.__ran=1&lt;\/script&gt;\n<p><a href="">x<\/a><\/p>$/);
    expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
    await expect(page.locator('script', { hasText: '__ran' })).toHaveCount(0);
    await expect(page.locator('#tool-root a[href=""]')).toHaveCount(0);
  });

  test('refuses text that could make a table of too many cells, at the field', async ({ page, site }) => {
    await site.gotoTool('markdown', { mode: 'to-html' });
    const header = `|${'a|'.repeat(2_500)}\n|${'-|'.repeat(2_500)}\n`;
    // 102 lines of 2,501 columns, five times MAX_TABLE_CELLS. Kept short on purpose: typing thousands of lines through
    // the browser's editing path takes tens of seconds (it grows with the square of the lines), while the tool
    // refuses the text in a tenth of a second.
    await page.getByLabel('Markdown', { exact: true }).fill(header + 'a\n'.repeat(100));
    await expect(page.locator('#markdown-field-markdown-error')).toContainText('too many cells');
    // The page still answers: the same field takes ordinary text again.
    await page.getByLabel('Markdown', { exact: true }).fill('*ok*');
    await expect(page.getByLabel('HTML', { exact: true })).toHaveValue('<p><em>ok</em></p>');
  });
});
