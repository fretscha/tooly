import { registry } from '@tooly/tools';
import { expect, pasteValue, test, type Page } from '../fixtures.ts';
import { outputText } from '../drivers.ts';
import { httpErrorLog } from '../support/logs.ts';

test.use({ viewport: { width: 375, height: 700 } });

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, 'document scroll width').toBeLessThanOrEqual(innerWidth);
}

async function expectCopyButtonInViewport(page: Page): Promise<void> {
  const copy = page.getByRole('toolbar', { name: 'Output actions' }).getByRole('button', { name: 'Copy' });
  await expect(copy).toBeVisible();
  const box = await copy.boundingBox();
  const width = await page.evaluate(() => window.innerWidth);
  expect(box, 'the copy button has a box').not.toBeNull();
  expect((box?.x ?? -1) + (box?.width ?? 0), 'the copy button ends inside the viewport').toBeLessThanOrEqual(width);
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
}

const LARGE = 200_000;

test.describe('narrow screens with huge single-line output', () => {
  test('Codec: 200 kB of Base64 on one line', async ({ page, site }) => {
    await site.gotoTool('codec', { mode: 'encode', codec: 'base64' });
    // 150 000 characters encode to exactly 200 000 Base64 characters.
    await pasteValue(page, '#codec-text', 'a'.repeat(150_000));
    const output = page.getByLabel('Output', { exact: true });
    await expect.poll(async () => (await outputText(output)).length, { timeout: 20_000 }).toBe(LARGE);
    await expectCopyButtonInViewport(page);
    await expectNoHorizontalScroll(page);
  });

  test('Format: a 200 kB single-line minified JSON string', async ({ page, site }) => {
    await site.gotoTool('format', { mode: 'convert', from: 'json', to: 'json', indent: '0' });
    await pasteValue(page, '#format-input', `{"a":"${'x'.repeat(LARGE - 8)}"}`);
    const output = page.getByLabel('Output', { exact: true });
    await expect.poll(async () => (await outputText(output)).length, { timeout: 20_000 }).toBe(LARGE);
    await expectCopyButtonInViewport(page);
    await expectNoHorizontalScroll(page);
  });

  test('Diff: a 5,000-character line on each side, in both modes', async ({ page, site }) => {
    await site.gotoTool('diff', { mode: 'text' });
    await pasteValue(page, '#diff-before', `a${'x'.repeat(5000)}`);
    await pasteValue(page, '#diff-after', `b${'x'.repeat(5000)}`);
    await expect(page.getByTestId('change-list')).toBeVisible({ timeout: 20_000 });
    await expectNoHorizontalScroll(page);

    await site.gotoTool('diff', { mode: 'json' });
    await pasteValue(page, '#diff-before', `{"k":"a${'x'.repeat(5000)}"}`);
    await pasteValue(page, '#diff-after', `{"k":"b${'x'.repeat(5000)}"}`);
    await expect(page.getByTestId('json-changes')).toBeVisible({ timeout: 20_000 });
    await expectNoHorizontalScroll(page);
  });
});

test.describe('narrow screens with long hash values', () => {
  test('Hash: the digest of a text (128-character SHA-512) fits and every copy button is reachable', async ({
    page,
    site,
  }) => {
    await site.gotoTool('hash', { mode: 'digest' });
    await page.getByLabel('Text', { exact: true }).fill('abc');
    const sha512 = page.getByRole('button', { name: 'Copy SHA-512' });
    await expect(sha512).toBeVisible({ timeout: 20_000 });
    const width = await page.evaluate(() => window.innerWidth);
    const buttons = page.getByRole('button', { name: /^Copy / });
    expect(await buttons.count(), 'one copy button per digest').toBe(11);
    for (const button of await buttons.all()) {
      await button.scrollIntoViewIfNeeded();
      const box = await button.boundingBox();
      expect(box, 'the copy button has a box').not.toBeNull();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? width) + (box?.width ?? 0), 'the copy button ends inside the viewport').toBeLessThanOrEqual(
        width,
      );
    }
    await expectNoHorizontalScroll(page);
  });
});

test.describe('narrow screens: no sideways scrolling', () => {
  test('home page', async ({ page, site }) => {
    await site.gotoHome();
    await expectNoHorizontalScroll(page);
  });

  for (const tool of registry.tools) {
    test(`${tool.slug} page (${tool.name})`, async ({ page, site }) => {
      const serverOnly = tool.modes.every((mode) => mode.runsOn === 'server');
      await site.gotoTool(tool.slug, {}, { mounted: !serverOnly || site.kind === 'root' });
      await expectNoHorizontalScroll(page);
    });
  }

  test('the not-found page', async ({ page, site, relax, baseURL }) => {
    relax.consoleError(
      httpErrorLog(
        404,
        new URL(site.path('/a-very-long-and-unknown-page-name-that-does-not-exist-anywhere'), baseURL).href,
      ),
      'the browser logs the intentional 404 of the page under test',
    );
    await page.goto(site.path('/a-very-long-and-unknown-page-name-that-does-not-exist-anywhere'));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});
