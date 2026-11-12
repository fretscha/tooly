import { expect, test as base, type Page } from '@playwright/test';

export type SiteKind = 'root' | 'subpath' | 'static';

/** Per-project settings (see playwright.config.ts). */
export interface SiteOptions {
  /** "" or "/tools". */
  basePath: string;
  siteKind: SiteKind;
}

export interface RecordedRequest {
  method: string;
  url: string;
  origin: string;
  pathname: string;
  resourceType: string;
}

interface CspViolation {
  documentURI: string;
  blockedURI: string;
  violatedDirective: string;
  effectiveDirective: string;
  sourceFile: string;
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

/**
 * Every default check can be relaxed for one test, but only by calling one of these with a reason that says why the
 * product is expected to behave differently there. The reason is kept in the test annotations.
 */
export interface Relax {
  crossOriginRequests(reason: string): void;
  requestsOutsideBase(reason: string): void;
  consoleError(pattern: RegExp, reason: string): void;
  /** Tolerates violations of one blocked resource (for example "eval"); any other violation still fails the test. */
  cspViolation(blockedURI: string, reason: string): void;
}

interface Monitor {
  requests: RecordedRequest[];
  relax: Relax;
}

declare global {
  interface Window {
    __cspViolations?: CspViolation[];
    __toolyReportCsp?: (violation: CspViolation) => void;
  }
}

export const test = base.extend<
  SiteOptions & { monitor: Monitor; requests: () => RecordedRequest[]; relax: Relax; site: Site }
>({
  basePath: ['', { option: true }],
  siteKind: ['root', { option: true }],

  // Runs for every test of every spec (auto): CSP violations, console errors, uncaught page errors and the
  // same-origin / inside-the-base-path rule for every request are all failures unless a test relaxed them.
  monitor: [
    async ({ context, baseURL, basePath }, use, testInfo) => {
      const origin = new URL(baseURL ?? 'http://127.0.0.1').origin;
      const violations: CspViolation[] = [];
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const requests: RecordedRequest[] = [];
      const allowedConsole: RegExp[] = [];
      const allowedViolations: string[] = [];
      // An object, not two lets: TypeScript cannot see assignments made inside the relax callbacks.
      const allowed = { crossOrigin: false, outsideBase: false };

      const relax: Relax = {
        crossOriginRequests(reason) {
          allowed.crossOrigin = true;
          testInfo.annotations.push({ type: 'relaxed: cross-origin requests', description: reason });
        },
        requestsOutsideBase(reason) {
          allowed.outsideBase = true;
          testInfo.annotations.push({ type: 'relaxed: requests outside the base path', description: reason });
        },
        cspViolation(blockedURI, reason) {
          allowedViolations.push(blockedURI);
          testInfo.annotations.push({ type: 'relaxed: CSP violation', description: `${blockedURI}: ${reason}` });
        },
        consoleError(pattern, reason) {
          allowedConsole.push(pattern);
          testInfo.annotations.push({ type: 'relaxed: console error', description: `${String(pattern)}: ${reason}` });
        },
      };

      // The binding survives navigations; window.__cspViolations is the per-document copy.
      await context.exposeBinding('__toolyReportCsp', (_source, violation: CspViolation) => {
        violations.push(violation);
      });
      await context.addInitScript(() => {
        window.__cspViolations = [];
        window.addEventListener('securitypolicyviolation', (event) => {
          const violation = {
            documentURI: event.documentURI,
            blockedURI: event.blockedURI,
            violatedDirective: event.violatedDirective,
            effectiveDirective: event.effectiveDirective,
            sourceFile: event.sourceFile,
          };
          window.__cspViolations?.push(violation);
          window.__toolyReportCsp?.(violation);
        });
      });

      context.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(`${message.text()} (${message.location().url})`);
      });
      context.on('weberror', (webError) => {
        pageErrors.push(webError.error().message);
      });
      context.on('request', (request) => {
        const url = new URL(request.url());
        requests.push({
          method: request.method(),
          url: request.url(),
          origin: url.origin,
          pathname: url.pathname,
          resourceType: request.resourceType(),
        });
      });

      await use({ requests, relax });

      expect(
        violations.filter((violation) => !allowedViolations.includes(violation.blockedURI)),
        'Content-Security-Policy violations',
      ).toEqual([]);
      expect(pageErrors, 'uncaught page errors').toEqual([]);
      expect(
        consoleErrors.filter((text) => !allowedConsole.some((pattern) => pattern.test(text))),
        'console errors',
      ).toEqual([]);

      // data: and blob: URLs never touch the network.
      const network = requests.filter((request) => /^https?:$/.test(new URL(request.url).protocol));
      if (!allowed.crossOrigin) {
        expect(
          network.filter((request) => request.origin !== origin).map((request) => request.url),
          `requests to origins other than ${origin}`,
        ).toEqual([]);
      }
      if (basePath !== '' && !allowed.outsideBase) {
        expect(
          network
            .filter((request) => request.pathname !== basePath && !request.pathname.startsWith(`${basePath}/`))
            .map((request) => request.url),
          `requests outside ${basePath}/`,
        ).toEqual([]);
      }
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
