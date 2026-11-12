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

  // The Scalar bundle vendored for /api/docs contains zod 4's JIT probe, `try { Function('') } catch {}`. The docs
  // policy has no 'unsafe-eval', so every load reports one script-src violation for "eval" (zod then falls back to
  // its non-eval path and nothing breaks). Removing the violation means either allowing 'unsafe-eval' on the docs
  // page or patching the vendored bundle; both are decisions for the maintainers, so the strict test below stays
  // fixme and the test after it pins everything else, including that this is the ONLY violation.
  async function openDocsAndSendEncodeRequest(page: Page): Promise<void> {
    const response = await page.goto('/api/docs');
    const policy = response?.headers()['content-security-policy'] ?? '';
    // The docs page has its own policy: styles may be inline (Scalar injects one), scripts and connections may not.
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");

    await expect(page.getByRole('link', { name: /Encode/ }).first()).toBeVisible({ timeout: 20_000 });
    await page
      .getByRole('link', { name: /Encode/ })
      .first()
      .click();
    await page
      .getByRole('button', { name: /Test Request/ })
      .first()
      .click();
    await page.getByRole('button', { name: /^Send/ }).first().click();
    await expect(page.getByText('200 OK')).toBeVisible();
    await expect(page.getByTestId('response-body-raw')).toContainText('aMOpbGxvIPCfkYs=');
  }

  test('/api/docs renders and sends a test request without any CSP violation', async ({ page }) => {
    test.fixme(true, "Scalar's bundled zod probes eval and the docs CSP forbids it; see the comment above");
    await openDocsAndSendEncodeRequest(page);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
  });

  test('/api/docs renders; its test request stays on this origin; the only violation is the eval probe', async ({
    page,
    requests,
    relax,
  }) => {
    relax.cspViolation('eval', "zod's `Function('')` feature probe inside the vendored Scalar bundle");
    await openDocsAndSendEncodeRequest(page);

    const violations = await page.evaluate(() => window.__cspViolations ?? []);
    expect(violations.map((violation) => violation.blockedURI)).toEqual(['eval']);
    const posts = requests().filter((request) => request.method === 'POST');
    expect(posts.map((request) => request.pathname)).toEqual(['/api/v1/codec/encode']);
    // Same-origin and no-console-error rules of the shared fixture cover everything else the page did.
  });
});
