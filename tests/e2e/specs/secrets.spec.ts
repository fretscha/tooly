import { createHmac } from 'node:crypto';
import { registry } from '@tooly/tools';
import { outputText } from '../drivers.ts';
import { expect, test, type Page } from '../fixtures.ts';
import { driverFor } from '../formDriver.ts';
import { findLeaks } from '../support/leaks.ts';
import { waitForSettingsWrite } from '../support/settingsWrite.ts';

const KEY = 'SENTINEL-KEY-e2e';
const PAYLOAD = 'SENTINEL-PAYLOAD-e2e';

const b64url = (value: string): string => Buffer.from(value).toString('base64url');
/** An HS256 token signed in Node, so the verify test types a token the page did not produce itself. */
function signedToken(): string {
  const unsigned = `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url(JSON.stringify({ sub: PAYLOAD }))}`;
  return `${unsigned}.${createHmac('sha256', KEY).update(unsigned).digest('base64url')}`;
}

/**
 * What the product puts in the query string per tab: every JWT mode is secret and writes nothing at all, since a link
 * to it could carry no value and the mode id alone is not worth a history entry. Any parameter (a key, a payload, a
 * token) would be a leak, so the names are compared exactly.
 */
const EXPECTED_QUERY_KEYS: Record<string, string[]> = { Decode: [], Verify: [], Sign: [] };
const queryKeys = (url: string): string[] => [...new URL(url).searchParams.keys()];

/**
 * Walks the tabs after secrets were typed: nothing may appear in the URL, storage, history state or markup on any of
 * them, and no tab switch may add a history entry (only replaceState is allowed). The needles are per tab, because the
 * Decode tab may show what it is meant to show.
 */
