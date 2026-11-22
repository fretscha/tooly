import { registry } from '@tooly/tools';
import { expect, test } from '../fixtures.ts';
import { editorReady, paste, richText } from '../support/editor.ts';

test.describe('content security policy', () => {
  test('a tool page carries a strict CSP meta first in the head, plus the frame-ancestors header', async ({
    page,
    site,
  }) => {
    const response = await page.goto(site.path('/codec'));
    expect(response?.headers()['content-security-policy']).toBe("frame-ancestors 'none'");

    const policy = await page.evaluate(() => {
      const head = document.head;
      const meta = head.querySelector('meta[http-equiv="Content-Security-Policy" i]');
      return {
        content: meta?.getAttribute('content') ?? '',
        firstIsCharset: head.firstElementChild?.matches('meta[charset]') ?? false,
        secondIsPolicy: head.firstElementChild?.nextElementSibling === meta,
      };
    });
    expect(policy.content).not.toBe('');
    expect(policy.content).not.toContain('unsafe-inline');
    expect(policy.content).not.toContain('unsafe-eval');
    // A remote origin would be a scheme with "//" or a wildcard host; 'self', data: and blob: are local.
    expect(policy.content).not.toMatch(/https?:|wss?:|\/\/|\*/);
    // A meta policy only governs what is parsed after it, so it must precede every script and stylesheet.
    expect(policy.firstIsCharset, 'meta charset is the first element').toBe(true);
    expect(policy.secondIsPolicy, 'the CSP meta follows meta charset directly').toBe(true);
  });

  // Every page, in both locales. Violations raised while islands hydrate arrive after the load event, so each test
  // waits for the tool UI (or the search box) before reading the list; the shared fixture fails the test on any.
  const pages = [
    { name: 'home', slug: undefined, locale: undefined },
    { name: 'German home', slug: undefined, locale: 'de' as const },
    ...registry.tools.flatMap((tool) => [
      { name: tool.slug, slug: tool.slug, locale: undefined },
      { name: `German ${tool.slug}`, slug: tool.slug, locale: 'de' as const },
    ]),
  ];
  for (const { name, slug, locale } of pages) {
    test(`no violation on ${name}`, async ({ page, site }) => {
      if (slug === undefined) {
        await site.gotoHome(locale);
        await expect(page.getByRole('combobox')).toBeVisible();
      } else {
        const serverOnly = registry.getTool(slug)?.modes.every((mode) => mode.runsOn === 'server') ?? false;
        await site.gotoTool(slug, {}, { mounted: !serverOnly || site.kind === 'root', ...(locale ? { locale } : {}) });
      }
      expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
    });
  }

  // Tiptap and ProseMirror run on the main thread. They write styles through the CSSOM (allowed) and parse pasted
  // HTML, and a browser reports a style attribute or element in parsed HTML as a violation even in a detached
  // document, which the editor avoids by stripping them first (pastedHtml.ts). The shared fixture also fails the
  // test on a console error.
  test('the rich-text editor types, formats, undoes and pastes without a violation', async ({ page, site }) => {
    await site.gotoTool('rich-text');
    await editorReady(page);
    const { editor, source, button } = richText(page);
    await editor.click();
    await page.keyboard.type('hello world');
    await page.keyboard.press('ControlOrMeta+A');
    await button('Bold').click();
    await button('Heading 2').click();
    await expect(editor).toBeFocused();
    await expect(source).toHaveValue('<h2><strong>hello world</strong></h2>');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await button('Bulleted list').click();
    await expect(editor).toBeFocused();
    await page.keyboard.type('item');
    await expect(source).toHaveValue('<h2><strong>hello world</strong></h2><ul><li><p>item</p></li></ul>');
    await button('Undo').click();
    await paste(page, {
      html: '<p style="color:red">styled <b style="x">bold</b></p><style>p{color:red}</style><ul><li onclick="x()">item</li></ul>',
    });
    await paste(page, { html: '<p>ok</p><img src=x onerror="window.__ran=1"><p style="position:fixed">y</p>' });
    await expect(source).toHaveValue(/styled/);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
  });
});
