import { registry } from '@tooly/tools';
import { expect, test } from '../fixtures.ts';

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
});
