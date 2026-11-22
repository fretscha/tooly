import { registry } from '@tooly/tools';
import { driverFor } from '../formDriver.ts';
import { expect, test } from '../fixtures.ts';
import { editorReady, paste, richText } from '../support/editor.ts';

// A hostile paste: a script, an image with a handler, a javascript: link, a styled element with a handler, and a
// frame. The editor keeps only what its schema knows.
const HOSTILE =
  '<p>ok</p><script>window.__ran=1</script><img src=x onerror="window.__ran=1"><a href="javascript:window.__ran=1">x</a>' +
  '<p style="position:fixed" onclick="window.__ran=1">y</p><iframe src="https://example.org"></iframe>';
const FORBIDDEN_TAGS = /<\/?(script|img|iframe|a|style|link|object|video|svg)[\s>/]/i;
const FORBIDDEN_ATTRIBUTES = /href|\bstyle\s*=|\bon[a-z]+\s*=|src\s*=/i;

const noMarkup = (html: string): void => {
  expect(html).not.toMatch(FORBIDDEN_TAGS);
  expect(html).not.toMatch(FORBIDDEN_ATTRIBUTES);
};

test.describe('the rich-text editor', () => {
  test('is a browser-only tool with no API', () => {
    const mode = registry.getTool('rich-text')?.modes[0];
    expect(mode?.runsOn).toBe('browser');
    expect(mode?.api).toBe(false);
    expect(driverFor({ slug: 'rich-text' })).toBeDefined();
  });

  test('keeps only what its schema knows from a hostile paste, and nothing runs or leaves the page', async ({
    page,
    site,
    requests,
  }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source } = richText(page);
    await editor.click();
    await paste(page, { html: HOSTILE, text: 'ok x y' });

    await expect(source).toHaveValue('<p>ok</p><p>x</p><p>y</p>');
    noMarkup(await editor.innerHTML());
    noMarkup(await source.inputValue());
    expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
    // Giving the page time to start a request that a loaded image or frame would make.
    await page.waitForTimeout(500);
    const origin = new URL(page.url()).origin;
    expect(requests().filter((request) => request.origin !== origin)).toEqual([]);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
  });

  test('drops remote resources, style elements and styled markup from other editors without a violation', async ({
    page,
    site,
    requests,
  }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source } = richText(page);
    await editor.click();
    const cases: string[] = [
      '<p>remote</p><img src="https://example.org/pixel.png"><link rel="stylesheet" href="https://example.org/a.css">' +
        '<video poster="https://example.org/p.png" src="https://example.org/v.mp4"></video>' +
        '<object data="https://example.org/o"></object><svg><image href="https://example.org/s.png"/></svg>',
      '<html><head><style>p.MsoNormal{margin:0}</style></head><body><p class=MsoNormal style="margin:0cm">word</p></body></html>',
      '<meta charset="utf-8"><b style="font-weight:normal"><p style="color:red">docs <i style="x">style</i></p></b>',
      '<STYLE>p{color:red}</STYLE><p STYLE = "color:red" >upper</p>',
    ];
    for (const html of cases) {
      await paste(page, { html });
      noMarkup(await source.inputValue());
    }
    await page.waitForTimeout(500);
    const origin = new URL(page.url()).origin;
    expect(requests().filter((request) => request.origin !== origin)).toEqual([]);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
  });

  test('shows pasted plain text with <b> as text', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source } = richText(page);
    await editor.click();
    await paste(page, { text: 'a <b>bold</b> & <img src=x onerror=alert(1)>' });
    await expect(editor).toContainText('a <b>bold</b> & <img src=x onerror=alert(1)>');
    await expect(editor.locator('b, strong, img')).toHaveCount(0);
    await expect(source).toHaveValue('<p>a &lt;b&gt;bold&lt;/b&gt; &amp; &lt;img src=x onerror=alert(1)&gt;</p>');
  });

  test('writes the HTML of what is formatted, and the toolbar follows the selection', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source, button } = richText(page);
    await editor.click();
    await page.keyboard.type('Title');
    await button('Heading 2').click();
    await expect(editor).toBeFocused();
    await expect(source).toHaveValue('<h2>Title</h2>');
    await expect(button('Heading 2')).toHaveAttribute('aria-pressed', 'true');
    await expect(button('Paragraph')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Enter');
    await page.keyboard.type('item');
    await button('Bulleted list').click();
    await expect(source).toHaveValue('<h2>Title</h2><ul><li><p>item</p></li></ul>');
    await expect(button('Bulleted list')).toHaveAttribute('aria-pressed', 'true');
    await expect(button('Heading 2')).toHaveAttribute('aria-pressed', 'false');
    // The stylesheet of the page (editor.css) styles the content: a heading is larger than the text after it.
    const sizes = await editor.evaluate((element) => [
      parseFloat(getComputedStyle(element.querySelector('h2') as Element).fontSize),
      parseFloat(getComputedStyle(element.querySelector('li p') as Element).fontSize),
    ]);
    expect(sizes[0]).toBeGreaterThan(sizes[1] as number);
  });

  test('undo is unavailable (but focusable) until there is something to undo', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source, button } = richText(page);
    const undo = button('Undo');
    await expect(undo).toHaveAttribute('aria-disabled', 'true');
    // Not `disabled`: a disabled button cannot take focus. (Playwright's toBeEnabled would also read aria-disabled.)
    await expect(undo).not.toHaveAttribute('disabled');
    await undo.focus();
    await expect(undo).toBeFocused();
    await editor.click();
    await page.keyboard.type('one');
    await expect(undo).toHaveAttribute('aria-disabled', 'false');
    await undo.click();
    await expect(source).toHaveValue('<p></p>');
    await expect(button('Redo')).toHaveAttribute('aria-disabled', 'false');
    await button('Redo').click();
    await expect(source).toHaveValue('<p>one</p>');
  });

  test('has no keyboard trap: Tab leaves a paragraph, and Escape leaves a nested list', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source, button } = richText(page);
    const insideEditor = (): Promise<boolean> =>
      page.evaluate(() => document.activeElement?.closest('.ProseMirror') !== null);

    await editor.click();
    await page.keyboard.type('plain');
    expect(await insideEditor()).toBe(true);
    await page.keyboard.press('Tab');
    expect(await insideEditor()).toBe(false);

    // The kit's list item takes Tab to nest an item under the one before it. It lets go as soon as nesting is no
    // longer possible, and Escape always leads out. (focus, not click: a second click at the same place so soon would
    // be a double click and select the word.)
    await editor.focus();
    await button('Bulleted list').click();
    // Tiptap gives the focus back to the text a frame after a command; keys sent sooner would reach the button.
    await expect(editor).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
    await page.keyboard.press('Tab');
    await expect(source).toHaveValue('<ul><li><p>plain</p><ul><li><p>two</p></li></ul></li></ul>');
    expect(await insideEditor()).toBe(true);
    await page.keyboard.press('Escape');
    expect(await insideEditor()).toBe(false);
    await expect(button('Bold')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(button('Italic')).toBeFocused();

    await editor.focus();
    await page.keyboard.press('Tab');
    expect(await insideEditor()).toBe(false);
  });

  test('does not announce toolbar changes, and stores nothing or puts nothing in the URL', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const before = new URL(page.url()).search;
    const { editor, button } = richText(page);
    await editor.click();
    await page.keyboard.type('some words');
    await page.keyboard.press('ControlOrMeta+A');
    await button('Bold').click();
    await button('Italic').click();
    await button('Heading 1').click();
    await expect(page.locator('#tool-root').getByRole('status')).toHaveText('');
    expect(new URL(page.url()).search).toBe(before);
    expect(new URL(page.url()).hash).toBe('');
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  });

  test('refuses a paste above the limit, says so, and keeps working', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source, status } = richText(page);
    await editor.click();
    await page.keyboard.type('keep');
    await paste(page, { text: 'x'.repeat(1_000_000) });
    await expect(status).toContainText('too large');
    await expect(source).toHaveValue('<p>keep</p>');
    await page.keyboard.type('!');
    await expect(source).toHaveValue('<p>keep!</p>');
    await expect(status).toBeHidden();
  });

  test('refuses HTML nested too deeply, which would take seconds to parse, and says so', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source, status } = richText(page);
    await editor.click();
    await page.keyboard.type('keep');
    await paste(page, { html: '<ul><li>'.repeat(20_000) + 'deep' + '</li></ul>'.repeat(20_000), text: 'deep' });
    await expect(status).toHaveText('That paste is nested more than 256 levels deep and was not inserted.');
    await expect(source).toHaveValue('<p>keep</p>');
  });

  test('a click in the empty area below the text puts the caret at its end, where the toolbar can act', async ({
    page,
    site,
  }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source, button } = richText(page);
    await editor.click();
    await page.keyboard.type('text');
    const area = (await page.getByTestId('rich-text-editor').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    await page.mouse.click(area.x + area.width / 2, area.y + area.height - 10);
    await button('Bulleted list').click();
    await expect(source).toHaveValue('<ul><li><p>text</p></li></ul>');
  });

  test('stops updating the source above 200,000 characters, says so, and resumes', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source, status, button } = richText(page);
    await editor.click();
    await page.keyboard.type('start');
    await expect(source).toHaveValue('<p>start</p>');
    // Two pastes under the paste limit that together exceed the source limit.
    await paste(page, { text: 'a'.repeat(150_000) });
    await paste(page, { text: 'b'.repeat(150_000) });
    await expect(status).toContainText('200,000 characters');
    expect((await source.inputValue()).length).toBeLessThanOrEqual(200_000);
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Delete');
    await page.keyboard.type('short');
    await expect(source).toHaveValue('<p>short</p>');
    await expect(status).toBeHidden();
    await expect(button('Bold')).toBeEnabled();
  });

  test('the German page has German labels', async ({ page, site }) => {
    await site.gotoTool('rich-text', {}, { locale: 'de' });
    await expect(page.getByRole('toolbar', { name: 'Formatierung', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Fett', exact: true })).toBeEnabled();
    await expect(page.getByRole('textbox', { name: 'Rich Text', exact: true })).toBeVisible();
    await expect(page.getByLabel('HTML-Quelltext', { exact: true })).toBeVisible();
  });
});
