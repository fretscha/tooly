import { expect, test } from '../fixtures.ts';

const ENDPOINT = '/internal/tools/dns-lookup/lookup';

test.describe('DNS lookup (server-side tool)', () => {
  test.beforeEach(async ({ site }) => {
    await site.gotoTool('dns-lookup');
  });

  test('looks up example.com and shows the stub records', async ({ page, requests }) => {
    await page.getByLabel('Host name', { exact: true }).fill('example.com');
    await page.getByRole('checkbox', { name: 'A', exact: true }).check();
    await page.getByRole('checkbox', { name: 'MX', exact: true }).check();
    await page.getByRole('checkbox', { name: 'AAAA', exact: true }).uncheck();
    await page.getByRole('button', { name: 'Look up', exact: true }).click();

    const table = page.getByRole('table');
    await expect(table).toBeVisible();
    await expect(table.getByRole('row', { name: /^A\b/ })).toContainText('93.184.216.34');
    await expect(table.getByRole('row', { name: /^MX\b/ })).toContainText('mail.example.com');
    await expect(table.getByRole('row')).toHaveCount(3); // header, A, MX

    const posts = requests().filter((request) => request.method === 'POST');
    expect(posts.map((request) => request.pathname)).toEqual([ENDPOINT]);
  });

  test('shows AAAA and TXT records', async ({ page }) => {
    await page.getByLabel('Host name', { exact: true }).fill('example.com');
    await page.getByRole('checkbox', { name: 'TXT', exact: true }).check();
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
    const table = page.getByRole('table');
    await expect(table.getByRole('row', { name: /^AAAA\b/ })).toContainText('2606:2800:220:1:248:1893:25c8:1946');
    await expect(table.getByRole('row', { name: /^TXT\b/ })).toContainText('v=spf1 -all');
  });

  test('a missing name shows "not found" for each type', async ({ page }) => {
    await page.getByLabel('Host name', { exact: true }).fill('missing.example');
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
    const table = page.getByRole('table');
    await expect(table.getByRole('row', { name: /^A\b/ })).toContainText('No records');
    await expect(table.getByRole('row', { name: /^AAAA\b/ })).toContainText('No records');
  });

  test('an invalid name shows the server field error, after exactly one POST', async ({ page, requests, relax }) => {
    // The browser logs every 4xx response of a fetch as a console error; this one is the point of the test.
    relax.consoleError(
      /Failed to load resource: the server responded with a status of 4\d\d/,
      'intentional validation failure',
    );
    const name = page.getByLabel('Host name', { exact: true });
    await name.fill('http://x');
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription(/\S/);
    await expect(page.getByRole('table')).toHaveCount(0);

    const posts = requests().filter((request) => request.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.pathname).toBe(ENDPOINT);
  });

  test('each submit sends exactly one POST', async ({ page, requests }) => {
    await page.getByLabel('Host name', { exact: true }).fill('example.com');
    const submit = page.getByRole('button', { name: 'Look up', exact: true });
    await submit.click();
    await expect(page.getByRole('table')).toBeVisible();
    await submit.click();
    await expect.poll(() => requests().filter((request) => request.method === 'POST').length).toBe(2);
  });
});
