import { expect, test } from '../fixtures.ts';

const TEXT = 'héllo 👋 日本語';
const BIG_INTEGER = '{"id":9223372036854775808}';

test.describe('unicode and big numbers survive', () => {
  test('Codec encodes to the Base64 of the UTF-8 bytes and back', async ({ page, site }) => {
    await site.gotoTool('codec', { mode: 'encode', codec: 'base64' });
    await page.getByLabel('Text', { exact: true }).fill(TEXT);
    const output = page.getByLabel('Output', { exact: true });
    await expect(output).toHaveValue(Buffer.from(TEXT).toString('base64'));

    await page.getByRole('button', { name: 'Swap input and output' }).click();
    await expect(page.getByRole('tab', { selected: true })).toHaveText('Decode');
    await expect(page.getByLabel('Encoded text', { exact: true })).toHaveValue(Buffer.from(TEXT).toString('base64'));
    await expect(output).toHaveValue(TEXT);
  });

  test('Codec decodes Base64 typed by hand', async ({ page, site }) => {
    await site.gotoTool('codec', { mode: 'decode', codec: 'base64' });
    await page.getByLabel('Encoded text', { exact: true }).fill(Buffer.from(TEXT).toString('base64'));
    await expect(page.getByLabel('Output', { exact: true })).toHaveValue(TEXT);
  });

  test('Format keeps every digit of an integer above 2^53', async ({ page, site }) => {
    await site.gotoTool('format', { mode: 'convert', from: 'json', to: 'yaml' });
    await page.getByLabel('Input', { exact: true }).fill(BIG_INTEGER);
    await expect(page.getByLabel('Output', { exact: true })).toHaveValue(/^id: 9223372036854775808\s*$/);
  });
});
