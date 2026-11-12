import { expect, pasteValue, test, type Page } from '../fixtures.ts';
import { outputText } from '../drivers.ts';

test.setTimeout(90_000);

/** Round trip of an empty evaluate: it can only complete when the page's main thread is free. */
async function roundTripMs(page: Page): Promise<number> {
  const start = Date.now();
  await page.evaluate(() => true);
  return Date.now() - start;
}

test.describe('performance guards', () => {
  test('a 300 kB single-line JSON converts while the page stays responsive', async ({ page, site }) => {
    await site.gotoTool('format', { mode: 'convert', from: 'json', to: 'yaml' });
    const items = Array.from({ length: 12_000 }, (_, index) => ({ id: index, name: `item-${String(index)}` }));
    const json = JSON.stringify({ items });
    expect(json.length).toBeGreaterThan(300_000);
    expect(json).not.toContain('\n');

    // Pasted, not typed: locator.fill() hangs for minutes on inputs of this size.
    await pasteValue(page, '#format-input', json);
    const output = page.getByLabel('Output', { exact: true });
    let slowest = 0;
    await expect
      .poll(
        async () => {
          slowest = Math.max(slowest, await roundTripMs(page));
          return (await outputText(output)).length > 0;
        },
        { timeout: 30_000, intervals: [50] },
      )
      .toBe(true);
    expect(await outputText(output)).toContain('items:');
    expect(slowest, 'longest main-thread stall while converting (ms)').toBeLessThan(1000);
  });

  test('a 40 000-key YAML document hits the time limit, and the page keeps responding', async ({ page, site }) => {
    await site.gotoTool('format', { mode: 'validate' });
    await page.getByLabel('Format', { exact: true }).selectOption('yaml');
    const yaml = Array.from({ length: 40_000 }, (_, index) => `key${String(index)}: ${String(index)}`).join('\n');

    await pasteValue(page, '#format-validate-input', yaml);
    const started = Date.now();
    // The worker is stopped after 5 s; the message must be on screen shortly after.
    await expect(page.getByTestId('tool-error')).toContainText('took too long', { timeout: 8000 });
    expect(Date.now() - started).toBeLessThan(9000);
    expect(await roundTripMs(page), 'responsiveness after the limit').toBeLessThan(1000);
  });
});
