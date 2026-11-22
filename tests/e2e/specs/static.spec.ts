import { expect, test } from '../fixtures.ts';
import { httpErrorLog } from '../support/logs.ts';

test.describe('plain static host, no server', () => {
  test('the home page loads without the DNS tool', async ({ page, site }) => {
    const response = await page.goto(site.path('/'));
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('All tools');
    await expect(page.getByRole('main').getByRole('link', { name: 'Codec', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /DNS lookup/ })).toHaveCount(0);
  });

  test('a browser-side tool works', async ({ page, site }) => {
    await site.gotoTool('codec', { mode: 'encode', codec: 'base64' });
    await page.getByLabel('Text', { exact: true }).fill('hi');
    await expect(page.getByLabel('Output', { exact: true })).toHaveValue('aGk=');
  });

  test('an alias page redirects by meta refresh to the right tool state', async ({ page, request, site }) => {
    const html = await (await request.get('/json-to-yaml-converter')).text();
    expect(html).toMatch(/<meta http-equiv="refresh" content="0; url=\/format\?mode=convert[^"]*from=json[^"]*"/);

    await page.goto(site.path('/json-to-yaml-converter'));
    await page.waitForURL((url) => url.pathname === '/format');
    await expect(page.getByLabel('From', { exact: true })).toHaveValue('json');
    await expect(page.getByLabel('To', { exact: true })).toHaveValue('yaml');
  });

  test('the DNS tool page explains that server tools are off', async ({ page, site }) => {
    await site.gotoTool('dns-lookup', {}, { mounted: false });
    await expect(page.locator('[data-notice="server-off"]')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Host name' })).toHaveCount(0);
  });

  test('config.json is the built-in default and nothing is posted anywhere', async ({
    page,
    request,
    site,
    requests,
  }) => {
    const config = (await (await request.get('/config.json')).json()) as {
      serverTools?: boolean;
      apiEnabled?: boolean;
    };
    expect(config.serverTools).toBe(false);
    expect(config.apiEnabled).toBe(false);

    await site.gotoHome();
    await site.gotoTool('id');
    await expect(page.getByRole('list', { name: 'Generated IDs' })).toContainText(/\w/);
    // The count is announced in the tool's own polite region, present before the first message.
    const status = page.getByTestId('id-status');
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveText('Generated 1 IDs.');
    const all = requests();
    expect(all.length).toBeGreaterThan(0);
    expect(all.filter((entry) => entry.method !== 'GET').map((entry) => `${entry.method} ${entry.url}`)).toEqual([]);
  });

  test('an unknown path gets the 404 page', async ({ page, site, relax, baseURL }) => {
    relax.consoleError(
      httpErrorLog(404, new URL(site.path('/no-such-page'), baseURL).href),
      'the browser logs the intentional 404 of the page under test',
    );
    const response = await page.goto(site.path('/no-such-page'));
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  });
});
