import { registry } from '@tooly/tools';
import { expect, test } from '../fixtures.ts';
import { message, modeTitleKey, toolNameKey } from '../support/messages.ts';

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

const de = (key: string): string => message('de', key);

/** German alias URLs: the locale prefix must survive the redirect, and the mode and parameters must be applied. */
const GERMAN_ALIASES = [
  {
    alias: 'json-prettify',
    tool: 'format',
    mode: 'convert',
    controls: [
      { label: 'format_from', value: 'json' },
      { label: 'format_to', value: 'json' },
    ],
  },
  { alias: 'text-diff', tool: 'diff', mode: 'text', controls: [] },
  { alias: 'bcrypt', tool: 'password-hash', mode: 'hash', controls: [] },
  { alias: 'encryption', tool: 'encrypt', mode: 'encrypt', controls: [] },
];

// Every old slug of Milestone 2C: none has a parameter, so the redirect, the locale and the mode are all there is to check.
const TOOLS_2C = ['ip', 'random-port', 'mac', 'text-transform', 'lines', 'text-stats', 'lorem', 'ascii-art', 'regex'];
const GERMAN_ALIASES_2C = TOOLS_2C.flatMap((slug) =>
  (registry.getTool(slug)?.aliases ?? []).map((entry) => ({
    alias: entry.slug,
    tool: slug,
    mode: entry.mode,
    controls: [],
  })),
);

// Every old slug of Milestone 2D (the units tool has two); none has a parameter.
const TOOLS_2D = [
  'date-time',
  'cron',
  'eta',
  'stopwatch',
  'units',
  'base',
  'roman',
  'math',
  'iban',
  'email-normalize',
  'phone',
];
const GERMAN_ALIASES_2D = TOOLS_2D.flatMap((slug) =>
  (registry.getTool(slug)?.aliases ?? []).map((entry) => ({
    alias: entry.slug,
    tool: slug,
    mode: entry.mode,
    controls: [],
  })),
);

// Every old slug of Milestone 2E (the QR tool has two); none has a parameter. The German pages are the point of the
// list: the locale prefix has to survive the redirect on the browser-only tools as well.
const TOOLS_2E = [
  'url',
  'user-agent',
  'meta-tags',
  'http-status',
  'mime',
  'keycode',
  'device-info',
  'safelink',
  'basic-auth',
  'markdown',
  'rich-text',
  'qr',
  'color',
  'svg-placeholder',
  'emoji',
  'camera',
  'containers',
  'chmod',
  'git-cheat-sheet',
  'benchmark',
];
const GERMAN_ALIASES_2E = TOOLS_2E.flatMap((slug) =>
  (registry.getTool(slug)?.aliases ?? []).map((entry) => ({
    alias: entry.slug,
    tool: slug,
    mode: entry.mode,
    controls: [],
  })),
);

// The last old slug, taken over by Milestone 2F.
const GERMAN_ALIASES_2F = [{ alias: 'pdf-signature-checker', tool: 'pdf-signature', mode: 'check', controls: [] }];

test.describe('German legacy alias URLs', () => {
  test('the Milestone 2C tools bring seventeen old slugs', () => {
    expect(GERMAN_ALIASES_2C).toHaveLength(17);
  });

  test('the Milestone 2D tools bring twelve old slugs', () => {
    expect(GERMAN_ALIASES_2D.map((entry) => entry.alias).sort()).toEqual(
      [
        'base-converter',
        'chronometer',
        'crontab-generator',
        'date-converter',
        'email-normalizer',
        'eta-calculator',
        'iban-validator-and-parser',
        'math-evaluator',
        'percentage-calculator',
        'phone-parser-and-formatter',
        'roman-numeral-converter',
        'temperature-converter',
      ].sort(),
    );
  });

  test('the Milestone 2E tools bring twenty-one old slugs', () => {
    expect(GERMAN_ALIASES_2E.map((entry) => entry.alias).sort()).toEqual(
      [
        'basic-auth-generator',
        'benchmark-builder',
        'camera-recorder',
        'chmod-calculator',
        'color-converter',
        'docker-run-to-docker-compose-converter',
        'emoji-picker',
        'git-memo',
        'html-wysiwyg-editor',
        'http-status-codes',
        'keycode-info',
        'markdown-to-html',
        'device-information',
        'mime-types',
        'og-meta-generator',
        'qrcode-generator',
        'safelink-decoder',
        'svg-placeholder-generator',
        'url-parser',
        'user-agent-parser',
        'wifi-qrcode-generator',
      ].sort(),
    );
  });

  test('the Milestone 2F tool brings the last old slug', () => {
    expect(registry.getTool('pdf-signature')?.aliases.map((entry) => entry.slug)).toEqual(
      GERMAN_ALIASES_2F.map((entry) => entry.alias),
    );
  });

  for (const { alias, tool, mode, controls } of [
    ...GERMAN_ALIASES,
    ...GERMAN_ALIASES_2C,
    ...GERMAN_ALIASES_2D,
    ...GERMAN_ALIASES_2E,
    ...GERMAN_ALIASES_2F,
  ]) {
    test(`/de/${alias} lands on the German ${tool} page in ${mode} mode`, async ({ page, site, request }) => {
      // Static hosts have unprefixed alias pages only (legacy URLs never had a locale prefix); the server redirects
      // /de/<alias> itself, so the German alias URLs exist on the server hosts only.
      test.skip(site.kind === 'static', 'no German alias pages on a static host');
      const known = registry.getTool(tool)?.aliases.find((entry) => entry.slug === alias);
      expect(known?.mode, `${alias} is an alias of ${tool}`).toBe(mode);

      const hop = await request.get(site.path(`/de/${alias}`), { maxRedirects: 0 });
      expect(hop.status(), 'the server answers alias URLs with a permanent redirect').toBe(308);
      const location = new URL(hop.headers()['location'] ?? '', 'http://x.invalid');
      expect(location.pathname).toBe(site.path(`/de/${tool}`));
      expect(location.searchParams.get('mode')).toBe(mode);

      await page.goto(site.path(`/de/${alias}`));
      await page.waitForURL((url) => url.pathname === site.path(`/de/${tool}`));
      await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(de(toolNameKey(tool)));
      // A tool with one mode shows no tabs.
      if ((registry.getTool(tool)?.modes.length ?? 0) > 1) {
        await expect(page.getByRole('tab', { selected: true })).toHaveText(de(modeTitleKey(tool, mode)));
      }
      for (const { label, value } of controls) {
        await expect(page.getByLabel(de(label), { exact: true })).toHaveValue(value);
      }
    });
  }
});
