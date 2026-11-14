import { expect, test, type Page } from '../fixtures.ts';

test.describe('HTTP API (API_ENABLED, API_AUTH=none)', () => {
  test('POST /api/v1/codec/encode encodes', async ({ request }) => {
    const response = await request.post('/api/v1/codec/encode', { data: { codec: 'base64', text: 'hi' } });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ text: 'aGk=' });
  });

  test('GET /api/v1/openapi.json is valid JSON describing the encode route', async ({ request }) => {
    const response = await request.get('/api/v1/openapi.json');
    expect(response.status()).toBe(200);
    const document = (await response.json()) as { openapi?: string; paths?: Record<string, unknown> };
    expect(document.openapi).toMatch(/^3\./);
    expect(Object.keys(document.paths ?? {}).some((path) => path.endsWith('/codec/encode'))).toBe(true);
  });

  // Why one violation is expected: the Scalar bundle vendored for /api/docs contains zod 4's feature probe
  // `try { Function('') } catch {}` (JIT detection). The docs policy has no 'unsafe-eval' and the vendored bundle is
  // not patched, so every load reports exactly one script-src violation for "eval"; the probe is caught and zod falls
  // back to its non-eval path, so nothing breaks. The test pins that this is the ONLY violation.
  async function openDocsAndSendEncodeRequest(page: Page): Promise<void> {
    const response = await page.goto('/api/docs');
    const policy = response?.headers()['content-security-policy'] ?? '';
    // The docs page has its own policy: styles may be inline (Scalar injects one), scripts and connections may not.
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");

    // The sidebar opens only the first tool's group, so open the codec group whichever tool sorts first.
    const codecGroup = page.getByRole('button', { name: 'Open Group - Codec' });
    await expect(codecGroup).toBeVisible({ timeout: 20_000 });
    await codecGroup.click();
    await expect(page.getByRole('link', { name: /Encode/ }).first()).toBeVisible();
    await page
      .getByRole('link', { name: /Encode/ })
      .first()
      .click();
    // Every tool's operations are on the page, so the test request is opened from the encode operation.
    const encode = page.locator('[id="api-1/tag/codec/POST/api/v1/codec/encode"]');
    await encode
      .getByRole('button', { name: /Test Request/ })
      .first()
      .click();
    await page.getByRole('button', { name: /^Send/ }).first().click();
    await expect(page.getByText('200 OK')).toBeVisible();
    await expect(page.getByTestId('response-body-raw')).toContainText('aMOpbGxvIPCfkYs=');
  }

  test('/api/docs renders; its test request stays on this origin; the only violation is the eval probe', async ({
    page,
    requests,
    relax,
  }) => {
    relax.nonGetRequests('the docs page sends the example request as a POST to /api/v1/codec/encode');
    relax.cspViolation('eval', "zod's `Function('')` feature probe inside the vendored Scalar bundle");
    await openDocsAndSendEncodeRequest(page);

    const violations = await page.evaluate(() => window.__cspViolations ?? []);
    expect(violations.map((violation) => violation.blockedURI)).toEqual(['eval']);
    const posts = requests().filter((request) => request.method === 'POST');
    expect(posts.map((request) => request.pathname)).toEqual(['/api/v1/codec/encode']);
    // Same-origin and no-console-error rules of the shared fixture cover everything else the page did.
  });
});
