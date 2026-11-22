import { expect, type Locator, type Page } from '@playwright/test';
import type { ModeDef } from '@tooly/tools/contract';
import { editorReady, richText } from './support/editor.ts';

export interface DriverContext {
  page: Page;
  mode: ModeDef;
  /** The mode's registry example, as written in the manifest. */
  example: Record<string, unknown>;
}

/** Fills the tool UI (already open on the mode) from the example and returns the locator that must show output. */
export type Driver = (context: DriverContext) => Promise<Locator>;

const text = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

/**
 * One driver per tool with a custom UI (formDriver.ts drives the generic form of every other tool). The smoke spec
 * fails when a tool with a custom UI has no entry, so it cannot be added without end-to-end coverage. Labels are
 * English: these specs run against the server's default locale.
 */
export const drivers: Record<string, Driver> = {
  codec: async ({ page, example }) => {
    await page.getByLabel('Encoding', { exact: true }).selectOption(text(example['codec']));
    // The input label is "Text" when encoding and "Encoded text" when decoding.
    await page.getByLabel(/^(Text|Encoded text)$/).fill(text(example['text']));
    return page.getByLabel('Output', { exact: true });
  },

  format: async ({ page, mode, example }) => {
    if (mode.id === 'validate') {
      await page.getByLabel('Format', { exact: true }).selectOption(text(example['format']));
      await page.getByLabel('Input', { exact: true }).fill(text(example['text']));
      return page.getByTestId('validation-result');
    }
    await page.getByLabel('From', { exact: true }).selectOption(text(example['from']));
    await page.getByLabel('To', { exact: true }).selectOption(text(example['to']));
    await page.getByLabel('Indent', { exact: true }).fill(text(example['indent']));
    await page.getByLabel('Input', { exact: true }).fill(text(example['text']));
    return page.getByLabel('Output', { exact: true });
  },

  diff: async ({ page, mode, example }) => {
    await page.getByLabel('Before', { exact: true }).fill(text(example['before']));
    await page.getByLabel('After', { exact: true }).fill(text(example['after']));
    return page.getByTestId(mode.id === 'json' ? 'json-changes' : 'change-list');
  },

  jwt: async ({ page, mode, example }) => {
    if (mode.id === 'decode') {
      await page.getByLabel('Token', { exact: true }).fill(text(example['token']));
      return page.getByRole('region', { name: 'Payload', exact: true });
    }
    if (mode.id === 'verify') {
      await page.getByLabel('Token', { exact: true }).fill(text(example['token']));
      await page.getByLabel('Key or secret', { exact: true }).fill(text(example['key']));
      return page.getByRole('listitem').filter({ hasText: /^Signature (in)?valid$/ });
    }
    await page.getByLabel('Payload (JSON object)', { exact: true }).fill(JSON.stringify(example['payload']));
    await page.getByLabel('Algorithm', { exact: true }).selectOption(text(example['alg']));
    await page.getByLabel('Key or secret', { exact: true }).fill(text(example['key']));
    return page.getByLabel('Signed token', { exact: true });
  },

  id: async ({ page, mode, example }) => {
    if (mode.id === 'inspect') {
      await page.getByLabel('ID', { exact: true }).fill(text(example['id']));
      return page.getByRole('definition').filter({ hasText: /\w/ }).first();
    }
    await page.getByLabel('Kind', { exact: true }).selectOption(text(example['kind']));
    await page.getByLabel('Count', { exact: true }).fill(text(example['count']));
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    return page.getByRole('list', { name: 'Generated IDs' });
  },

  'file-base64': async ({ page, mode, example }) => {
    if (mode.id === 'decode') {
      await page.getByLabel('Base64 or data URI', { exact: true }).fill(text(example['text']));
      return page.getByRole('region', { name: 'Decoded file' });
    }
    const data = example['data'];
    // An example that is not bytes would upload an empty file and still "work"; refuse it instead.
    if (!(data instanceof Uint8Array)) throw new Error('the file-base64 encode example must be a Uint8Array');
    await page.locator('#tool-root input[type="file"]').setInputFiles({
      name: 'example.bin',
      mimeType: text(example['mime']),
      buffer: Buffer.from(data),
    });
    if (example['dataUri'] === true) await page.getByRole('checkbox', { name: /^Output a data URI/ }).check();
    return page.getByLabel('Output', { exact: true });
  },

  otp: async ({ page, mode, example }) => {
    if (mode.id === 'new-secret') {
      // "New secret" is a button of the generate view, not a tab; the new secret then shows its codes.
      await page.getByRole('button', { name: 'New secret', exact: true }).click();
      return page.getByRole('region', { name: 'Current', exact: true });
    }
    await page.getByLabel('Secret', { exact: true }).fill(text(example['secret']));
    if (mode.id === 'verify') {
      await page.getByLabel('Code', { exact: true }).fill(text(example['code']));
      // The example code is a fixed value, so against the real clock it is "Not valid"; any verdict is output.
      return page.getByText(/^(Valid|Not valid)/);
    }
    return page.getByRole('region', { name: 'Current', exact: true });
  },

  regex: async ({ page, mode, example }) => {
    if (mode.id === 'cheat-sheet') return page.getByRole('region', { name: 'Quantifiers', exact: true });
    await page.getByLabel('Pattern', { exact: true }).fill(text(example['pattern']));
    const wanted = Array.isArray(example['flags']) ? example['flags'].map(String) : [];
    for (const flag of ['i', 'm', 's', 'u', 'v', 'y']) {
      await page.getByRole('checkbox', { name: new RegExp(`^${flag}: `) }).setChecked(wanted.includes(flag));
    }
    await page.getByLabel('Text', { exact: true }).fill(text(example['text']));
    return page.getByTestId('regex-count');
  },

  'http-status': async ({ page, example }) => {
    await page.getByLabel('Filter', { exact: true }).fill(text(example['query']));
    // The example query leaves the one teapot code, in the 4xx section.
    return page.getByRole('region', { name: '4xx Client error', exact: true });
  },

  'git-cheat-sheet': ({ page }) => Promise.resolve(page.getByRole('region', { name: 'Branches', exact: true })),

  stopwatch: async ({ page }) => {
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    // Stopping at once could leave 00:00.000: wait for the clock to move, so the held time proves that it ran.
    const timer = page.getByRole('timer');
    await expect(timer).not.toHaveText('00:00.000');
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    return timer;
  },

  keycode: async ({ page }) => {
    const table = page.getByRole('table', { name: 'Last key', exact: true });
    // The listener is added when the page hydrates, so a key pressed too early is lost: press until the page answers.
    await expect(async () => {
      await page.keyboard.press('a');
      await expect(table).toBeVisible({ timeout: 500 });
    }).toPass();
    await expect(table.getByRole('row', { name: /^Key a$/ })).toBeVisible();
    return table;
  },

  emoji: async ({ page }) => {
    // Without this a headless browser refuses the clipboard write, and the page rightly says so.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    // The data is a lazy chunk, so the search box is there before the emoji are.
    await page.getByLabel('Search emoji by name', { exact: true }).fill('rocket');
    await page.getByRole('button', { name: 'rocket', exact: true }).click();
    const status = page.getByTestId('emoji-status');
    await expect(status).toContainText('Copied');
    return status;
  },

  benchmark: async ({ page }) => {
    const names = page.getByLabel('Suite name', { exact: true });
    const values = page.getByLabel('Measured values', { exact: true });
    // A field filled before the page hydrates is reset by it, so fill again until the table answers.
    const first = page.getByTestId('benchmark-table').getByRole('row').nth(1);
    await expect(async () => {
      await names.nth(0).fill('slow');
      await values.nth(0).fill('20 20');
      await names.nth(1).fill('fast');
      await values.nth(1).fill('10, 12; 14');
      await expect(first).toContainText('fast', { timeout: 500 });
    }).toPass();
    await expect(first).toHaveText(/^1\s*fast\s*3\s*12\s*4\s*1x$/);
    return first;
  },

  'rich-text': async ({ page }) => {
    const { editor, source, button } = richText(page);
    // The buttons are enabled once the editor exists, so what is typed before that is not lost.
    await editorReady(page);
    await editor.click();
    await page.keyboard.type('word');
    await page.keyboard.press('ControlOrMeta+A');
    await button('Bold').click();
    await expect(source).toHaveValue('<p><strong>word</strong></p>');
    return source;
  },

  'device-info': ({ page }) => Promise.resolve(page.getByRole('row', { name: /^User agent / })),

  // The shared projects run without a fake camera, where pressing the button would leave a permission prompt open:
  // the driver only checks that the page is ready. specs/camera.spec.ts films with Chromium's fake camera.
  camera: async ({ page }) => {
    const start = page.getByRole('button', { name: 'Start camera', exact: true });
    await expect(start).toBeEnabled();
    return start;
  },

  'dns-lookup': async ({ page, example }) => {
    await page.getByLabel('Host name', { exact: true }).fill(text(example['name']));
    const wanted = Array.isArray(example['types']) ? example['types'].map(String) : [];
    for (const type of ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'CAA', 'SRV', 'PTR']) {
      await page.getByRole('checkbox', { name: type, exact: true }).setChecked(wanted.includes(type));
    }
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
    return page.getByRole('table');
  },
};

/** Text of a form control or any other element, for "non-empty output" checks. */
export async function outputText(locator: Locator): Promise<string> {
  return locator.evaluate((element) =>
    element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement ? element.value : element.textContent,
  );
}
