import { expect, test as base, type Page } from '@playwright/test';
import { attachMonitor, type Monitor, type RecordedRequest, type Relax } from './support/monitor.ts';

export type { RecordedRequest, Relax };

export type SiteKind = 'root' | 'subpath' | 'static';

/** Per-project settings (see playwright.config.ts). */
export interface SiteOptions {
  /** "" or "/tools". */
  basePath: string;
  siteKind: SiteKind;
}

export interface Site {
  kind: SiteKind;
  basePath: string;
  /** Base-absolute path for an internal path such as "/codec". */
  path(internalPath: string): string;
  /** Opens a tool page and, unless `mounted` is false, waits until the tool UI has mounted. */
  gotoTool(
    slug: string,
    params?: Record<string, string>,
    options?: { mounted?: boolean; locale?: 'de' },
  ): Promise<void>;
  gotoHome(locale?: 'de'): Promise<void>;
}

export const test = base.extend<
  SiteOptions & { monitor: Monitor; requests: () => RecordedRequest[]; relax: Relax; site: Site }
>({
  basePath: ['', { option: true }],
  siteKind: ['root', { option: true }],

  // Runs for every test of every spec (auto): CSP violations, console errors, uncaught page errors and the
  // same-origin / inside-the-base-path / GET-only rule for every request are all failures unless a test relaxed them.
  monitor: [
    async ({ context, baseURL, basePath }, use, testInfo) => {
      const monitor = await attachMonitor(context, {
        baseURL: baseURL ?? 'http://127.0.0.1',
        basePath,
        onRelax: (kind, reason) => testInfo.annotations.push({ type: `relaxed: ${kind}`, description: reason }),
      });
      await use(monitor);
      expect(monitor.problems(), 'the page broke a default rule').toEqual([]);
    },
    { auto: true },
  ],

  requests: async ({ monitor }, use) => {
    await use(() => [...monitor.requests]);
  },
  relax: async ({ monitor }, use) => {
    await use(monitor.relax);
  },

  site: async ({ page, basePath, siteKind: kind }, use) => {
    const path = (internalPath: string): string => `${basePath}${internalPath}`;
    const localePrefix = (locale: 'de' | undefined): string => (locale ? `/${locale}` : '');
    await use({
      kind,
      basePath,
      path,
      async gotoTool(slug, params = {}, options = {}) {
        const query = new URLSearchParams(params).toString();
        await page.goto(path(`${localePrefix(options.locale)}/${slug}${query ? `?${query}` : ''}`));
        if (options.mounted !== false) await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
      },
      async gotoHome(locale) {
        await page.goto(path(`${localePrefix(locale)}/`));
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      },
    });
  },
});

export { expect };
export type { Page };

/**
 * Sets a large value the way a paste does. locator.fill() types the text through the browser's input pipeline and
 * hangs for minutes at ~500 kB; assigning the value and dispatching one input event is what the page sees on paste.
 */
export async function pasteValue(page: Page, selector: string, value: string): Promise<void> {
  await page.locator(selector).evaluate((element, text) => {
    const field = element as HTMLTextAreaElement | HTMLInputElement;
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}
