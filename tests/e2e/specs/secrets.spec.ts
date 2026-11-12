import { createHmac } from 'node:crypto';
import { expect, test, type Page } from '../fixtures.ts';
import { findLeaks } from '../support/leaks.ts';

const KEY = 'SENTINEL-KEY-e2e';
const PAYLOAD = 'SENTINEL-PAYLOAD-e2e';

const b64url = (value: string): string => Buffer.from(value).toString('base64url');
/** An HS256 token signed in Node, so the verify test types a token the page did not produce itself. */
function signedToken(): string {
  const unsigned = `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url(JSON.stringify({ sub: PAYLOAD }))}`;
  return `${unsigned}.${createHmac('sha256', KEY).update(unsigned).digest('base64url')}`;
}

/**
 * What the product puts in the query string per tab: the first mode (Decode) writes nothing, the other modes write
 * "?mode=<id>" so that they can be linked to, and secret modes (Sign) write nothing at all. The mode id is not secret;
 * any other parameter (a key, a payload, a token) would be a leak, so the names are compared exactly.
 */
const EXPECTED_QUERY_KEYS: Record<string, string[]> = { Decode: [], Verify: ['mode'], Sign: [] };
const queryKeys = (url: string): string[] => [...new URL(url).searchParams.keys()];

/**
 * Walks the tabs after secrets were typed: nothing may appear in the URL, storage, history state or markup on any of
 * them, and no tab switch may add a history entry (only replaceState is allowed).
 */
async function walkTabs(page: Page, tabs: string[], needles: string[], historyLength: number): Promise<void> {
  for (const tab of tabs) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true');
    expect(queryKeys(page.url()), `query keys on ${tab}`).toEqual(EXPECTED_QUERY_KEYS[tab]);
    expect(await findLeaks(page, needles), `leaks on ${tab}`).toEqual([]);
    expect(await page.evaluate(() => history.length), `history entries on ${tab}`).toBe(historyLength);
  }
}

test.describe('secrets never leave the page', () => {
  test('JWT sign: key and payload reach neither the URL, storage, history nor the DOM', async ({ page, site }) => {
    await site.gotoTool('jwt');
    const historyLength = await page.evaluate(() => history.length);
    await page.getByRole('tab', { name: 'Sign', exact: true }).click();
    await page.getByLabel('Payload (JSON object)', { exact: true }).fill(JSON.stringify({ sub: PAYLOAD }));
    await page.getByLabel('Key or secret', { exact: true }).fill(KEY);
    const output = page.getByLabel('Signed token', { exact: true });
    await expect(output).toHaveValue(/^eyJ/);

    expect(new URL(page.url()).search, 'no query string while signing').toBe('');
    expect(page.url()).not.toContain(KEY);
    expect(page.url()).not.toContain(PAYLOAD);
    expect(await findLeaks(page, [KEY, PAYLOAD])).toEqual([]);
    await walkTabs(page, ['Verify', 'Decode', 'Sign'], [KEY, PAYLOAD], historyLength);

    if (site.kind === 'root') {
      await page.getByText('Use via API').click();
      const example = await page.locator('details pre code').innerText();
      expect(example).not.toContain(KEY);
      expect(example).not.toContain(PAYLOAD);
    }

    await page.reload();
    await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
    // Signing leaves nothing in the URL, so a reload opens the first tab; go back to the signing form.
    await page.getByRole('tab', { name: 'Sign', exact: true }).click();
    await expect(page.getByLabel('Key or secret', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Signed token', { exact: true })).toHaveValue('');
    expect(await findLeaks(page, [KEY, PAYLOAD])).toEqual([]);
  });

  test('JWT verify: token and key reach neither the URL, storage, history nor the DOM', async ({ page, site }) => {
    const token = signedToken();
    await site.gotoTool('jwt');
    const historyLength = await page.evaluate(() => history.length);
    await page.getByRole('tab', { name: 'Verify', exact: true }).click();
    await page.getByLabel('Token', { exact: true }).fill(token);
    await page.getByLabel('Key or secret', { exact: true }).fill(KEY);
    await expect(page.getByRole('listitem').filter({ hasText: 'Signature valid' })).toBeVisible();

    expect(queryKeys(page.url()), 'only the non-secret mode parameter may be in the URL').toEqual(['mode']);
    expect(await findLeaks(page, [KEY, PAYLOAD, token])).toEqual([]);
    await walkTabs(page, ['Sign', 'Decode', 'Verify'], [KEY, PAYLOAD, token], historyLength);

    await page.reload();
    await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
    await expect(page.getByLabel('Key or secret', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Token', { exact: true })).toHaveValue('');
  });
});
