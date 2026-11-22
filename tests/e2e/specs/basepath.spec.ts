import { expect, test } from '../fixtures.ts';
import { httpErrorLog } from '../support/logs.ts';

test.skip(({ site }) => site.kind !== 'subpath', 'the base path only exists in the subpath project');

test.describe('served under /tools', () => {
  test('the home page links stay under the base path', async ({ page, site }) => {
    await site.gotoHome();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('All tools');
    const hrefs = await page
      .locator('a[href^="/"]')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    expect(hrefs.length).toBeGreaterThan(5);
    expect(hrefs.filter((href) => href !== '/tools' && !href.startsWith('/tools/'))).toEqual([]);
  });

  test('search finds Format Studio and Enter opens it', async ({ page, site }) => {
    await site.gotoHome();
    const search = page.getByRole('combobox', { name: 'Search tools' });
    await search.fill('json');
    await expect(page.getByRole('option').first()).toContainText('Format Studio');
    await search.press('Enter');
    await expect(page).toHaveURL((url) => url.pathname === '/tools/format');
    await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
  });

  test('a tool page works', async ({ page, site }) => {
    await site.gotoTool('codec', { mode: 'encode', codec: 'base64' });
    await page.getByLabel('Text', { exact: true }).fill('hi');
    await expect(page.getByLabel('Output', { exact: true })).toHaveValue('aGk=');
  });

  test('favorites work and are listed on the home page', async ({ page, site }) => {
    await site.gotoTool('codec');
    await page.getByRole('button', { name: 'Add Codec to favorites' }).click();
    await site.gotoHome();
    const link = page.getByRole('region', { name: 'Favorites' }).getByRole('link', { name: 'Codec', exact: true });
    await expect(link).toHaveAttribute('href', '/tools/codec');
  });

  test('a hard reload of a tool page keeps working', async ({ page, site }) => {
    await site.gotoTool('format', { mode: 'convert', from: 'json', to: 'yaml' });
    await page.getByLabel('Input', { exact: true }).fill('{"a":1}');
    await expect(page.getByLabel('Output', { exact: true })).toHaveValue(/a: 1/);
    await page.reload();
    await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
    await expect(page).toHaveURL((url) => url.pathname === '/tools/format');
    await expect(page.getByLabel('From', { exact: true })).toHaveValue('json');
    await expect(page.getByLabel('To', { exact: true })).toHaveValue('yaml');
    await page.getByLabel('Input', { exact: true }).fill('{"b":2}');
    await expect(page.getByLabel('Output', { exact: true })).toHaveValue(/b: 2/);
  });

  test('the language switcher stays under the base path', async ({ page, site }) => {
    await site.gotoHome();
    await page.locator('a[data-locale-switch="de"]').click();
    await expect(page).toHaveURL((url) => url.pathname === '/tools/de/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  });

  test('the 404 page keeps its links under the base path', async ({ page, site, relax, baseURL }) => {
    relax.consoleError(
      httpErrorLog(404, new URL(site.path('/no-such-tool'), baseURL).href),
      'the browser logs the intentional 404 of the page under test',
    );
    const response = await page.goto(site.path('/no-such-tool'));
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    await expect(page.getByRole('link', { name: 'Go to all tools' })).toHaveAttribute('href', '/tools/');
    const hrefs = await page
      .locator('a[href^="/"]')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    expect(hrefs.filter((href) => href !== '/tools' && !href.startsWith('/tools/'))).toEqual([]);
  });

  test('the footer links the third-party notice under the base path', async ({ page, site }) => {
    await site.gotoHome();
    await page.getByRole('contentinfo').getByRole('link', { name: 'Third-party licences' }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/tools/THIRD_PARTY_LICENSES.txt');
    const body = page.locator('body');
    await expect(body).toContainText(/^mathjs@\S+ \(Apache-2\.0\)$/m);
    await expect(body).toContainText('Apache License');
  });

  test('/tools redirects to /tools/', async ({ request }) => {
    const response = await request.get('/tools', { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    expect(response.headers()['location']).toBe('/tools/');
  });

  test('a request outside the base path is a 404', async ({ request }) => {
    for (const path of ['/', '/codec', '/config.json']) {
      const response = await request.get(path, { headers: { accept: 'text/html' } });
      expect(response.status(), `GET ${path}`).toBe(404);
    }
  });

  test('/healthz stays at the root', async ({ request }) => {
    expect((await request.get('/healthz')).status()).toBe(200);
  });
});
