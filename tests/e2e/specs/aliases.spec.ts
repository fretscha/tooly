import { registry } from '@tooly/tools';
import { expect, test } from '../fixtures.ts';

/** The control that shows each alias parameter. A new parameter name fails the test until it is added here. */
const PARAM_LABELS: Record<string, string> = {
  codec: 'Encoding',
  from: 'From',
  to: 'To',
  indent: 'Indent',
  kind: 'Kind',
  escapeFormulas: 'Neutralise formulas',
};

const cases = registry.tools.flatMap((tool) =>
  tool.aliases.map((alias) => ({
    tool,
    alias,
    mode: tool.modes.find((mode) => mode.id === alias.mode),
  })),
);

test.describe('legacy alias URLs', () => {
  test('the registry has aliases to test', () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  for (const { tool, alias, mode } of cases) {
    test(`/${alias.slug} lands on ${tool.slug} in ${alias.mode} mode`, async ({ page, site, request }) => {
      expect(mode, `mode ${alias.mode} of ${tool.slug}`).toBeDefined();

      if (site.kind !== 'static') {
        const hop = await request.get(site.path(`/${alias.slug}`), { maxRedirects: 0 });
        expect(hop.status(), 'the server answers alias URLs with a permanent redirect').toBe(308);
        const location = new URL(hop.headers()['location'] ?? '', 'http://x.invalid');
        expect(location.pathname).toBe(site.path(`/${tool.slug}`));
        expect(location.searchParams.get('mode')).toBe(alias.mode);
      }

      await page.goto(site.path(`/${alias.slug}`));
      // On a static host the redirect is a meta refresh, which completes after the alias page has loaded.
      await page.waitForURL((url) => url.pathname === site.path(`/${tool.slug}`));
      await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();

      if (tool.modes.length > 1) {
        await expect(page.getByRole('tab', { selected: true })).toHaveText(mode?.title ?? '');
      }
      for (const [name, value] of Object.entries(alias.params ?? {})) {
        const label = PARAM_LABELS[name];
        expect(label, `no control known for alias parameter "${name}" (add it to PARAM_LABELS)`).toBeDefined();
        await expect(page.getByLabel(label ?? '', { exact: true })).toHaveValue(value);
      }
    });
  }
});
