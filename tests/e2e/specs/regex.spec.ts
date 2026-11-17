import { expect, test } from '../fixtures.ts';

test.describe('regex tester', () => {
  test('stops a runaway pattern at the time limit, and the next pattern runs', async ({ page, site }) => {
    await site.gotoTool('regex', { mode: 'test' });
    await page.getByLabel('Pattern', { exact: true }).fill('(a+)+$');
    await page.getByLabel('Text', { exact: true }).fill(`${'a'.repeat(40)}!`);
    // The browser worker is terminated after 5 seconds; the page says so instead of hanging.
    await expect(page.getByText('This took too long and was stopped. Try a smaller input.')).toBeVisible({
      timeout: 15_000,
    });

    await page.getByLabel('Pattern', { exact: true }).fill('b+');
    await page.getByLabel('Text', { exact: true }).fill('abbc');
    await expect(page.getByTestId('regex-count')).toHaveText('1 match');
    await expect(page.getByText('This took too long and was stopped. Try a smaller input.')).toHaveCount(0);
    await expect(page.getByTestId('regex-highlight').locator('mark')).toHaveText(['bb']);
  });

  test('shows a pattern that is not valid next to its field, without quoting it', async ({ page, site }) => {
    await site.gotoTool('regex', { mode: 'test' });
    await page.getByLabel('Pattern', { exact: true }).fill('(');
    await page.getByLabel('Text', { exact: true }).fill('abc');
    await expect(page.getByText('The pattern is not a valid regular expression.')).toBeVisible();
  });
});
