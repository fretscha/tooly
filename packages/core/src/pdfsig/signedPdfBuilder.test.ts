import { describe, expect, it } from 'vitest';
import { findSignatures } from './byteRange.ts';
import { buildSignedPdf, replaceContents } from './signedPdfBuilder.ts';

describe('buildSignedPdf', () => {
  it('writes one usable signature that covers the whole file', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const sigs = findSignatures(file);
    expect(sigs).toHaveLength(1);
    expect(sigs[0]).toMatchObject({ problem: '', subFilter: 'ETSI.CAdES.detached', coversWholeFile: true });
    expect(sigs[0]?.cms?.[0]).toBe(0x30);
    const text = new TextDecoder('latin1').decode(file);
    expect(text.startsWith('%PDF-1.7\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    // The placeholder holds 8,192 digits by default.
    const ranges = sigs[0]?.ranges;
    expect(ranges && ranges[1][0] - ranges[0][1]).toBe(8194);
  });

  it('points startxref at the xref table', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 2048 });
    const text = new TextDecoder('latin1').decode(file);
    const at = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)?.[1]);
    expect(text.slice(at, at + 5)).toBe('xref\n');
    const sigObject = Number(/\n(\d{10}) 00000 n \ntrailer/.exec(text)?.[1]);
    expect(text.slice(sigObject, sigObject + 8)).toBe('5 0 obj\n');
  });

  it('signs an incremental update over an already signed file', async () => {
    const first = await buildSignedPdf({ algorithm: 'ECDSA-P256', subject: 'First' });
    const both = await buildSignedPdf({ algorithm: 'ECDSA-P256', subject: 'Second' }, first);
    const sigs = findSignatures(both);
    expect(sigs.map((s) => [s.problem, s.coversWholeFile])).toEqual([
      ['', false],
      ['', true],
    ]);
    expect(sigs[0]?.bytesAfter).toBe(both.length - first.length);
    const text = new TextDecoder('latin1').decode(both);
    expect(text).toContain('/Size 7 /Prev ');
  });

  it('refuses a placeholder too small for the CMS', async () => {
    await expect(buildSignedPdf({ algorithm: 'RSA-2048', placeholderHexDigits: 64 })).rejects.toThrow(/hex digits/);
  });

  it('replaces the contents of a signature, padded with zeros or spaces', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 2048 });
    const blob = new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x05]);
    expect(findSignatures(replaceContents(file, 1, blob))[0]?.cms).toEqual(blob);
    const open = new Uint8Array([0x30, 0x80, 0x02, 0x01, 0x05]);
    expect(findSignatures(replaceContents(file, 1, open, ' '))[0]?.cms).toEqual(open);
    expect(() => replaceContents(file, 1, new Uint8Array(1025))).toThrow(/gap holds/);
  });
});
