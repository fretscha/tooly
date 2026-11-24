import { registry } from '@tooly/tools';
import { expect, test, type Page } from '../fixtures.ts';
import { message } from '../support/messages.ts';

const mode = registry.getMode('pdf-signature', 'check')?.mode;
const example = (mode?.example as { data: Uint8Array } | undefined)?.data ?? new Uint8Array();

/** Uploads `file` through the form's real file input, starts the check and returns the result region. */
async function check(page: Page, file: Uint8Array, locale: 'en' | 'de' = 'en') {
  await page
    .locator('#tool-root input[type="file"]')
    .setInputFiles({ name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from(file) });
  await page.getByRole('button', { name: message(locale, 'ui_run'), exact: true }).click();
  return page.getByRole('region', { name: message(locale, 'ui_output'), exact: true });
}

test.describe('PDF signature checker', () => {
  test('finds the example intact, signed by the test signer', async ({ page, site }) => {
    await site.gotoTool('pdf-signature');
    const result = await check(page, example);
    await expect(result).toContainText(message('en', 'tool_pdf_signature_value_summary_all_intact'));
    await expect(result.getByRole('table')).toHaveCount(2);
    // Signer and issuer of the signature, subject and issuer of the certificate: the test certificate signs itself.
    await expect(result.getByRole('cell', { name: 'CN=Tooly Test Signer', exact: true })).toHaveCount(4);
    await expect(result.getByRole('cell', { name: 'intact', exact: true })).toBeVisible();
  });

  test('shows digest-mismatch for a copy with one changed byte', async ({ page, site }) => {
    await site.gotoTool('pdf-signature');
    const tampered = example.slice();
    // Byte 20 lies in the first signed range, which starts at 0.
    tampered[20] = (tampered[20] as number) ^ 0x01;
    const result = await check(page, tampered);
    await expect(result.getByRole('cell', { name: 'digest-mismatch', exact: true })).toBeVisible();
    await expect(result).toContainText(message('en', 'tool_pdf_signature_value_summary_problems'));
  });

  test('says the file was extended when bytes follow the last signature', async ({ page, site }) => {
    await site.gotoTool('pdf-signature');
    const extended = new Uint8Array([...example, ...new TextEncoder().encode('9 0 obj\n<< >>\nendobj\n')]);
    const result = await check(page, extended);
    await expect(result).toContainText(message('en', 'tool_pdf_signature_value_summary_intact_then_changed'));
    await expect(result).not.toContainText(message('en', 'tool_pdf_signature_value_summary_all_intact'));
    await expect(result.getByRole('cell', { name: 'intact', exact: true })).toBeVisible();
  });

  test('says not every entry could be checked when an unsupported entry follows an intact one', async ({
    page,
    site,
  }) => {
    await site.gotoTool('pdf-signature');
    // A document timestamp appended with its own /ByteRange: listed as unsupported, never as a problem.
    const pad = (n: number): string => String(n).padStart(10, '0');
    const head = (b: number, c: number, d: number): string =>
      `\n<< /Type /Sig /SubFilter /ETSI.RFC3161 /ByteRange [0 ${pad(b)} ${pad(c)} ${pad(d)}] /Contents `;
    const gap = '<3003020105>';
    const tail = ' >>\n';
    const b = example.length + head(0, 0, 0).length;
    const text = head(b, b + gap.length, tail.length) + gap + tail;
    const result = await check(page, new Uint8Array([...example, ...new TextEncoder().encode(text)]));
    await expect(result).toContainText(message('en', 'tool_pdf_signature_value_summary_not_all_checked'));
    await expect(result).not.toContainText(message('en', 'tool_pdf_signature_value_summary_problems'));
    await expect(result.getByRole('cell', { name: 'intact', exact: true })).toBeVisible();
    await expect(result.getByRole('cell', { name: 'unsupported', exact: true })).toBeVisible();
  });

  test('shows the note on what intact means and what is not checked, in English and German', async ({ page, site }) => {
    for (const locale of ['en', 'de'] as const) {
      await site.gotoTool('pdf-signature', {}, locale === 'de' ? { locale } : {});
      const note = page.locator('[data-tool-note]');
      await expect(note.getByRole('heading', { level: 2 })).toHaveText(message(locale, 'tool_note_heading'));
      const text = message(locale, 'tool_pdf_signature_page_note');
      // Each paragraph's first sentence and every list item are on the page as written.
      for (const line of text.split('\n').filter((entry) => entry.trim() !== '')) {
        const shown = line.startsWith('- ') ? line.slice(2) : (line.split(': ')[0] ?? line);
        await expect(note).toContainText(shown);
      }
    }
  });

  // The rich-text editor owns a `tool_rich_text_note` message with inputs; it must not appear as a page note.
  test('gives the rich-text page no page note', async ({ page, site }) => {
    for (const locale of ['en', 'de'] as const) {
      await site.gotoTool('rich-text', {}, locale === 'de' ? { locale } : {});
      await expect(page.locator('[data-tool-note]')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText('undefined');
    }
  });
});
