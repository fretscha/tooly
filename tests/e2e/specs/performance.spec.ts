import { expect, pasteValue, test, type Page } from '../fixtures.ts';
import { outputText } from '../drivers.ts';

test.setTimeout(90_000);

/** Round trip of an empty evaluate: it can only complete when the page's main thread is free. */
async function roundTripMs(page: Page): Promise<number> {
  const start = Date.now();
  await page.evaluate(() => true);
  return Date.now() - start;
}

/** Every main-thread round trip must stay below this while a conversion or a validation runs in the worker. */
const STALL_LIMIT_MS = 1000;

test.describe('performance guards', () => {
  test('a 300 kB single-line JSON converts and keeps accepting typing while the page stays responsive', async ({
    page,
    site,
  }) => {
    await site.gotoTool('format', { mode: 'convert', from: 'json', to: 'yaml' });
    const items = Array.from({ length: 12_000 }, (_, index) => ({ id: index, name: `item-${String(index)}` }));
    const json = JSON.stringify({ items });
    expect(json.length).toBeGreaterThan(300_000);
    expect(json).not.toContain('\n');

    // Pasted, not typed: locator.fill() hangs for minutes on inputs of this size.
    await pasteValue(page, '#format-input', json);
    const output = page.getByLabel('Output', { exact: true });
    let slowest = 0;
    const sample = async (): Promise<void> => {
      slowest = Math.max(slowest, await roundTripMs(page));
    };
    await expect
      .poll(
        async () => {
          await sample();
          return (await outputText(output)).length > 0;
        },
        { timeout: 30_000, intervals: [50] },
      )
      .toBe(true);
    expect(await outputText(output)).toContain('items:');

    // Typing into the filled field must still work: a space at the end keeps the JSON valid and triggers a new run.
    const input = page.getByLabel('Input', { exact: true });
    // The outdated marker may be on screen for less than one poll, so a MutationObserver records that it appeared.
    await page.evaluate(() => {
      const seen = { stale: false };
      (window as unknown as { __staleSeen: { stale: boolean } }).__staleSeen = seen;
      const check = (): void => {
        if (document.querySelector('[data-stale="true"]')) seen.stale = true;
      };
      new MutationObserver(check).observe(document.body, { subtree: true, attributes: true, childList: true });
    });
    await input.press('Control+End');
    await input.pressSequentially(' ');
    await expect.poll(async () => (await input.inputValue()).length, { intervals: [50] }).toBe(json.length + 1);
    await expect
      .poll(
        async () => {
          await sample();
          return page.locator('[data-stale="true"]').count();
        },
        { timeout: 30_000, intervals: [50] },
      )
      .toBe(0);
    expect(
      await page.evaluate(() => (window as unknown as { __staleSeen: { stale: boolean } }).__staleSeen.stale),
      'the outdated marker appeared after the edit, then cleared',
    ).toBe(true);
    expect(await outputText(output)).toContain('items:');
    expect(slowest, 'longest main-thread stall while converting and typing (ms)').toBeLessThan(STALL_LIMIT_MS);
  });

  test('a huge YAML document hits the 5 s time limit while the page keeps responding', async ({ page, site }) => {
    await site.gotoTool('format', { mode: 'validate' });
    await page.getByLabel('Format', { exact: true }).selectOption('yaml');
    // The duplicate-key check is quadratic: 40 000 keys already ran past the 5 s limit on a fast laptop, and 50 000
    // took about 14 s in Node. 45 000 keys are 135 000 tokens (key, separator, value), 10 % below MAX_YAML_TOKENS
    // (150 000), so a small change to that limit cannot turn this into a test of the token refusal.
    const yaml = Array.from({ length: 45_000 }, (_, index) => `k${String(index)}: 1`).join('\n');
    expect(yaml.length).toBeLessThan(1_000_000);

    await pasteValue(page, '#format-validate-input', yaml);
    const error = page.getByTestId('tool-error');
    let slowest = 0;
    const sample = async (): Promise<void> => {
      slowest = Math.max(slowest, await roundTripMs(page));
    };
    // The wait is on page state, never on elapsed time: the timeout message appears once the worker has been stopped.
    // Sampling continues the whole time.
    await expect
      .poll(
        async () => {
          await sample();
          return error.count();
        },
        { timeout: 30_000, intervals: [50], message: 'the time-limit message appears' },
      )
      .toBe(1);
    await expect(error).toContainText('took too long');
    await expect(page.getByText('values and separators'), 'not the token-limit refusal').toHaveCount(0);
    expect(slowest, 'longest main-thread stall while the worker ran (ms)').toBeLessThan(STALL_LIMIT_MS);
    expect(await roundTripMs(page), 'responsiveness after the limit').toBeLessThan(STALL_LIMIT_MS);
  });
});
