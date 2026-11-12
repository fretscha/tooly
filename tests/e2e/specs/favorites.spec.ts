import { expect, test } from '../fixtures.ts';

test.describe('favorites', () => {
  test('a starred tool survives a reload and is listed on the home page', async ({ page, site }) => {
    await site.gotoTool('codec');
    const add = page.getByRole('button', { name: 'Add Codec to favorites' });
    await expect(add).toBeEnabled();
    await add.click();
    await expect(page.getByRole('button', { name: 'Remove Codec from favorites' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await page.reload();
    await expect(page.getByRole('button', { name: 'Remove Codec from favorites' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await site.gotoHome();
    const section = page.getByRole('region', { name: 'Favorites' });
    await expect(section.getByRole('link', { name: 'Codec', exact: true })).toBeVisible();
    await expect(section.getByRole('link')).toHaveCount(1);
  });

  test('unstarring removes it from the home page', async ({ page, site }) => {
    await site.gotoTool('codec');
    await page.getByRole('button', { name: 'Add Codec to favorites' }).click();
    await page.getByRole('button', { name: 'Remove Codec from favorites' }).click();
    await site.gotoHome();
    await expect(page.getByRole('region', { name: 'Favorites' })).toHaveCount(0);
  });

  test('the star is disabled until the page is hydrated, then works', async ({ page, site }) => {
    // Hold every island script back so the server-rendered state can be observed.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/_astro\/.*\.js$/, async (route) => {
      await gate;
      await route.continue();
    });
    try {
      await page.goto(site.path('/codec'), { waitUntil: 'commit' });
      const star = page.getByRole('button', { name: 'Add Codec to favorites' });
      await expect(star).toBeDisabled();
      await expect(star).toHaveAttribute('aria-pressed', 'false');
    } finally {
      release();
    }
    const star = page.getByRole('button', { name: 'Add Codec to favorites' });
    await expect(star).toBeEnabled();
    await star.click();
    await expect(page.getByRole('button', { name: 'Remove Codec from favorites' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('a corrupted stored value does not break the page', async ({ page, site }) => {
    await site.gotoHome();
    await page.evaluate(() => {
      localStorage.setItem('tooly:favorites', '{not json');
    });
    await site.gotoTool('codec');
    // The page works as if nothing was stored, and the next star replaces the bad value.
    const star = page.getByRole('button', { name: 'Add Codec to favorites' });
    await expect(star).toBeEnabled();
    await expect(star).toHaveAttribute('aria-pressed', 'false');
    await star.click();
    await expect(page.getByRole('button', { name: 'Remove Codec from favorites' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('tooly:favorites'))).toBe('["codec"]');
    await site.gotoHome();
    await expect(page.getByRole('region', { name: 'Favorites' }).getByRole('link', { name: 'Codec' })).toBeVisible();
  });
});
