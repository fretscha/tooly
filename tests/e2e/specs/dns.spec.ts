import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures.ts';
import { httpErrorLog } from '../support/logs.ts';

const ENDPOINT = '/internal/tools/dns-lookup/lookup';

/** Clicks "Look up" and resolves with the server's answer to that submit. */
async function submit(page: Page) {
  const answer = page.waitForResponse(
    (response) => response.url().endsWith(ENDPOINT) && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  return await answer;
}

test.describe('DNS lookup (server-side tool)', () => {
  test.beforeEach(async ({ site, relax }) => {
    // The lookup is a POST to the server by design; every other request must still be a same-origin GET.
    relax.nonGetRequests('DNS lookup submits a POST to /internal/tools/dns-lookup/lookup');
    await site.gotoTool('dns-lookup');
  });

  test('looks up example.com and shows the stub records', async ({ page, requests }) => {
    await page.getByLabel('Host name', { exact: true }).fill('example.com');
    await page.getByRole('checkbox', { name: 'A', exact: true }).check();
    await page.getByRole('checkbox', { name: 'MX', exact: true }).check();
    await page.getByRole('checkbox', { name: 'AAAA', exact: true }).uncheck();
    expect((await submit(page)).status()).toBe(200);

    const table = page.getByRole('table');
    await expect(table).toBeVisible();
    await expect(table.getByRole('row', { name: /^A\b/ })).toContainText('93.184.216.34');
    await expect(table.getByRole('row', { name: /^MX\b/ })).toContainText('mail.example.com');
    await expect(table.getByRole('row')).toHaveCount(3); // header, A, MX

    const sent = requests().filter((request) => request.method === 'POST');
    expect(sent.map((request) => request.pathname)).toEqual([ENDPOINT]);
  });

  test('shows AAAA and TXT records', async ({ page }) => {
    await page.getByLabel('Host name', { exact: true }).fill('example.com');
    await page.getByRole('checkbox', { name: 'TXT', exact: true }).check();
    await submit(page);
    const table = page.getByRole('table');
    await expect(table.getByRole('row', { name: /^AAAA\b/ })).toContainText('2606:2800:220:1:248:1893:25c8:1946');
    await expect(table.getByRole('row', { name: /^TXT\b/ })).toContainText('v=spf1 -all');
  });

  test('a missing name shows "not found" for each type', async ({ page }) => {
    await page.getByLabel('Host name', { exact: true }).fill('missing.example');
    await submit(page);
    const table = page.getByRole('table');
    await expect(table.getByRole('row', { name: /^A\b/ })).toContainText('No records');
    await expect(table.getByRole('row', { name: /^AAAA\b/ })).toContainText('No records');
  });

  test('an invalid name shows the server field error', async ({ page, relax, baseURL }) => {
    // The browser logs every 4xx response of a fetch as a console error; this one, for this endpoint, is the point.
    relax.consoleError(
      httpErrorLog('any 4xx', new URL(ENDPOINT, baseURL).href),
      'the intentional validation failure of the lookup endpoint',
    );
    const name = page.getByLabel('Host name', { exact: true });
    await name.fill('http://x');
    const answer = await submit(page);
    expect(answer.status()).toBeGreaterThanOrEqual(400);
    expect(answer.status()).toBeLessThan(500);
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription(/\S/);
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('each submit sends exactly one POST, and nothing is sent afterwards', async ({ page, requests }) => {
    await page.getByLabel('Host name', { exact: true }).fill('example.com');
    const sent = (): string[] =>
      requests()
        .filter((request) => request.method === 'POST')
        .map((r) => r.pathname);
    for (const expected of [1, 2, 3]) {
      await submit(page);
      await expect(page.getByRole('table')).toBeVisible();
      // Once the network has been quiet, a late duplicate request would have been recorded by now.
      await page.waitForLoadState('networkidle');
      expect(sent(), `POSTs after submit ${String(expected)}`).toEqual(Array<string>(expected).fill(ENDPOINT));
    }
  });
});
