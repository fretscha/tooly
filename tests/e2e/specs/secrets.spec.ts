import { createHmac } from 'node:crypto';
import { expect, test } from '../fixtures.ts';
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
 * The product writes the selected tab as "?mode=sign" so that a mode can be linked to; that value is not secret. Any
 * other parameter (a key, a payload, a token) would be a leak, so the test compares the parameter names exactly.
 */
const queryKeys = (url: string): string[] => [...new URL(url).searchParams.keys()];

test.describe('secrets never leave the page', () => {
  test('JWT sign: key and payload reach neither the URL, storage nor the DOM', async ({ page, site }) => {
    await site.gotoTool('jwt');
    await page.getByRole('tab', { name: 'Sign', exact: true }).click();
    await page.getByLabel('Payload (JSON object)', { exact: true }).fill(JSON.stringify({ sub: PAYLOAD }));
    await page.getByLabel('Key or secret', { exact: true }).fill(KEY);
    const output = page.getByLabel('Signed token', { exact: true });
    await expect(output).toHaveValue(/^eyJ/);

    expect(new URL(page.url()).search, 'no query string while signing').toBe('');
    expect(page.url()).not.toContain(KEY);
    expect(page.url()).not.toContain(PAYLOAD);
    expect(await findLeaks(page, [KEY, PAYLOAD])).toEqual([]);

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

  test('JWT verify: token and key reach neither the URL, storage nor the DOM', async ({ page, site }) => {
    const token = signedToken();
    await site.gotoTool('jwt');
    await page.getByRole('tab', { name: 'Verify', exact: true }).click();
    await page.getByLabel('Token', { exact: true }).fill(token);
    await page.getByLabel('Key or secret', { exact: true }).fill(KEY);
    await expect(page.getByRole('listitem').filter({ hasText: 'Signature valid' })).toBeVisible();

    expect(queryKeys(page.url()), 'only the non-secret mode parameter may be in the URL').toEqual(['mode']);
    expect(await findLeaks(page, [KEY, PAYLOAD, token])).toEqual([]);

    await page.reload();
    await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
    await expect(page.getByLabel('Key or secret', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Token', { exact: true })).toHaveValue('');
  });
});
