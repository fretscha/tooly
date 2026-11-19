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

  test('a runaway regular expression hits the 5 s time limit while the page keeps responding', async ({
    page,
    site,
  }) => {
    // Backtracking grows with every extra `a`, so no machine finishes this: it can only end at the time limit. (A
    // huge YAML document served for this before the duplicate-key check became linear.)
    await site.gotoTool('regex', { mode: 'test' });
    await page.getByLabel('Pattern', { exact: true }).fill('(a+)+$');
    await page.getByLabel('Text', { exact: true }).fill(`${'a'.repeat(40)}!`);
    const error = page.getByText('This took too long and was stopped. Try a smaller input.');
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
    expect(slowest, 'longest main-thread stall while the worker ran (ms)').toBeLessThan(STALL_LIMIT_MS);
    expect(await roundTripMs(page), 'responsiveness after the limit').toBeLessThan(STALL_LIMIT_MS);
  });

  test('a math expression that never finishes hits the 5 s time limit, and the next expression works', async ({
    page,
    site,
  }) => {
    await site.gotoTool('math', { mode: 'evaluate' });
    const expression = page.getByLabel('Expression', { exact: true });
    // A hundred primality tests of the largest exact number, each over a second: only the limit ends it.
    await expression.fill('f(n) = n > 0 ? isPrime(9007199254740881) + f(n - 1) : 0; f(100)');
    const error = page.getByText('This took too long and was stopped. Try a smaller input.');
    let slowest = 0;
    await expect
      .poll(
        async () => {
          slowest = Math.max(slowest, await roundTripMs(page));
          return error.count();
        },
        { timeout: 30_000, intervals: [50], message: 'the time-limit message appears' },
      )
      // The form shows the message and also announces it in its status region.
      .toBeGreaterThan(0);
    expect(slowest, 'longest main-thread stall while the worker ran (ms)').toBeLessThan(STALL_LIMIT_MS);

    // The stopped worker is replaced on the next run.
    await expression.fill('2 + 3 * sqrt(16)');
    const output = page.getByRole('region', { name: 'Output', exact: true });
    // A result from the new worker; the status region keeps its last announcement, so the message is not checked.
    await expect(output).toContainText('14', { timeout: 30_000 });
  });
});