async function walkTabs(
  page: Page,
  tabs: string[],
  needlesByTab: Record<string, string[]>,
  historyLength: number,
): Promise<void> {
  for (const tab of tabs) {
    const needles = needlesByTab[tab] ?? [];
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true');
    await waitForSettingsWrite(page);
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

    await waitForSettingsWrite(page);
    expect(new URL(page.url()).search, 'no query string while signing').toBe('');
    expect(page.url()).not.toContain(KEY);
    expect(page.url()).not.toContain(PAYLOAD);
    expect(await findLeaks(page, [KEY, PAYLOAD])).toEqual([]);
    const signed = [KEY, PAYLOAD];
    await walkTabs(page, ['Verify', 'Decode', 'Sign'], { Verify: signed, Decode: signed, Sign: signed }, historyLength);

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
    await waitForSettingsWrite(page);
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

    await waitForSettingsWrite(page);
    expect(queryKeys(page.url()), 'a secret mode writes nothing to the URL').toEqual([]);
    expect(await findLeaks(page, [KEY, PAYLOAD, token])).toEqual([]);
    // The Decode tab shows the payload of the token it is handed, as it is meant to (see the decode test), so there
    // only the key and the token are looked for; on the Sign and Verify tabs the payload must not show either.
    const credentials = [KEY, token];
    await walkTabs(
      page,
      ['Sign', 'Decode', 'Verify'],
      { Sign: [...credentials, PAYLOAD], Decode: credentials, Verify: [...credentials, PAYLOAD] },
      historyLength,
    );

    await page.reload();
    await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
    // Verifying leaves nothing in the URL either, so a reload opens the first tab; go back to the verify form.
    await page.getByRole('tab', { name: 'Verify', exact: true }).click();
    await expect(page.getByLabel('Key or secret', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Token', { exact: true })).toHaveValue('');
  });

  test('JWT decode: the token reaches neither the URL, storage, history nor the DOM', async ({ page, site }) => {
    const token = signedToken();
    await site.gotoTool('jwt');
    const historyLength = await page.evaluate(() => history.length);
    await expect(page.getByRole('tab', { name: 'Decode', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.getByLabel('Token', { exact: true }).fill(token);
    // The decoded payload is meant to be on screen; only the token itself must not leave the field.
    await expect(page.getByText(PAYLOAD)).toBeVisible();

    await waitForSettingsWrite(page);
    expect(queryKeys(page.url()), 'a secret mode writes nothing to the URL').toEqual([]);
    expect(await findLeaks(page, [token])).toEqual([]);
    // Not even the mode id is stored for a secret mode.
    expect(await page.evaluate(() => localStorage.getItem('tooly:tool:jwt'))).toBeNull();
    await walkTabs(
      page,
      ['Verify', 'Sign', 'Decode'],
      { Verify: [token], Sign: [token], Decode: [token] },
      historyLength,
    );

    if (site.kind === 'root') {
      await page.getByText('Use via API').click();
      expect(await page.locator('details pre code').innerText()).not.toContain(token);
    }

    await page.reload();
    await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
    await expect(page.getByLabel('Token', { exact: true })).toHaveValue('');
    await waitForSettingsWrite(page);
    expect(await findLeaks(page, [token]), 'leaks after a reload').toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('tooly:tool:jwt'))).toBeNull();
  });

  test('JWT API: every mode answers with Cache-Control: no-store', async ({ request, site }) => {
    test.skip(site.kind !== 'root', 'the HTTP API is enabled on the root site only');
    const token = signedToken();
    for (const [mode, data] of [
      ['decode', { token }],
      ['verify', { token, key: KEY }],
      ['sign', { payload: { sub: PAYLOAD }, key: KEY, alg: 'HS256' }],
    ] as const) {
      const response = await request.post(`/api/v1/jwt/${mode}`, { data });
      expect(response.status(), mode).toBe(200);
      expect(response.headers()['cache-control'], mode).toBe('no-store');
    }
  });
});

/**
 * The 2B crypto modes whose credential is typed into the page. `needles` are the typed values; the example of the mode
 * supplies every other field. Marker values are valid for their field so that the mode really runs.
 */
const MARKER = 'SENTINEL-2B-e2e-marker';
const MNEMONIC = 'letter advice cage absurd amount doctor acoustic avoid letter advice cage above';
const CRYPTO_CASES = [
  { slug: 'hash', mode: 'hmac', fields: { key: MARKER }, needles: [MARKER] },
  { slug: 'password-hash', mode: 'hash', fields: { password: MARKER, cost: 4 }, needles: [MARKER] },
  { slug: 'encrypt', mode: 'encrypt', fields: { passphrase: MARKER, text: 'SENTINEL-2B-text' }, needles: [MARKER] },
  // Base32 alphabet only, so the secret is accepted and the codes are computed.
  { slug: 'otp', mode: 'generate', fields: { secret: 'SENTINELMARKERKEYE2E' }, needles: ['SENTINELMARKERKEYE2E'] },
  {
    slug: 'bip39',
    mode: 'to-entropy',
    // A valid phrase other than the manifest example, which the page prints in its API sample.
    fields: { mnemonic: MNEMONIC },
    needles: [MNEMONIC],
  },
  { slug: 'password-strength', mode: 'analyse', fields: { password: MARKER }, needles: [MARKER] },
];

interface SecretCase {
  slug: string;
  mode: string;
  fields: Record<string, unknown>;
  needles: string[];
  /** What the tool shows as its result (the credential it builds): allowed in the page's text, nowhere else. */
  shown?: string[];
}

function secretModeTests(cases: SecretCase[]): void {
  for (const { slug, mode: modeId, fields, needles, shown = [] } of cases) {
    test(`${slug}/${modeId}: typed credentials reach neither the URL, storage, history nor the DOM`, async ({
      page,
      site,
    }) => {
      const tool = registry.getTool(slug);
      const mode = tool?.modes.find((entry) => entry.id === modeId);
      expect(mode, `${slug}/${modeId} exists`).toBeDefined();
      if (!tool || !mode) return;
      await site.gotoTool(slug, { mode: modeId });
      const historyLength = await page.evaluate(() => history.length);

      const example = { ...(mode.example as Record<string, unknown>), ...fields };
      const output = await driverFor(tool)?.({ page, mode, example });
      expect(output, `driver for ${slug}`).toBeDefined();
      await expect
        .poll(async () => (await outputText((output ?? page.locator('body')).first())).trim(), { timeout: 30_000 })
        .not.toBe('');
      // A shown value missing from the result would make the leak check below pass for the wrong reason.
      for (const value of shown) await expect((output ?? page.locator('body')).first()).toContainText(value);

      await waitForSettingsWrite(page);
      for (const needle of [...needles, ...shown]) expect(page.url()).not.toContain(encodeURIComponent(needle));
      expect(queryKeys(page.url()), 'a secret mode writes nothing to the URL').toEqual([]);
      expect(await findLeaks(page, needles, shown)).toEqual([]);
      expect(await page.evaluate(() => history.length), 'history entries').toBe(historyLength);

      await page.reload();
      await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
      await waitForSettingsWrite(page);
      // The result is gone after a reload, so now the shown values may be nowhere at all.
      expect(await findLeaks(page, [...needles, ...shown]), 'leaks after a reload').toEqual([]);
    });
  }
}

test.describe('milestone 2B crypto tools keep their secrets out of the page state', () => {
  secretModeTests(CRYPTO_CASES);
});

// The text typed into the obfuscator is what the user wants kept private, so it is a secret mode: the output shows
// the first and last characters only, and the whole text must be on no other surface.
const TEXT_MARKER = 'SENTINEL-2C-e2e-marker';
const TEXT_CASES = [
  { slug: 'text-transform', mode: 'obfuscate', fields: { text: TEXT_MARKER }, needles: [TEXT_MARKER] },
];

test.describe('milestone 2C text tools keep their secrets out of the page state', () => {
  secretModeTests(TEXT_CASES);
});

// An IBAN, an email address and a phone number are personal data, not credentials: the modes are not secret, but they
// declare no urlFields and no persistFields for these fields, so what is typed must reach neither the URL nor browser
// storage. `needles` are the typed spellings (on no surface but the input), `stored` also the normalised spellings,
// which the result shows on the page but which must not be kept anywhere.
interface PersonalCase {
  slug: string;
  mode: string;
  fields: Record<string, unknown>;
  needles: string[];
  stored: string[];
}

function personalDataTests(cases: PersonalCase[]): void {
  for (const { slug, mode: modeId, fields, needles, stored } of cases) {
    test(`${slug}/${modeId}: typed personal data reaches neither the URL nor browser storage`, async ({
      page,
      site,
    }) => {
      const tool = registry.getTool(slug);
      const mode = tool?.modes.find((entry) => entry.id === modeId);
      expect(mode, `${slug}/${modeId} exists`).toBeDefined();
      if (!tool || !mode) return;
      await site.gotoTool(slug, { mode: modeId });
      const historyLength = await page.evaluate(() => history.length);

      const example = { ...(mode.example as Record<string, unknown>), ...fields };
      const output = await driverFor(tool)?.({ page, mode, example });
      expect(output, `driver for ${slug}`).toBeDefined();
      await expect
        .poll(async () => (await outputText((output ?? page.locator('body')).first())).trim(), { timeout: 30_000 })
        .not.toBe('');

      // A field wrongly declared in persistFields is stored only after the debounce, so look after it.
      await waitForSettingsWrite(page);
      expect(queryKeys(page.url()), 'nothing is written to the URL').toEqual([]);
      for (const needle of [...needles, ...stored]) {
        expect(decodeURIComponent(page.url())).not.toContain(needle);
        const keptInStorage = await page.evaluate((word) => {
          const dump = [localStorage, sessionStorage].map((store) =>
            Array.from(
              { length: store.length },
              (_, i) => `${store.key(i) ?? ''}=${store.getItem(store.key(i) ?? '') ?? ''}`,
            ),
          );
          return JSON.stringify(dump).includes(word);
        }, needle);
        expect(keptInStorage, `browser storage holds ${needle}`).toBe(false);
      }
      expect(await findLeaks(page, needles)).toEqual([]);
      expect(await page.evaluate(() => history.length), 'history entries').toBe(historyLength);

      await page.reload();
      await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
      await waitForSettingsWrite(page);
      expect(await findLeaks(page, needles)).toEqual([]);
    });
  }
}

test.describe('milestone 2D validate tools keep personal data out of the page state', () => {
  personalDataTests([
    {
      slug: 'iban',
      mode: 'validate',
      // Lower case with hyphens: no other surface spells it this way; the result shows the upper-case reading.
      fields: { iban: 'de89-3704-0044-0532-0130-00' },
      needles: ['de89-3704-0044-0532-0130-00'],
      stored: ['DE89370400440532013000', 'DE89 3704 0044 0532 0130 00'],
    },
    {
      slug: 'email-normalize',
      mode: 'normalize',
      // The result shows the lower-case spelling; the typed one, in capitals, is on no other surface.
      fields: { emails: 'SENTINEL.2D+Marker@Example.ORG' },
      needles: ['SENTINEL.2D+Marker@Example.ORG'],
      stored: ['sentinel.2d+marker@example.org'],
    },
    {
      slug: 'phone',
      mode: 'parse',
      // Typed with hyphens; the result spells the same number with spaces, brackets and in E.164, never like this.
      fields: { number: '+1-202-555-0123' },
      needles: ['+1-202-555-0123'],
      stored: ['+12025550123', '+1 202 555 0123', '(202) 555-0123', 'tel:+12025550123'],
    },
  ]);
});

// The Basic-auth header is a credential (a secret mode); a URL to parse and a safelink can carry credentials and
// tokens in their userinfo and query, so their modes are not secret but declare no urlFields and no persistFields.
const AUTH_MARKER = 'SENTINEL-2E-e2e-password';
const AUTH_USER = 'SENTINEL-2E-e2e-user';
// The token is the credential the tool displays: it may be shown as the result, but is kept nowhere.
const AUTH_TOKEN = Buffer.from(`${AUTH_USER}:${AUTH_MARKER}`).toString('base64');

test.describe('milestone 2E web tools keep credentials out of the page state', () => {
  secretModeTests([
    {
      slug: 'basic-auth',
      mode: 'generate',
      fields: { username: AUTH_USER, password: AUTH_MARKER },
      needles: [AUTH_MARKER, AUTH_USER],
      shown: [AUTH_TOKEN],
    },
  ]);

  personalDataTests([
    {
      slug: 'markdown',
      mode: 'to-html',
      // The result shows the emphasis as an element, so the typed asterisks are on no surface but the input.
      fields: { markdown: '*SENTINEL-2E-md-note* and [link](https://example.org/?token=SENTINEL-2E-md-token)' },
      needles: ['*SENTINEL-2E-md-note*', '[link](https://example.org/?token=SENTINEL-2E-md-token)'],
      stored: ['SENTINEL-2E-md-note', 'SENTINEL-2E-md-token'],
    },
    {
      slug: 'qr',
      mode: 'text',
      // The result is a drawing: the text is on no surface but the input.
      fields: { text: 'SENTINEL-2E-qr-text https://example.org/?token=SENTINEL-2E-qr-token' },
      needles: ['SENTINEL-2E-qr-text https://example.org/?token=SENTINEL-2E-qr-token'],
      stored: ['SENTINEL-2E-qr-text', 'SENTINEL-2E-qr-token'],
    },
    {
      // A secret mode. The payload on screen spells the SSID and the password with a backslash before , and ;, so the
      // typed spellings are on no surface but the inputs; the fragments without a separator are stored nowhere either.
      slug: 'qr',
      mode: 'wifi',
      fields: { ssid: 'a,SENTINEL2Essid', password: 'b;SENTINEL2Epw', encryption: 'WPA' },
      needles: ['a,SENTINEL2Essid', 'b;SENTINEL2Epw'],
      stored: ['SENTINEL2Essid', 'SENTINEL2Epw'],
    },
    {
      slug: 'url',
      mode: 'parse',
      // The result shows the host in lower case and the parts separately, never in the typed spelling.
      fields: { url: 'https://SENTINEL-2E-user:SENTINEL-2E-pw@Example.org/?token=SENTINEL-2E-token' },
      needles: ['https://SENTINEL-2E-user:SENTINEL-2E-pw@Example.org/?token=SENTINEL-2E-token'],
      stored: ['SENTINEL-2E-pw', 'SENTINEL-2E-token', 'https://sentinel-2e-user:SENTINEL-2E-pw@example.org'],
    },
    {
      slug: 'safelink',
      mode: 'decode',
      fields: {
        url: 'https://EUR01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.org%2F%3Ftoken%3DSENTINEL-2E-link&data=05',
      },
      needles: [
        'https://EUR01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.org%2F%3Ftoken%3DSENTINEL-2E-link&data=05',
      ],
      stored: ['https://example.org/?token=SENTINEL-2E-link', 'SENTINEL-2E-link'],
    },
    {
      slug: 'containers',
      mode: 'run-to-compose',
      // The Compose file shows the variable as a list item, never the command as typed; `-e` is where pasted commands
      // carry credentials.
      fields: { command: 'docker run -e PASSWORD=SENTINEL-2E-docker-pw nginx:1.27' },
      needles: ['docker run -e PASSWORD=SENTINEL-2E-docker-pw nginx:1.27'],
      stored: ['PASSWORD=SENTINEL-2E-docker-pw', 'SENTINEL-2E-docker-pw'],
    },
  ]);
});

// What the result shows about the signer (the test certificate's name) may be in the result only, and nowhere after a
// reload. The file itself must be on no surface: a 60-character slice of its Base64 (aligned to whole bytes, so it is
// part of the Base64 of the whole file) is looked for everywhere, so storing or linking the file would be caught.
const PDF_EXAMPLE = (registry.getMode('pdf-signature', 'check')?.mode.example as { data: Uint8Array } | undefined)
  ?.data;
const PDF_BASE64_SLICE = Buffer.from(PDF_EXAMPLE ?? new Uint8Array())
  .toString('base64')
  .slice(400, 460);

test.describe('milestone 2F: the PDF signature checker keeps the signer and the file out of the page state', () => {
  test('the needle is a real slice of the example', () => {
    expect(PDF_BASE64_SLICE).toHaveLength(60);
  });

  secretModeTests([
    { slug: 'pdf-signature', mode: 'check', fields: {}, needles: [PDF_BASE64_SLICE], shown: ['Tooly Test Signer'] },
  ]);
});
