import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../fixtures.ts';
import { attachMonitor, type Monitor } from '../support/monitor.ts';

/**
 * Self-test of the shared monitor behind the default checks: each kind of misbehaviour must be reported, otherwise
 * the "no errors" results of every other spec would mean nothing. The pages are served by fulfilling requests inside
 * the test's own browser context, so no product code is changed or weakened.
 */
test.describe('the default checks catch what they promise to catch', () => {
  let context: BrowserContext;
  let page: Page;
  let monitor: Monitor;
  let origin: string;

  test.beforeEach(async ({ browser, baseURL }) => {
    origin = new URL(baseURL ?? '').origin;
    context = await browser.newContext();
    monitor = await attachMonitor(context, { baseURL: origin, basePath: '' });
    page = await context.newPage();
  });
  test.afterEach(async () => {
    await context.close();
  });

  async function serve(html: string): Promise<void> {
    await context.route(`${origin}/__selftest`, (route) =>
      route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">${html}` }),
    );
    await page.goto(`${origin}/__selftest`);
  }

  test('a clean page reports nothing', async () => {
    await serve('<p>fine</p>');
    await page.evaluate(() => fetch('/favicon.svg').then((response) => response.status));
    expect(monitor.problems()).toEqual([]);
  });

  test('a document CSP violation is reported', async () => {
    await serve(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'"><img src="/favicon.svg">`);
    await expect.poll(() => monitor.problems().join('\n')).toContain('CSP violation');
  });

  test('a console error is reported', async () => {
    await serve('<p>x</p>');
    await page.evaluate(() => {
      console.error('self-test error');
    });
    await expect.poll(() => monitor.problems().join('\n')).toContain('console error: self-test error');
  });

  test('an uncaught error is reported', async () => {
    await serve('<p>x</p>');
    await page.evaluate(() => {
      setTimeout(() => {
        throw new Error('self-test uncaught');
      });
    });
    await expect.poll(() => monitor.problems().join('\n')).toContain('self-test uncaught');
  });

  test('a request to another origin is reported', async () => {
    await serve('<p>x</p>');
    // Loopback, a port nothing listens on: the request is recorded before the connection is refused.
    await page.evaluate(() => fetch('http://127.0.0.1:4399/elsewhere').catch(() => undefined));
    await expect.poll(() => monitor.problems().join('\n')).toContain('another origin');
  });

  test('a non-GET request is reported unless the test relaxes it with a reason', async () => {
    await serve('<p>x</p>');
    await page.evaluate(() => fetch('/__selftest-post', { method: 'POST', body: 'x' }).catch(() => undefined));
    await expect.poll(() => monitor.problems().join('\n')).toContain('non-GET request: POST');
    monitor.relax.nonGetRequests('self-test: the POST is the point');
    expect(monitor.problems().filter((line) => line.startsWith('non-GET'))).toEqual([]);
  });

  test('an error logged inside a Web Worker is reported', async () => {
    await serve('<p>x</p>');
    await page.evaluate(() => {
      const source = "console.error('self-test worker error'); postMessage('ready');";
      const worker = new Worker(URL.createObjectURL(new Blob([source])));
      return new Promise<void>((resolve) => {
        worker.onmessage = () => {
          resolve();
        };
      });
    });
    await expect.poll(() => monitor.problems().join('\n')).toContain('worker: self-test worker error');
  });

  test('an error thrown inside a Web Worker is reported', async () => {
    await serve('<p>x</p>');
    await page.evaluate(() => {
      // No error handler on purpose: an unhandled worker error is what reaches the page's console.
      new Worker(URL.createObjectURL(new Blob(["throw new Error('self-test worker throw');"])));
    });
    await expect.poll(() => monitor.problems().join('\n')).toContain('self-test worker throw');
  });
});
