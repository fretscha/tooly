import { registry } from '@tooly/tools';
import { expect, test } from '../fixtures.ts';
import { message, modeTitleKey, toolNameKey } from '../support/messages.ts';

const de = (key: string): string => message('de', key);
const en = (key: string): string => message('en', key);

test.describe('internationalisation', () => {
  test('the German home page shows German shell text', async ({ page, site }) => {
    await site.gotoHome('de');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(de('home_title'));
    await expect(page.getByRole('combobox', { name: de('search_label') })).toBeVisible();
    await expect(page.getByText(de('footer_text'), { exact: false })).toBeVisible();
    expect(await page.title()).toContain(de('site_name'));
  });

  test('the switcher goes to English and back, and remembers the choice in a cookie', async ({
    page,
    site,
    context,
  }) => {
    await site.gotoHome('de');
    await page.locator('a[data-locale-switch="en"]').click();
    await expect(page).toHaveURL((url) => url.pathname === site.path('/'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(en('home_title'));
    const english = (await context.cookies()).find((cookie) => cookie.name === 'tooly_locale');
    expect(english?.value).toBe('en');
    expect(english?.path).toBe(`${site.basePath}/`);

    await page.locator('a[data-locale-switch="de"]').click();
    await expect(page).toHaveURL((url) => url.pathname === site.path('/de/'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    const german = (await context.cookies()).find((cookie) => cookie.name === 'tooly_locale');
    expect(german?.value).toBe('de');
  });

  test('the switcher on a tool page keeps the tool', async ({ page, site }) => {
    await site.gotoTool('codec');
    await page.locator('a[data-locale-switch="de"]').click();
    await expect(page).toHaveURL((url) => url.pathname === site.path('/de/codec'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  });

  for (const tool of registry.tools) {
    test(`/de/${tool.slug} shows German names`, async ({ page, site }) => {
      const serverOnly = tool.modes.every((mode) => mode.runsOn === 'server');
      const mounted = !serverOnly || site.kind === 'root';
      await site.gotoTool(tool.slug, {}, { mounted, locale: 'de' });
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(de(toolNameKey(tool.slug)));
      if (mounted && tool.modes.length > 1) {
        for (const mode of tool.modes) {
          // "New secret" of the OTP tool is a button of its generate view, not a tab.
          if (tool.slug === 'otp' && mode.id === 'new-secret') continue;
          await expect(
            page.getByRole('tab', { name: de(modeTitleKey(tool.slug, mode.id)), exact: true }),
          ).toBeVisible();
        }
      }
    });
  }

  test('a validation failure is worded in German next to its field', async ({ page, site }) => {
    await site.gotoTool('id', {}, { locale: 'de' });
    await page.locator('#id-count').fill('5000');
    await page.getByRole('button', { name: de('id_generate'), exact: true }).click();
    await expect(page.locator('#id-count-error')).toHaveText(
      message('de', 'error_rule_value').replace('{expected}', '<=1000'),
    );
  });
});
