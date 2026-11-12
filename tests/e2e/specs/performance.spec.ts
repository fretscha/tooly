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
    expect(await outputText(output)).toContain('items:');
    expect(slowest, 'longest main-thread stall while converting and typing (ms)').toBeLessThan(STALL_LIMIT_MS);
  });

  test('a huge YAML document hits the 5 s time limit while the page keeps responding', async ({ page, site }) => {
    await site.gotoTool('format', { mode: 'validate' });
    await page.getByLabel('Format', { exact: true }).selectOption('yaml');
    // The duplicate-key check is quadratic: 40 000 keys already ran past the 5 s limit on a fast laptop, so twice that
    // leaves a wide margin on faster machines. Short keys keep the text under the 1 MB input limit.
    const yaml = Array.from({ length: 80_000 }, (_, index) => `k${String(index)}: 1`).join('\n');
    expect(yaml.length).toBeLessThan(1_000_000);

    await pasteValue(page, '#format-validate-input', yaml);
    const started = Date.now();
    const error = page.getByTestId('tool-error');
    let slowest = 0;
    let appearedAfter = Number.POSITIVE_INFINITY;
    // Sampled while the worker runs, not only afterwards.
    await expect
      .poll(
        async () => {
          slowest = Math.max(slowest, await roundTripMs(page));
          if ((await error.count()) === 0) return false;
          appearedAfter = Date.now() - started;
          return true;
        },
        { timeout: 9000, intervals: [50] },
      )
      .toBe(true);
    await expect(error).toContainText('took too long');
    // Earlier than the cut-off would mean some other failure produced the message.
    expect(appearedAfter, 'ms until the time-limit message').toBeGreaterThanOrEqual(4500);
    expect(slowest, 'longest main-thread stall while the worker ran (ms)').toBeLessThan(STALL_LIMIT_MS);
    expect(await roundTripMs(page), 'responsiveness after the limit').toBeLessThan(STALL_LIMIT_MS);
  });
});
