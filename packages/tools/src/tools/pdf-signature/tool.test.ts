import {
  EXAMPLE_SIGNED_PDF_BASE64,
  MAX_PDF_BYTES as CORE_MAX_PDF_BYTES,
  ToolError,
  type PdfSignatureReport,
} from '@tooly/core';
import * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ModeDef } from '../../contract.ts';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { EXAMPLE_PDF_BASE64 } from './example.ts';
import { checkModeSpec, MAX_PDF_BYTES } from './schema.ts';
import { pdfSignatureTool as tool } from './tool.ts';

function onlyMode(): ModeDef {
  const [first] = tool.modes;
  if (!first) throw new Error('pdf-signature has no mode');
  return first;
}
const mode = onlyMode();

const example = (mode.example as { data: Uint8Array }).data;

async function check(data: Uint8Array) {
  const parsed = v.parse(mode.input, { data });
  const result = await mode.run(parsed, createFixedDeps());
  return v.parse(checkModeSpec.output, result);
}

describe('pdf-signature manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([tool])).not.toThrow();
  });

  it('has one mode, check, that runs in a worker on a file it never stores', () => {
    expect(tool.slug).toBe('pdf-signature');
    expect(tool.category).toBe('validate');
    expect(tool.modes.map((m) => m.id)).toEqual(['check']);
    expect(mode).toMatchObject({ runsOn: 'browser', heavy: true, binary: { input: 'data' }, ui: { run: 'submit' } });
    expect(mode.urlFields).toBeUndefined();
    expect(mode.persistFields).toBeUndefined();
  });

  it('resolves the legacy alias to check', () => {
    expect(createRegistry([tool]).resolveAlias('pdf-signature-checker')?.mode.id).toBe('check');
  });

  it('repeats the core constants a schema may not import', () => {
    expect(MAX_PDF_BYTES).toBe(CORE_MAX_PDF_BYTES);
    expect(EXAMPLE_PDF_BASE64).toBe(EXAMPLE_SIGNED_PDF_BASE64);
    expectTypeOf<v.InferOutput<typeof checkModeSpec.output>>().toEqualTypeOf<PdfSignatureReport>();
  });

  it('finds the example intact, signed by the test signer', async () => {
    const report = await check(example);
    expect(report).toMatchObject({ signatureCount: 1, summary: 'all-intact' });
    expect(report.signatures[0]).toMatchObject({ status: 'intact', signer: 'CN=Tooly Test Signer' });
    expect(report.certificates).toHaveLength(1);
  });

  it('reports a changed byte as a result, not an error', async () => {
    const tampered = example.slice();
    // Byte 20 lies in the first signed range, which starts at 0.
    tampered[20] = (tampered[20] as number) ^ 0x01;
    const report = await check(tampered);
    expect(report.summary).toBe('problems');
    expect(report.signatures[0]?.status).toBe('digest-mismatch');
  });

  it('says intact-then-changed when bytes follow the last signature', async () => {
    const appended = new Uint8Array([...example, ...new TextEncoder().encode('9 0 obj\n<< >>\nendobj\n')]);
    const report = await check(appended);
    expect(report.summary).toBe('intact-then-changed');
    expect(report.signatures[0]).toMatchObject({ status: 'intact', coversWholeFile: false });
  });

  it('says not-all-checked when an entry after an intact signature is one the tool does not check', async () => {
    // A document timestamp appended with its own /ByteRange: listed as unsupported, never as a problem.
    const pad = (n: number): string => String(n).padStart(10, '0');
    const head = (b: number, c: number, d: number): string =>
      `\n<< /Type /Sig /SubFilter /ETSI.RFC3161 /ByteRange [0 ${pad(b)} ${pad(c)} ${pad(d)}] /Contents `;
    const gap = '<3003020105>';
    const tail = ' >>\n';
    const b = example.length + head(0, 0, 0).length;
    const text = head(b, b + gap.length, tail.length) + gap + tail;
    const report = await check(new Uint8Array([...example, ...new TextEncoder().encode(text)]));
    expect(report.signatures.map((s) => [s.status, s.detail])).toEqual([
      ['intact', ''],
      ['unsupported', 'sub-filter'],
    ]);
    expect(report.summary).toBe('not-all-checked');
  });

  it('does not offer eidas as a keyword: the tool checks nothing eIDAS-specific', () => {
    expect(tool.keywords).not.toContain('eidas');
  });

  it('reports a PDF without signatures as a result', async () => {
    const report = await check(new TextEncoder().encode('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n'));
    expect(report).toEqual({ signatureCount: 0, summary: 'no-signatures', signatures: [], certificates: [] });
  });

  it('refuses a file that is not a PDF with not-a-pdf on the data field', async () => {
    const error = await check(new TextEncoder().encode('just some text')).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ToolError);
    expect(error).toMatchObject({ code: 'not-a-pdf', field: 'data' });
  });

  it('bounds the file at MAX_PDF_BYTES in the schema', () => {
    expect(v.safeParse(mode.input, { data: new Uint8Array(MAX_PDF_BYTES) }).success).toBe(true);
    expect(v.safeParse(mode.input, { data: new Uint8Array(MAX_PDF_BYTES + 1) }).success).toBe(false);
  });

  it('rejects input that is not an object', () => {
    expect(v.safeParse(mode.input, 'not an object').success).toBe(false);
  });
});
