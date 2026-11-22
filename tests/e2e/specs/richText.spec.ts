import { registry } from '@tooly/tools';
import { driverFor } from '../formDriver.ts';
import { expect, test } from '../fixtures.ts';
import { drop, dropFile, editorReady, paste, richText } from '../support/editor.ts';
import { FREEZE_PASTES } from '../support/freezePayloads.ts';
import { HOSTILE_PASTES } from '../support/hostilePastes.ts';
import { RULE_PASTES } from '../support/plainPastes.ts';

test.describe('the rich-text editor', () => {
  test('is a browser-only tool with no API', () => {
    const mode = registry.getTool('rich-text')?.modes[0];
    expect(mode?.runsOn).toBe('browser');
    expect(mode?.api).toBe(false);
    expect(driverFor({ slug: 'rich-text' })).toBeDefined();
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
    // Both polite regions of the page (the tool frame's and the editor's own) stay empty.
    await expect(page.locator('#tool-root [role="status"]')).toHaveText(['', '']);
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
    await expect(status).toHaveText('');
  });

  // Every payload of the two adversarial reviews, as the HTML flavour of a paste and of a drop (with and without a
  // plain-text flavour). The editor never reads it: the page answers at once, nothing runs, nothing leaves the origin,
  // no CSP report, and the editor holds the plain-text flavour only (or nothing). The two reviews' freeze shapes took
  // 4 to 580 seconds in a browser's HTML parser before; each test is held to the normal test timeout.
  const PAYLOADS: Record<string, () => string> = {
    ...Object.fromEntries(Object.entries(HOSTILE_PASTES).map(([name, html]) => [`hostile ${name}`, () => html])),
    ...Object.fromEntries(Object.entries(FREEZE_PASTES).map(([name, make]) => [`freeze ${name}`, make])),
  };
  for (const [name, make] of Object.entries(PAYLOADS)) {
    test(`HTML on the clipboard is never read: ${name}`, async ({ page, site, requests }) => {
      await site.gotoTool('rich-text');
      await editorReady(page);
      const { editor, button } = richText(page);
      await editor.click();
      const html = make();
      await paste(page, { html, text: 'plain' });
      await paste(page, { html });
      await drop(page, { html, text: 'plain' });
      await drop(page, { html });
      // The page answers a click right after, and nothing but the plain text is in the editor.
      await page.keyboard.press('ControlOrMeta+A');
      await button('Bold').click();
      await expect(button('Bold')).toHaveAttribute('aria-pressed', 'true');
      expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
      const found = await editor.evaluate((root) => [...root.querySelectorAll('*')].map((element) => element.tagName));
      expect(found.filter((tag) => tag !== 'P' && tag !== 'BR' && tag !== 'STRONG')).toEqual([]);
      // Each drop lands inside the text before it, so the letters of "plain" are what is checked, not the word.
      expect((await editor.textContent())?.replaceAll(/[plain]/g, '')).toBe('');
      const origin = new URL(page.url()).origin;
      expect(requests().filter((request) => request.origin !== origin)).toEqual([]);
      expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
    });
  }

  for (const [name, text] of Object.entries(RULE_PASTES)) {
    test(`plain text that looks like formatting is inserted as it is, and the page answers: ${name}`, async ({
      page,
      site,
    }) => {
      await site.gotoTool('rich-text');
      await editorReady(page);
      const { editor, button } = richText(page);
      await editor.click();
      expect(text.length).toBeLessThanOrEqual(100_000);
      await paste(page, { text });
      // The click is answered within the normal timeout; before paste rules were switched off the first shapes took
      // 6 to 24 seconds, and the largest crashed the renderer.
      await button('Bold').click();
      await expect(button('Bold')).toHaveAttribute('aria-pressed', 'true');
      const found = await editor.evaluate((root) => {
        const tiptap = (root as HTMLElement & { editor: { getText(options: object): string } }).editor;
        return {
          marks: root.querySelectorAll('strong, em, s, code, h1, ul, ol').length,
          text: tiptap.getText({ blockSeparator: '\n' }).replaceAll(/\s+/g, ' ').trim(),
        };
      });
      expect(found.marks).toBe(0);
      expect(found.text).toBe(text.replaceAll(/\s+/g, ' ').trim());
    });
  }

  for (const [locale, refused, region] of [
    [undefined, 'The limit is 100,000 characters.', 'status'],
    ['de' as const, 'Die Grenze liegt bei 100.000 Zeichen.', 'status'],
  ] as const) {
    test(`a refused paste reaches assistive technology through a polite live region (${locale ?? 'en'})`, async ({
      page,
      site,
    }) => {
      await site.gotoTool('rich-text', {}, locale ? { locale } : {});
      // The labels differ by language; the editor and its buttons are found by what they are, not by name.
      await expect(page.locator('[data-command="bold"]')).toBeEnabled();
      const status = page.getByTestId('rich-text-status');
      // The region is in the page, polite and empty before anything is refused: that is what lets a screen reader
      // announce what appears in it. (The tool frame's own region is out of reach of this tool.)
      await expect(status).toHaveAttribute('role', region);
      await expect(status).toHaveAttribute('aria-live', 'polite');
      await expect(status).toHaveText('');
      await page.evaluate(() => {
        const watched = document.querySelector('[data-testid="rich-text-status"]') as HTMLElement;
        (window as unknown as { __live: string[] }).__live = [];
        new MutationObserver(() => {
          (window as unknown as { __live: string[] }).__live.push(watched.textContent);
        }).observe(watched, { childList: true, subtree: true, characterData: true });
      });
      await page.locator('.ProseMirror').click();
      await page.locator('.ProseMirror').evaluate((element) => {
        const transfer = new DataTransfer();
        transfer.setData('text/plain', 'x'.repeat(100_001));
        element.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
        );
      });
      await expect(status).toContainText(refused);
      const seen = await page.evaluate(() => (window as unknown as { __live: string[] }).__live);
      expect(seen.some((text) => text.includes(refused))).toBe(true);
    });
  }

  test('a paste takes the plain text and drops the formatting, a file or HTML alone does nothing', async ({
    page,
    site,
  }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source } = richText(page);
    await editor.click();
    await paste(page, { html: '<h1 style="color:red">Title</h1><p><b>bold</b></p>', text: 'Title\nbold' });
    await expect(source).toHaveValue('<p>Title</p><p>bold</p>');
    await dropFile(page);
    await paste(page, { html: '<p>only html</p>' });
    await expect(source).toHaveValue('<p>Title</p><p>bold</p>');
  });

  test('a drop of plain text from outside inserts it, and a drag inside the editor still moves text', async ({
    page,
    site,
  }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source } = richText(page);
    await editor.click();
    await page.keyboard.type('start');
    await drop(page, { text: 'dropped ', html: '<b>dropped</b>' });
    await expect(source).toHaveValue(/dropped/);
    expect(await editor.locator('strong, b').count()).toBe(0);
    // A drag that starts in the editor carries a slice: ProseMirror moves the text, and nothing is read as HTML.
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Delete');
    await page.keyboard.type('one two');
    const moved = await editor.evaluate((root) => {
      const tiptap = (root as HTMLElement & { editor: { commands: { setTextSelection(range: object): void } } }).editor;
      tiptap.commands.setTextSelection({ from: 1, to: 4 });
      const transfer = new DataTransfer();
      const box = root.getBoundingClientRect();
      root.dispatchEvent(new DragEvent('dragstart', { dataTransfer: transfer, bubbles: true, cancelable: true }));
      root.dispatchEvent(
        new DragEvent('drop', {
          dataTransfer: transfer,
          bubbles: true,
          cancelable: true,
          clientX: box.x + box.width - 2,
          clientY: box.y + 5,
        }),
      );
      return root.textContent;
    });
    expect(moved).toBe(' twoone');
    await expect(source).toHaveValue('<p> twoone</p>');
  });

  test('refuses plain text above the limit as a drop, says so, and keeps working', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source, status, button } = richText(page);
    await editor.click();
    await page.keyboard.type('keep');
    await drop(page, { text: 'x'.repeat(100_001) });
    await expect(status).toContainText('The limit is 100,000 characters.');
    await expect(source).toHaveValue('<p>keep</p>');
    await page.keyboard.type('!');
    await expect(status).toHaveText('');
    await page.keyboard.press('ControlOrMeta+A');
    await button('Bold').click();
    await expect(button('Bold')).toHaveAttribute('aria-pressed', 'true');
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
    await paste(page, { text: 'a'.repeat(90_000) });
    await paste(page, { text: 'b'.repeat(90_000) });
    await paste(page, { text: 'c'.repeat(90_000) });
    await expect(status).toContainText('200,000 characters');
    expect((await source.inputValue()).length).toBeLessThanOrEqual(200_000);
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Delete');
    await page.keyboard.type('short');
    await expect(source).toHaveValue('<p>short</p>');
    await expect(status).toHaveText('');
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
