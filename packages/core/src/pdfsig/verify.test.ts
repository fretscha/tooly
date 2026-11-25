import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { sha1 } from '@noble/hashes/legacy.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeBase64 } from '../base64.ts';
import { seededSource } from '../testSupport.ts';
import { findSignatures } from './byteRange.ts';
import { EXAMPLE_SIGNED_PDF_BASE64 } from './exampleSignedPdf.ts';
import {
  MAX_CERTIFICATES,
  MAX_CMS_BYTES,
  MAX_CMS_NODES,
  MAX_NAME_CHARS,
  MAX_PARSED_CMS_BYTES,
  MAX_SIGNATURES,
} from './limits.ts';
import { buildSignedPdf, replaceContents, type BuildOptions } from './signedPdfBuilder.ts';
import { checkPdfSignatures, type PdfSignatureReport, type SignatureRow } from './verify.ts';

const enc = new TextEncoder();
const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';

const cmsOf = (file: Uint8Array, index = 1): Uint8Array => {
  const cms = findSignatures(file)[index - 1]?.cms;
  if (!cms) throw new Error('no cms');
  return cms;
};

const indexOf = (hay: Uint8Array, needle: Uint8Array): number => {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let k = 0; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;
    return i;
  }
  return -1;
};

const flip = (bytes: Uint8Array, at: number): Uint8Array => {
  const out = bytes.slice();
  out[at] = (out[at] as number) ^ 0x01;
  return out;
};

const parse = (cms: Uint8Array): pkijs.SignedData => {
  const info = new pkijs.ContentInfo({ schema: asn1js.fromBER(cms.slice()).result });
  return new pkijs.SignedData({ schema: info.content });
};

const encode = (signed: pkijs.SignedData): Uint8Array =>
  new Uint8Array(
    new pkijs.ContentInfo({ contentType: OID_SIGNED_DATA, content: signed.toSchema(true) }).toSchema().toBER(),
  );

/** Changes the CMS of the only signature through pkijs and writes it back into the gap. */
const edit = (file: Uint8Array, change: (signed: pkijs.SignedData) => void): Uint8Array => {
  const signed = parse(cmsOf(file));
  change(signed);
  return replaceContents(file, 1, encode(signed));
};

const firstRow = async (file: Uint8Array): Promise<SignatureRow> => {
  const [row] = (await checkPdfSignatures(file)).signatures;
  if (!row) throw new Error('no row');
  return row;
};

describe('checkPdfSignatures', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('intact signatures', () => {
    it.each<[BuildOptions['algorithm'], NonNullable<BuildOptions['digest']>, string]>([
      ['ECDSA-P256', 'SHA-256', 'ECDSA P-256'],
      ['RSA-2048', 'SHA-256', 'RSA PKCS#1 v1.5'],
      ['RSA-PSS-2048', 'SHA-256', 'RSA-PSS'],
      ['ECDSA-P256', 'SHA-384', 'ECDSA P-256'],
      ['ECDSA-P256', 'SHA-512', 'ECDSA P-256'],
    ])('%s with %s', async (algorithm, digest, signatureAlgorithm) => {
      const file = await buildSignedPdf({ algorithm, digest, subject: 'Jane Signer', serial: '0a1b2c' });
      const report = await checkPdfSignatures(file);
      expect(report.signatureCount).toBe(1);
      expect(report.summary).toBe('all-intact');
      expect(report.signatures[0]).toEqual({
        index: 1,
        status: 'intact',
        detail: '',
        subFilter: 'ETSI.CAdES.detached',
        coversWholeFile: true,
        bytesAfter: 0,
        signer: 'CN=Jane Signer',
        issuer: 'CN=Jane Signer',
        serial: '0a1b2c',
        signingTime: '2026-11-23T10:00:00Z',
        validAtSigningTime: 'yes',
        digestAlgorithm: digest,
        signatureAlgorithm,
        weakDigest: false,
        selfSigned: true,
        timestampToken: false,
      });
      expect(report.certificates).toHaveLength(1);
      expect(report.certificates[0]).toMatchObject({
        signature: 1,
        role: 'signer',
        subject: 'CN=Jane Signer',
        issuer: 'CN=Jane Signer',
        serial: '0a1b2c',
        validFrom: '2026-01-01T00:00:00Z',
        validTo: '2036-01-01T00:00:00Z',
      });
      expect(report.certificates[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    });

    it('fingerprints the certificate as embedded', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const der = parse(cmsOf(file)).certificates?.[0] as pkijs.Certificate;
      const raw = new Uint8Array(der.toSchema().toBER());
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
      const hex = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
      expect((await checkPdfSignatures(file)).certificates[0]?.sha256).toBe(hex);
    });

    it('flags SHA-1 as a weak digest and still verifies it', async () => {
      const row = await firstRow(await buildSignedPdf({ algorithm: 'RSA-2048', digest: 'SHA-1' }));
      expect(row).toMatchObject({ status: 'intact', digestAlgorithm: 'SHA-1', weakDigest: true });
    });

    it('accepts adbe.pkcs7.detached', async () => {
      const row = await firstRow(await buildSignedPdf({ algorithm: 'ECDSA-P256', subFilter: 'adbe.pkcs7.detached' }));
      expect(row).toMatchObject({ status: 'intact', subFilter: 'adbe.pkcs7.detached' });
    });

    it('reports bytes appended after the signature as information', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const update = enc.encode('6 0 obj\n<< >>\nendobj\n');
      const appended = new Uint8Array([...file, ...update]);
      const report = await checkPdfSignatures(appended);
      // Intact, but the bytes after the last signature are signed by nobody: the headline must not say all is well.
      expect(report.summary).toBe('intact-then-changed');
      expect(report.signatures[0]).toMatchObject({
        status: 'intact',
        coversWholeFile: false,
        bytesAfter: update.length,
      });
    });

    it('checks two signatures, each with its own signer', async () => {
      const first = await buildSignedPdf({ algorithm: 'ECDSA-P256', subject: 'First Signer', serial: '01' });
      const both = await buildSignedPdf({ algorithm: 'RSA-2048', subject: 'Second Signer', serial: '02' }, first);
      const report = await checkPdfSignatures(both);
      expect(report.summary).toBe('all-intact');
      expect(report.signatures.map((s) => [s.status, s.coversWholeFile, s.signer])).toEqual([
        ['intact', false, 'CN=First Signer'],
        ['intact', true, 'CN=Second Signer'],
      ]);
      expect(report.signatures[0]?.bytesAfter).toBe(both.length - first.length);
      expect(report.certificates.map((c) => [c.signature, c.subject])).toEqual([
        [1, 'CN=First Signer'],
        [2, 'CN=Second Signer'],
      ]);
    });

    it('says intact-then-changed for two intact signatures with bytes appended after the second', async () => {
      const first = await buildSignedPdf({ algorithm: 'ECDSA-P256', subject: 'First Signer', serial: '01' });
      const both = await buildSignedPdf({ algorithm: 'ECDSA-P256', subject: 'Second Signer', serial: '02' }, first);
      const report = await checkPdfSignatures(new Uint8Array([...both, ...enc.encode('7 0 obj\n<< >>\nendobj\n')]));
      expect(report.signatures.map((s) => [s.status, s.coversWholeFile])).toEqual([
        ['intact', false],
        ['intact', false],
      ]);
      expect(report.summary).toBe('intact-then-changed');
    });

    it('lists a CA certificate as other and the signer as not self-signed', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', subject: 'Leaf', issuer: 'Tooly CA' });
      const report = await checkPdfSignatures(file);
      expect(report.signatures[0]).toMatchObject({
        status: 'intact',
        signer: 'CN=Leaf',
        issuer: 'CN=Tooly CA',
        selfSigned: false,
      });
      expect(report.certificates.map((c) => [c.role, c.subject, c.issuer])).toEqual([
        ['signer', 'CN=Leaf', 'CN=Tooly CA'],
        ['other', 'CN=Tooly CA', 'CN=Tooly CA'],
      ]);
    });

    it('notes a signature-time-stamp attribute without changing the status', async () => {
      const row = await firstRow(await buildSignedPdf({ algorithm: 'ECDSA-P256', timestampAttribute: true }));
      expect(row).toMatchObject({ status: 'intact', timestampToken: true });
    });

    it('accepts an indefinite-length CMS followed by zero padding', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const der = cmsOf(file);
      // 30 82 hi lo <content>  ->  30 80 <content> 00 00
      const ber = new Uint8Array([0x30, 0x80, ...der.subarray(4), 0x00, 0x00]);
      expect(der[1]).toBe(0x82);
      const row = await firstRow(replaceContents(file, 1, ber));
      expect(row.status).toBe('intact');
    });

    it('reads at most MAX_CERTIFICATES certificates per signature', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 300_000 });
      const many = edit(file, (signed) => {
        const cert = signed.certificates?.[0] as pkijs.Certificate;
        signed.certificates = Array.from({ length: MAX_CERTIFICATES + 5 }, () => cert);
      });
      const report = await checkPdfSignatures(many);
      expect(report.signatures[0]?.status).toBe('intact');
      expect(report.certificates).toHaveLength(MAX_CERTIFICATES);
    });
  });

  it('gives unsupported, too-complex for a CMS above the parser node limit', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 300_000 });
    const many = edit(file, (signed) => {
      const cert = signed.certificates?.[0] as pkijs.Certificate;
      // Each copy of the builder's certificate is more than 25 nodes.
      signed.certificates = Array.from({ length: Math.ceil(MAX_CMS_NODES / 25) }, () => cert);
    });
    const report = await checkPdfSignatures(many);
    expect(report.signatures[0]).toMatchObject({ status: 'unsupported', detail: 'too-complex', signer: '' });
    expect(report.summary).toBe('not-all-checked');
  });

  describe('changed files', () => {
    it.each([
      ['the first range', () => 20],
      ['the second range', (file: Uint8Array) => file.length - 10],
    ])('a byte flipped in %s gives digest-mismatch', async (_name, where) => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const report = await checkPdfSignatures(flip(file, where(file)));
      expect(report.summary).toBe('problems');
      expect(report.signatures[0]).toMatchObject({
        status: 'digest-mismatch',
        detail: '',
        signer: 'CN=Tooly Test Signer',
      });
    });

    it.each<BuildOptions['algorithm']>(['RSA-2048', 'ECDSA-P256'])(
      'a byte flipped in the %s signature value gives signature-invalid',
      async (algorithm) => {
        const file = await buildSignedPdf({ algorithm });
        const cms = cmsOf(file);
        const value = (parse(cms).signerInfos[0] as pkijs.SignerInfo).signature.valueBlock.valueHexView;
        // The last byte: for ECDSA it sits inside s, so the DER of the signature value stays well-formed.
        const at = indexOf(cms, value) + value.length - 1;
        const row = await firstRow(replaceContents(file, 1, flip(cms, at)));
        expect(row).toMatchObject({ status: 'signature-invalid', detail: '' });
      },
    );

    it('an ECDSA signature with an RSA signer certificate gives signature-invalid', async () => {
      const file = await buildSignedPdf({ algorithm: 'RSA-2048' });
      const row = await firstRow(
        edit(file, (signed) => {
          (signed.signerInfos[0] as pkijs.SignerInfo).signatureAlgorithm = new pkijs.AlgorithmIdentifier({
            algorithmId: '1.2.840.10045.4.3.2',
          });
        }),
      );
      expect(row).toMatchObject({ status: 'signature-invalid', detail: '' });
    });

    it('a byte flipped in the message-digest attribute gives digest-mismatch', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const cms = cmsOf(file);
      const attrs = (parse(cms).signerInfos[0] as pkijs.SignerInfo).signedAttrs?.attributes ?? [];
      const digest = (attrs.find((a) => a.type === '1.2.840.113549.1.9.4')?.values[0] as asn1js.OctetString).valueBlock
        .valueHexView;
      const row = await firstRow(replaceContents(file, 1, flip(cms, indexOf(cms, digest) + 3)));
      expect(row.status).toBe('digest-mismatch');
    });

    it('an update whose /ByteRange claims the appended bytes does not inherit the signature', async () => {
      // The same signature is listed twice; the second entry hashes bytes the signer never signed.
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const ranges = findSignatures(file)[0]?.ranges;
      if (!ranges) throw new Error('no ranges');
      const [b, c] = [ranges[0][1], ranges[1][0]];
      const dict = (d: number): string =>
        `<< /SubFilter /ETSI.CAdES.detached /ByteRange [0 ${String(b)} ${String(c)} ${String(d).padStart(10, '0')}] >>\n`;
      const total = file.length + dict(0).length;
      const forged = new Uint8Array([...file, ...enc.encode(dict(total - c))]);
      const report = await checkPdfSignatures(forged);
      expect(report.signatures.map((s) => s.status)).toEqual(['intact', 'digest-mismatch']);
      expect(report.signatures[0]?.bytesAfter).toBeGreaterThan(0);
      expect(report.signatures[1]?.coversWholeFile).toBe(true);
      expect(report.summary).toBe('problems');
    });
  });

  describe('signer certificate and signing time', () => {
    it('gives no-signer-certificate when the CMS holds no certificate', async () => {
      const row = await firstRow(await buildSignedPdf({ algorithm: 'ECDSA-P256', includeCertificate: false }));
      expect(row).toMatchObject({
        status: 'no-signer-certificate',
        signer: '',
        issuer: '',
        serial: '',
        validAtSigningTime: 'unknown',
        signingTime: '2026-11-23T10:00:00Z',
        digestAlgorithm: 'SHA-256',
        signatureAlgorithm: 'ECDSA',
        selfSigned: false,
      });
    });

    it.each([
      ['before notBefore', new Date('2025-12-31T23:59:59Z'), 'no'],
      ['after notAfter', new Date('2036-01-01T00:00:01Z'), 'no'],
      ['inside the validity', new Date('2030-06-01T12:00:00Z'), 'yes'],
      ['at notBefore', new Date('2026-01-01T00:00:00Z'), 'yes'],
      ['far after, as GeneralizedTime', new Date('2051-01-01T00:00:00Z'), 'no'],
    ])('a signing time %s gives validAtSigningTime %s', async (_name, signingTime, valid) => {
      const row = await firstRow(await buildSignedPdf({ algorithm: 'ECDSA-P256', signingTime }));
      expect(row.validAtSigningTime).toBe(valid);
      expect(row.signingTime).toBe(signingTime.toISOString().replace('.000Z', 'Z'));
      expect(row.status).toBe('intact');
    });

    it('gives unknown without a signing time', async () => {
      const row = await firstRow(await buildSignedPdf({ algorithm: 'ECDSA-P256', signingTime: null }));
      expect(row).toMatchObject({ status: 'intact', signingTime: '', validAtSigningTime: 'unknown' });
    });
  });

  describe('unsupported signatures', () => {
    it.each(['adbe.pkcs7.sha1', 'ETSI.RFC3161', 'adbe.x509.rsa_sha1'])(
      'the sub-filter %j is listed but not verified',
      async (subFilter) => {
        const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', subFilter });
        // Garbage contents prove that nothing was parsed.
        const garbage = replaceContents(file, 1, new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x05]));
        const row = await firstRow(garbage);
        expect(row).toMatchObject({ status: 'unsupported', detail: 'sub-filter', subFilter, signer: '' });
        expect(row.digestAlgorithm).toBe('');
      },
    );

    // A name with a byte outside 0x21-0x7e is read as '', like one hidden by text the reader cannot follow.
    const unreadable = { algorithm: 'ECDSA-P256', subFilter: 'ETSI.CAdES.detached#01' } as const;

    it('checks the CMS of an entry whose sub-filter could not be read, and keeps the sub-filter empty', async () => {
      const row = await firstRow(await buildSignedPdf(unreadable));
      expect(row).toMatchObject({ status: 'intact', subFilter: '', signer: 'CN=Tooly Test Signer' });
    });

    it('still refuses a CMS that is not a detached signature when the sub-filter could not be read', async () => {
      const row = await firstRow(
        edit(await buildSignedPdf(unreadable), (signed) => {
          signed.encapContentInfo.eContent = new asn1js.OctetString({ valueHex: new Uint8Array([1, 2, 3]) });
        }),
      );
      expect(row).toMatchObject({ status: 'unsupported', detail: 'sub-filter', subFilter: '' });
    });

    it('refuses a CMS without signed attributes', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const row = await firstRow(
        edit(file, (signed) => {
          delete (signed.signerInfos[0] as pkijs.SignerInfo).signedAttrs;
        }),
      );
      expect(row).toMatchObject({ status: 'unsupported', detail: 'sub-filter' });
    });

    it('refuses a CMS that carries its content (not detached)', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const row = await firstRow(
        edit(file, (signed) => {
          signed.encapContentInfo.eContent = new asn1js.OctetString({ valueHex: new Uint8Array([1, 2, 3]) });
        }),
      );
      expect(row).toMatchObject({ status: 'unsupported', detail: 'sub-filter' });
    });

    it('names an unknown digest algorithm by its OID', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const row = await firstRow(
        edit(file, (signed) => {
          (signed.signerInfos[0] as pkijs.SignerInfo).digestAlgorithm = new pkijs.AlgorithmIdentifier({
            algorithmId: '1.2.3.4',
          });
        }),
      );
      expect(row).toMatchObject({ status: 'unsupported', detail: 'digest-algorithm', digestAlgorithm: '1.2.3.4' });
    });

    it('names an ECDSA curve WebCrypto lacks by its OID', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const row = await firstRow(
        edit(file, (signed) => {
          const cert = signed.certificates?.[0] as pkijs.Certificate;
          // brainpoolP256r1; the certificate is re-encoded from its fields, not from its original bytes.
          cert.subjectPublicKeyInfo.algorithm.algorithmParams = new asn1js.ObjectIdentifier({
            value: '1.3.36.3.3.2.8.1.1.7',
          });
          cert.tbsView = new Uint8Array(cert.encodeTBS().toBER());
        }),
      );
      expect(row).toMatchObject({
        status: 'unsupported',
        detail: 'signature-algorithm',
        signatureAlgorithm: 'ECDSA 1.3.36.3.3.2.8.1.1.7',
      });
    });

    it('names an unknown signature algorithm by its OID', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const row = await firstRow(
        edit(file, (signed) => {
          (signed.signerInfos[0] as pkijs.SignerInfo).signatureAlgorithm = new pkijs.AlgorithmIdentifier({
            algorithmId: '1.3.101.112',
          });
        }),
      );
      expect(row).toMatchObject({
        status: 'unsupported',
        detail: 'signature-algorithm',
        signatureAlgorithm: '1.3.101.112',
      });
    });
  });

  describe('malformed input', () => {
    it('passes the reader problem bad-range on as the detail', async () => {
      const file = enc.encode('%PDF-1.7\n<< /SubFilter /ETSI.CAdES.detached /ByteRange [0 5 9999999 1] >>\n%%EOF\n');
      const row = await firstRow(file);
      expect(row).toMatchObject({
        status: 'malformed',
        detail: 'bad-range',
        signer: '',
        validAtSigningTime: 'unknown',
      });
    });

    it('passes the reader problem bad-contents on as the detail', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
      const ranges = findSignatures(file)[0]?.ranges;
      if (!ranges) throw new Error('no ranges');
      const literal = file.slice();
      literal[ranges[0][1]] = 0x28;
      expect(await firstRow(literal)).toMatchObject({ status: 'malformed', detail: 'bad-contents' });
    });

    it('gives unsupported, contents-too-large for signature data above the size limit', async () => {
      const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 600_000 });
      const report = await checkPdfSignatures(file);
      expect(report.signatures[0]).toMatchObject({ status: 'unsupported', detail: 'contents-too-large' });
      expect(report.summary).toBe('not-all-checked');
    });

    const nested = (header: number[], count: number): Uint8Array =>
      new Uint8Array(Array.from({ length: count }, () => header).flat());

    const definiteOctets = (depth: number): Uint8Array => {
      let inner = new Uint8Array([0x04, 0x00]);
      for (let i = 0; i < depth; i++) {
        const n = inner.length;
        inner = new Uint8Array([0x04, 0x82, n >> 8, n & 0xff, ...inner]);
      }
      return inner;
    };

    const random = (): Uint8Array => {
      const body = seededSource(7).randomBytes(4000);
      return new Uint8Array([0x30, 0x82, 4000 >> 8, 4000 & 0xff, ...body]);
    };

    it.each<[string, () => Uint8Array | Promise<Uint8Array>, string, ('0' | ' ')?]>([
      ['random bytes', random, 'bad-cms'],
      ['valid DER that is not SignedData', () => new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x05]), 'bad-cms'],
      [
        'a ContentInfo of type data',
        () =>
          new Uint8Array([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01, 0xa0, 0x00]),
        'bad-cms',
      ],
      ['2,000 nested primitive OCTET STRINGs', () => definiteOctets(2_000), 'bad-cms'],
      [
        'an inner length of 84 7f ff ff ff',
        () =>
          new Uint8Array(
            [0x30, 0x11, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02].concat([
              0xa0, 0x84, 0x7f, 0xff, 0xff, 0xff,
            ]),
          ),
        'bad-cms',
      ],
      ['an indefinite length without end', () => new Uint8Array([0x30, 0x80, 0x02, 0x01, 0x05]), 'bad-cms', ' '],
      ['a first tag of 00', () => new Uint8Array([0x00, 0x03, 0x02, 0x01, 0x05]), 'bad-cms'],
      [
        'non-zero bytes after an indefinite-length CMS',
        async () => {
          const der = cmsOf(await buildSignedPdf({ algorithm: 'ECDSA-P256' }));
          return new Uint8Array([0x30, 0x80, ...der.subarray(4), 0x00, 0x00, 0x00, 0x07]);
        },
        'bad-cms',
        ' ',
      ],
      [
        'SignedData with two SignerInfos',
        async () => {
          const signed = parse(cmsOf(await buildSignedPdf({ algorithm: 'ECDSA-P256' })));
          signed.signerInfos.push(signed.signerInfos[0] as pkijs.SignerInfo);
          return encode(signed);
        },
        'signer-count',
      ],
      [
        'SignedData without SignerInfo',
        async () => {
          const signed = parse(cmsOf(await buildSignedPdf({ algorithm: 'ECDSA-P256' })));
          signed.signerInfos = [];
          return encode(signed);
        },
        'signer-count',
      ],
    ])('%s gives malformed, and the next signature is still checked', async (_name, blob, detail, pad = '0') => {
      const hostile = await blob();
      const first = await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 50_000, subject: 'One' });
      const broken = replaceContents(first, 1, hostile, pad);
      const both = await buildSignedPdf({ algorithm: 'ECDSA-P256', subject: 'Two' }, broken);
      const report = await checkPdfSignatures(both);
      expect(report.signatures[0]).toMatchObject({ status: 'malformed', detail, signer: '' });
      expect(report.signatures[1]).toMatchObject({ status: 'intact', signer: 'CN=Two' });
      expect(report.summary).toBe('problems');
    });

    it.each<[string, () => Uint8Array, ('0' | ' ')?]>([
      ['10,000 nested 30 80 headers', () => nested([0x30, 0x80], 10_000), ' '],
      ['10,000 nested 30 80 headers ended by zeros', () => nested([0x30, 0x80], 10_000)],
      ['2,000 nested constructed OCTET STRINGs', () => nested([0x24, 0x80], 2_000)],
    ])('%s is deeper than the parser allows: unsupported, too-complex', async (_name, blob, pad = '0') => {
      const first = await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 50_000, subject: 'One' });
      const both = await buildSignedPdf(
        { algorithm: 'ECDSA-P256', subject: 'Two' },
        replaceContents(first, 1, blob(), pad),
      );
      const report = await checkPdfSignatures(both);
      expect(report.signatures[0]).toMatchObject({ status: 'unsupported', detail: 'too-complex', signer: '' });
      expect(report.signatures[1]).toMatchObject({ status: 'intact', signer: 'CN=Two' });
      expect(report.summary).toBe('not-all-checked');
    });

    it('the reader errors still throw', async () => {
      await expect(checkPdfSignatures(enc.encode('hello'))).rejects.toMatchObject({ code: 'not-a-pdf', field: 'data' });
    });
  });

  it('reports a PDF without signatures', async () => {
    const report = await checkPdfSignatures(enc.encode('%PDF-1.7\n1 0 obj\n<< >>\nendobj\n%%EOF\n'));
    expect(report).toEqual({ signatureCount: 0, summary: 'no-signatures', signatures: [], certificates: [] });
  });

  it('verifies the committed example', async () => {
    const report = await checkPdfSignatures(decodeBase64(EXAMPLE_SIGNED_PDF_BASE64, 'base64'));
    expect(report.summary).toBe('all-intact');
    expect(report.signatures[0]).toMatchObject({
      signer: 'CN=Tooly Test Signer',
      signingTime: '2026-11-23T10:00:00Z',
      validAtSigningTime: 'yes',
      signatureAlgorithm: 'ECDSA P-256',
      digestAlgorithm: 'SHA-256',
      coversWholeFile: true,
      selfSigned: true,
    });
    expect(report.certificates[0]).toMatchObject({
      validFrom: '2026-01-01T00:00:00Z',
      validTo: '2036-01-01T00:00:00Z',
    });
  });

  it('never depends on the clock', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', issuer: 'Tooly CA' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2001-01-01T00:00:00Z'));
    const early = await checkPdfSignatures(file);
    vi.setSystemTime(new Date('2031-01-01T00:00:00Z'));
    const late = await checkPdfSignatures(file);
    expect(late).toEqual(early);
    expect(early.summary).toBe('all-intact');
  });
});

/** A SEQUENCE of `n` NULLs: cheap bytes, many nodes for any parser that reads them. */
const nullSequence = (n: number): Uint8Array<ArrayBuffer> => {
  const len = 2 * n;
  const out = new Uint8Array(5 + len);
  out.set([0x30, 0x83, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff]);
  for (let i = 0; i < n; i++) out.set([0x05, 0x00], 5 + 2 * i);
  return out;
};

/** NULLs decoded by asn1js, from anyone (pkijs included), while `run` is pending: a deterministic work measure. */
async function countNullDecodes(run: () => Promise<unknown>): Promise<number> {
  const proto = asn1js.Null.prototype as { fromBER: (...args: unknown[]) => number };
  const original = proto.fromBER;
  let count = 0;
  proto.fromBER = function (this: unknown, ...args: unknown[]) {
    count++;
    return original.apply(this, args);
  };
  try {
    await run();
  } finally {
    proto.fromBER = original;
  }
  return count;
}

describe('bounded work outside the CMS parse (fix round 1)', () => {
  it('does not parse subject key identifier extensions beyond one primitive', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 100_000 });
    const heavy = edit(file, (signed) => {
      const cert = signed.certificates?.[0] as pkijs.Certificate;
      cert.extensions = [
        new pkijs.Extension({ extnID: '2.5.29.14', critical: false, extnValue: nullSequence(9_000).buffer }),
      ];
      cert.tbsView = new Uint8Array(cert.encodeTBS().toBER());
      signed.certificates = [cert, cert];
      (signed.signerInfos[0] as pkijs.SignerInfo).sid = new asn1js.Primitive({
        idBlock: { tagClass: 3, tagNumber: 0 },
        valueHex: new Uint8Array(20),
      });
    });
    let row: SignatureRow | undefined;
    const nulls = await countNullDecodes(async () => {
      row = await firstRow(heavy);
    });
    expect(row?.status).toBe('no-signer-certificate');
    expect(nulls).toBeLessThan(100);
  });

  it('finds the signer by a subject key identifier extension or by the SHA-1 of its key', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const keyId = (cert: pkijs.Certificate): Uint8Array<ArrayBuffer> =>
      new Uint8Array(sha1(cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView));
    const bySha1 = edit(file, (signed) => {
      const cert = signed.certificates?.[0] as pkijs.Certificate;
      (signed.signerInfos[0] as pkijs.SignerInfo).sid = new asn1js.Primitive({
        idBlock: { tagClass: 3, tagNumber: 0 },
        valueHex: keyId(cert),
      });
    });
    expect(await firstRow(bySha1)).toMatchObject({ status: 'intact', signer: 'CN=Tooly Test Signer' });
    const byExtension = edit(file, (signed) => {
      const cert = signed.certificates?.[0] as pkijs.Certificate;
      const id = new Uint8Array([1, 2, 3, 4]);
      cert.extensions = [
        new pkijs.Extension({
          extnID: '2.5.29.14',
          critical: false,
          extnValue: new asn1js.OctetString({ valueHex: id }).toBER(),
        }),
      ];
      cert.tbsView = new Uint8Array(cert.encodeTBS().toBER());
      (signed.signerInfos[0] as pkijs.SignerInfo).sid = new asn1js.Primitive({
        idBlock: { tagClass: 3, tagNumber: 0 },
        valueHex: id,
      });
    });
    // The certificate was re-encoded, so it no longer verifies with its own key; the CMS signature still does.
    expect(await firstRow(byExtension)).toMatchObject({ status: 'intact', selfSigned: false });
  });

  it('does not parse an ECDSA signature value beyond SEQUENCE { INTEGER, INTEGER }', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 100_000 });
    const heavy = edit(file, (signed) => {
      (signed.signerInfos[0] as pkijs.SignerInfo).signature = new asn1js.OctetString({ valueHex: nullSequence(9_990) });
      const cert = signed.certificates?.[0] as pkijs.Certificate;
      cert.signatureValue = new asn1js.BitString({ valueHex: nullSequence(9_990) });
    });
    let row: SignatureRow | undefined;
    const nulls = await countNullDecodes(async () => {
      row = await firstRow(heavy);
    });
    expect(row).toMatchObject({ status: 'signature-invalid', selfSigned: false });
    expect(nulls).toBeLessThan(100);
  });

  it('refuses an ECDSA signature value with bytes after its SEQUENCE', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const trailing = edit(file, (signed) => {
      const info = signed.signerInfos[0] as pkijs.SignerInfo;
      const value = info.signature.valueBlock.valueHexView;
      info.signature = new asn1js.OctetString({ valueHex: new Uint8Array([...value, 0x05, 0x00]) });
    });
    expect((await firstRow(trailing)).status).toBe('signature-invalid');
  });

  it.each([0, 1])('refuses a non-minimal INTEGER in an ECDSA signature value (integer %i)', async (which) => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const padded = edit(file, (signed) => {
      const info = signed.signerInfos[0] as pkijs.SignerInfo;
      const seq = asn1js.fromBER(info.signature.valueBlock.valueHexView.slice()).result as asn1js.Sequence;
      // One more 00 in front of the minimal encoding: either 00 00 r (r >= 0x80) or 00 r (r < 0x80).
      const ints = seq.valueBlock.value.map((int, k) => {
        const bytes = (int as asn1js.Integer).valueBlock.valueHexView;
        return k === which ? new Uint8Array([0, ...bytes]) : bytes;
      });
      const body = ints.flatMap((b) => [0x02, b.length, ...b]);
      info.signature = new asn1js.OctetString({ valueHex: new Uint8Array([0x30, body.length, ...body]) });
    });
    expect((await firstRow(padded)).status).toBe('signature-invalid');
  });
});

describe('RSA-PSS parameters (fix round 1)', () => {
  it.each<[NonNullable<BuildOptions['signatureDigest']>, boolean]>([
    ['SHA-1', true],
    ['SHA-512', false],
  ])('a PSS hash of %s under a SHA-256 digest is unsupported', async (signatureDigest, weak) => {
    const file = await buildSignedPdf({ algorithm: 'RSA-PSS-2048', digest: 'SHA-256', signatureDigest });
    expect(await firstRow(file)).toMatchObject({
      status: 'unsupported',
      detail: 'signature-algorithm',
      digestAlgorithm: 'SHA-256',
      weakDigest: weak,
    });
  });

  it('a PSS salt length beyond any key size is unsupported', async () => {
    const file = await buildSignedPdf({ algorithm: 'RSA-PSS-2048' });
    const salty = edit(file, (signed) => {
      const info = signed.signerInfos[0] as pkijs.SignerInfo;
      const params = new pkijs.RSASSAPSSParams({ schema: info.signatureAlgorithm.algorithmParams });
      params.saltLength = 100_000;
      info.signatureAlgorithm = new pkijs.AlgorithmIdentifier({
        algorithmId: info.signatureAlgorithm.algorithmId,
        algorithmParams: params.toSchema(),
      });
    });
    expect(await firstRow(salty)).toMatchObject({ status: 'unsupported', detail: 'signature-algorithm' });
  });
});

describe('times (fix round 1)', () => {
  const savedTz = process.env.TZ;
  afterEach(() => {
    if (savedTz === undefined) delete process.env.TZ;
    else process.env.TZ = savedTz;
  });

  it('the time zone of the process changes nothing', async () => {
    const files = await Promise.all([
      buildSignedPdf({ algorithm: 'ECDSA-P256', rawSigningTime: { tag: 0x18, text: '20261123100000Z' } }),
      buildSignedPdf({ algorithm: 'ECDSA-P256', rawSigningTime: { tag: 0x18, text: '20261123100000' } }),
    ]);
    const results: unknown[] = [];
    for (const tz of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
      process.env.TZ = tz;
      // Proves the switch takes effect in this process (vitest runs core tests in forked processes).
      results.push(new Date(2026, 0, 1).getTimezoneOffset());
      for (const file of files) results.push(await checkPdfSignatures(file));
    }
    expect(new Set(results.filter((r) => typeof r === 'number')).size).toBe(3);
    const reports = results.filter((r) => typeof r !== 'number');
    for (const report of reports) expect(report).toEqual(reports[0 + (reports.indexOf(report) % 2)]);
    expect((reports[0] as { signatures: SignatureRow[] }).signatures[0]?.signingTime).toBe('2026-11-23T10:00:00Z');
  });

  it.each<[string, 0x17 | 0x18, string, string]>([
    ['GeneralizedTime with Z', 0x18, '20261123100000Z', '2026-11-23T10:00:00Z'],
    ['UTCTime year 49', 0x17, '491123100000Z', '2049-11-23T10:00:00Z'],
    ['UTCTime year 50', 0x17, '501123100000Z', '1950-11-23T10:00:00Z'],
    ['a leap day', 0x17, '280229100000Z', '2028-02-29T10:00:00Z'],
    ['GeneralizedTime year 0050', 0x18, '00501123100000Z', '0050-11-23T10:00:00Z'],
    ['GeneralizedTime without Z', 0x18, '20261123100000', ''],
    ['GeneralizedTime with an offset', 0x18, '20261123100000+0100', ''],
    ['GeneralizedTime with a fraction', 0x18, '20261123100000.5Z', ''],
    ['UTCTime garbage', 0x17, 'garbage', ''],
    ['UTCTime month 13', 0x17, '261323100000Z', ''],
    ['UTCTime month 00', 0x17, '260023100000Z', ''],
    ['UTCTime 31 November', 0x17, '261131100000Z', ''],
    ['UTCTime 29 February of a common year', 0x17, '270229100000Z', ''],
    ['UTCTime hour 24', 0x17, '261123240000Z', ''],
    ['UTCTime with bytes after Z', 0x17, '261123100000Zjunk', ''],
    ['UTCTime without seconds', 0x17, '2611231000Z', ''],
  ])('a signing time as %s (tag %s, %j) gives %j', async (_name, tag, text, expected) => {
    const row = await firstRow(await buildSignedPdf({ algorithm: 'ECDSA-P256', rawSigningTime: { tag, text } }));
    expect(row.status).toBe('intact');
    expect(row.signingTime).toBe(expected);
    if (expected === '') expect(row.validAtSigningTime).toBe('unknown');
  });

  it('a signer certificate date that does not parse makes the signature malformed', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const cms = cmsOf(file);
    const at = indexOf(cms, enc.encode('260101000000Z'));
    const broken = cms.slice();
    broken.set(enc.encode('261301000000Z'), at);
    expect(await firstRow(replaceContents(file, 1, broken))).toMatchObject({ status: 'malformed', detail: 'bad-cms' });
  });

  it('another certificate date that does not parse is left empty in its row', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', issuer: 'Tooly CA' });
    const cms = cmsOf(file);
    const needle = enc.encode('260101000000Z');
    const first = indexOf(cms, needle);
    // The CA certificate comes second in the set: its notBefore is the second occurrence.
    const second = first + 1 + indexOf(cms.subarray(first + 1), needle);
    const broken = cms.slice();
    broken.set(enc.encode('261301000000Z'), second);
    const report = await checkPdfSignatures(replaceContents(file, 1, broken));
    expect(report.signatures[0]?.status).toBe('intact');
    expect(report.certificates.map((c) => [c.role, c.validFrom])).toEqual([
      ['signer', '2026-01-01T00:00:00Z'],
      ['other', ''],
    ]);
  });
});

describe('literal strings in the signature dictionary (final fix I-1)', () => {
  // Signing software writes /Name, /Reason, /Location and /ContactInfo next to /ByteRange; text outside Latin-1 is
  // UTF-16BE behind FE FF, whose bytes include `<` and `>` (Cyrillic о is 04 3E, м 04 3C, Slovak ľ 01 3E).
  const readable: [string, string][] = [
    ['/Reason (a > b)', 'a > b'],
    ['/Reason (see >> below)', 'see >> below'],
    ['/Reason (x << y)', 'x << y'],
    ['/Name UTF-16BE', '(\u00fe\u00ff\u0004"\u0004>\u0004<)'],
    ['/Reason UTF-16BE', '(\u00fe\u00ff\u0004>\u0004:)'],
    ['/Location UTF-16BE', '(\u00fe\u00ff\u0001>)'],
    ['/Reason with escaped parentheses', '(smile :\\) >> \\( <<)'],
    ['/Reason ending in an escaped backslash', '(C:\\\\ > D:\\\\)'],
  ];
  const entry = (name: string, text: string): string =>
    `${name.split(' ')[0] ?? ''} ${text.startsWith('(') ? text : `(${text})`}`;

  it.each(readable)('%s before /ByteRange is intact with its sub-filter', async (name, text) => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', dictionaryBefore: entry(name, text) });
    const report = await checkPdfSignatures(file);
    expect(report.signatures[0]).toMatchObject({ status: 'intact', subFilter: 'ETSI.CAdES.detached' });
    expect(report.summary).toBe('all-intact');
  });

  it.each(readable)('%s after the contents is intact with its sub-filter', async (name, text) => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256', dictionaryAfter: entry(name, text) });
    const report = await checkPdfSignatures(file);
    expect(report.signatures[0]).toMatchObject({ status: 'intact', subFilter: 'ETSI.CAdES.detached' });
    expect(report.summary).toBe('all-intact');
  });

  it.each([
    ['before', { dictionaryBefore: '/Reason (a ( b >)' }],
    ['after', { dictionaryAfter: '/Reason (a ( b >)' }],
  ])(
    'an unbalanced parenthesis %s /ByteRange hides the sub-filter, and the CMS is still checked',
    async (_n, extra) => {
      const report = await checkPdfSignatures(await buildSignedPdf({ algorithm: 'ECDSA-P256', ...extra }));
      expect(report.signatures[0]).toMatchObject({ status: 'intact', subFilter: '' });
    },
  );
});

/**
 * MAX_SIGNATURES entries that share the gap of one real signature: MAX_SIGNATURES - 1 dictionaries in the signed base
 * repeat the real signature's ranges, so every entry is intact.
 */
async function sharedGap(options: BuildOptions): Promise<Uint8Array> {
  const make = (b: number, c: number, d: number): Promise<Uint8Array> => {
    const p = (n: number): string => String(n).padStart(10, '0');
    const dict = `<< /SubFilter /ETSI.CAdES.detached /ByteRange [0 ${p(b)} ${p(c)} ${p(d)}] >>\n`;
    return buildSignedPdf(options, enc.encode(`%PDF-1.7\n${dict.repeat(MAX_SIGNATURES - 1)}`));
  };
  const draft = await make(0, 0, 0);
  const real = findSignatures(draft).at(-1)?.ranges;
  if (!real) throw new Error('no ranges');
  return make(real[0][1], real[1][0], real[1][1] - real[1][0]);
}

/** Calls of `method` on `proto` while `run` is pending. */
async function countCalls(proto: object, method: string, run: () => Promise<unknown>): Promise<number> {
  const spy = vi.spyOn(proto as Record<string, (...args: unknown[]) => unknown>, method);
  try {
    await run();
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
}

describe('entries that share one gap (final fix I-2)', () => {
  it('parse the CMS once and repeat its rows for each entry', async () => {
    const file = await sharedGap({ algorithm: 'ECDSA-P256', issuer: 'Tooly CA' });
    let report: Awaited<ReturnType<typeof checkPdfSignatures>> | undefined;
    const parses = await countCalls(pkijs.SignedData.prototype, 'fromSchema', async () => {
      report = await checkPdfSignatures(file);
    });
    expect(parses).toBe(1);
    expect(report?.summary).toBe('all-intact');
    expect(report?.signatures).toHaveLength(MAX_SIGNATURES);
    for (const row of report?.signatures ?? [])
      expect(row).toMatchObject({ status: 'intact', signer: 'CN=Tooly Test Signer' });
    expect(report?.certificates).toHaveLength(2 * MAX_SIGNATURES);
    expect(report?.certificates.map((c) => c.signature)).toEqual(
      Array.from({ length: MAX_SIGNATURES }, (_unused, i) => [i + 1, i + 1]).flat(),
    );
    expect(new Set(report?.certificates.map((c) => `${c.role} ${c.subject} ${c.issuer} ${c.sha256}`)).size).toBe(2);
  });

  it('still hash each entry: a shared gap with changed bytes in one entry is no help', async () => {
    const file = await sharedGap({ algorithm: 'ECDSA-P256' });
    const report = await checkPdfSignatures(flip(file, 20));
    expect(report.signatures.map((s) => s.status)).toEqual(Array<string>(MAX_SIGNATURES).fill('digest-mismatch'));
  });

  it('cut a certificate name of 86,000 invisible characters and keep the result small', async () => {
    const subject = '\u0001'.repeat(86_000);
    const file = await sharedGap({ algorithm: 'ECDSA-P256', subject, placeholderHexDigits: 524_288 });
    const report = await checkPdfSignatures(file);
    expect(report.summary).toBe('all-intact');
    for (const row of report.signatures) {
      expect(row.signer.endsWith('…')).toBe(true);
      expect(row.signer.length).toBeLessThanOrEqual(MAX_NAME_CHARS + 1);
    }
    for (const cert of report.certificates) {
      expect(cert.subject.length).toBeLessThanOrEqual(MAX_NAME_CHARS + 1);
      expect(cert.issuer.length).toBeLessThanOrEqual(MAX_NAME_CHARS + 1);
    }
    // The name is in the certificate twice and in the signer identifier once, so the CMS is close to MAX_CMS_BYTES.
    // Four names of about 1 kB per entry; before the bound this file gave 32 MB.
    expect(JSON.stringify(report).length).toBeLessThan(200_000);
  });
});

/** Replaces the signer certificate's public key (and optionally its algorithm) and re-encodes the certificate. */
const withKey = (file: Uint8Array, change: (spki: pkijs.PublicKeyInfo) => void): Uint8Array =>
  edit(file, (signed) => {
    const cert = signed.certificates?.[0] as pkijs.Certificate;
    change(cert.subjectPublicKeyInfo);
    cert.tbsView = new Uint8Array(cert.encodeTBS().toBER());
  });

/** An RSAPublicKey with a modulus of `bits` bits (top and bottom bit set) and the exponent bytes `e`. */
const rsaKey = (bits: number, e: number[]): asn1js.BitString => {
  const n = new Uint8Array(bits / 8 + 1).fill(0xa5);
  n[0] = 0;
  n[1] = 0xc5;
  n[n.length - 1] = 0xa5;
  const key = new asn1js.Sequence({
    value: [new asn1js.Integer({ valueHex: n }), new asn1js.Integer({ valueHex: new Uint8Array(e) })],
  });
  return new asn1js.BitString({ valueHex: key.toBER() });
};

describe('keys the tool cannot check (final fix M-3)', () => {
  // WebCrypto engines differ in the keys they import; the answer may not depend on the engine, so such keys are
  // unsupported everywhere: by the tool's own bounds before WebCrypto sees them, or by WebCrypto refusing them.
  const unsupported = { status: 'unsupported', detail: 'signature-algorithm', signer: 'CN=Tooly Test Signer' };

  it.each<[string, number, number[]]>([
    ['a 512-bit modulus', 512, [1, 0, 1]],
    ['a modulus above 16,384 bits', 16_392, [1, 0, 1]],
    ['an even exponent', 2048, [1, 0, 0]],
    ['the exponent 1', 2048, [1]],
    ['an exponent above 32 bits', 2048, [1, 0, 0, 0, 1]],
  ])('an RSA key with %s is unsupported', async (_name, bits, e) => {
    const file = await buildSignedPdf({ algorithm: 'RSA-2048', placeholderHexDigits: 16_384 });
    const row = await firstRow(
      withKey(file, (spki) => {
        spki.subjectPublicKey = rsaKey(bits, e);
      }),
    );
    expect(row).toMatchObject({ ...unsupported, selfSigned: false });
  });

  it('an RSA key under the RSA-PSS key OID, which WebCrypto does not import, is unsupported', async () => {
    const file = await buildSignedPdf({ algorithm: 'RSA-2048' });
    const row = await firstRow(
      withKey(file, (spki) => {
        spki.algorithm = new pkijs.AlgorithmIdentifier({ algorithmId: '1.2.840.113549.1.1.10' });
      }),
    );
    expect(row).toMatchObject(unsupported);
  });

  it('an EC key with explicit curve parameters is unsupported', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const row = await firstRow(
      withKey(file, (spki) => {
        spki.algorithm.algorithmParams = new asn1js.Sequence({ value: [new asn1js.Integer({ value: 1 })] });
      }),
    );
    expect(row).toMatchObject({ ...unsupported, selfSigned: false });
  });

  it('an EC key as a compressed point is unsupported', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const row = await firstRow(
      withKey(file, (spki) => {
        const point = spki.subjectPublicKey.valueBlock.valueHexView;
        const compressed = new Uint8Array([2 + ((point[64] as number) & 1), ...point.subarray(1, 33)]);
        spki.subjectPublicKey = new asn1js.BitString({ valueHex: compressed });
      }),
    );
    expect(row).toMatchObject(unsupported);
  });

  it('an EC point that WebCrypto refuses to import is unsupported, with the signer kept', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const row = await firstRow(
      withKey(file, (spki) => {
        // Not on the curve: x and y are both 1.
        const point = new Uint8Array(65);
        point.set([4], 0);
        point[32] = 1;
        point[64] = 1;
        spki.subjectPublicKey = new asn1js.BitString({ valueHex: point });
      }),
    );
    expect(row).toMatchObject({ ...unsupported, selfSigned: false });
  });

  it('a key that fits is still checked: a changed signature value is signature-invalid', async () => {
    const file = await buildSignedPdf({ algorithm: 'RSA-2048' });
    const row = await firstRow(
      edit(file, (signed) => {
        const info = signed.signerInfos[0] as pkijs.SignerInfo;
        const value = info.signature.valueBlock.valueHexView.slice();
        value[10] = (value[10] as number) ^ 1;
        info.signature = new asn1js.OctetString({ valueHex: value });
      }),
    );
    expect(row).toMatchObject({ status: 'signature-invalid', detail: '' });
  });
});

describe('summary (final fix I-3)', () => {
  const intact = (subject: string, base?: Uint8Array): Promise<Uint8Array> =>
    buildSignedPdf({ algorithm: 'ECDSA-P256', subject }, base);
  // A document timestamp: listed, not checked.
  const timestamp = (base: Uint8Array): Promise<Uint8Array> =>
    buildSignedPdf({ algorithm: 'ECDSA-P256', subject: 'TSA', subFilter: 'ETSI.RFC3161' }, base);

  it('is not-all-checked for an intact signature followed by a document timestamp', async () => {
    const report = await checkPdfSignatures(await timestamp(await intact('Signer')));
    expect(report.signatures.map((s) => [s.status, s.detail])).toEqual([
      ['intact', ''],
      ['unsupported', 'sub-filter'],
    ]);
    expect(report.summary).toBe('not-all-checked');
  });

  it('is not-all-checked when no entry could be checked', async () => {
    const report = await checkPdfSignatures(await buildSignedPdf({ algorithm: 'ECDSA-P256', subFilter: 'x.y' }));
    expect(report.summary).toBe('not-all-checked');
  });

  it('is problems when an entry failed, whatever else could not be checked', async () => {
    const both = await timestamp(await intact('Signer'));
    const report = await checkPdfSignatures(flip(both, 20));
    expect(report.signatures.map((s) => s.status)).toEqual(['digest-mismatch', 'unsupported']);
    expect(report.summary).toBe('problems');
  });

  it.each([
    ['digest-mismatch', (f: Uint8Array) => flip(f, 20)],
    ['malformed', (f: Uint8Array) => replaceContents(f, 1, new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x05]))],
  ])('is problems for %s next to an unsupported entry', async (status, spoil) => {
    const one = spoil(await buildSignedPdf({ algorithm: 'ECDSA-P256', placeholderHexDigits: 8192 }));
    const report = await checkPdfSignatures(await timestamp(one));
    expect(report.signatures[0]?.status).toBe(status);
    expect(report.summary).toBe('problems');
  });
});

describe('serial numbers (fix round 1)', () => {
  it.each(['ff01', '00ff01', '01'])('writes the INTEGER content %s exactly as encoded', async (serial) => {
    const row = await firstRow(await buildSignedPdf({ algorithm: 'ECDSA-P256', serial }));
    expect(row).toMatchObject({ status: 'intact', serial });
  });
});

const longOid = (arcs: number): string => `1.2.${'3.'.repeat(arcs - 1)}3`;

/** MAX_SIGNATURES entries that share one gap whose CMS `change` rewrites. */
async function hostileShared(change: (signed: pkijs.SignedData) => void, subject?: string): Promise<Uint8Array> {
  const named = subject === undefined ? {} : { subject };
  const file = await sharedGap({ algorithm: 'ECDSA-P256', placeholderHexDigits: 524_288, ...named });
  const signed = parse(cmsOf(file, MAX_SIGNATURES));
  change(signed);
  return replaceContents(file, MAX_SIGNATURES, encode(signed));
}

/** Every string anywhere in `value`, with its path. */
function strings(value: unknown, path = '$'): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${String(i)}]`));
  if (typeof value === 'object' && value !== null)
    return Object.entries(value).flatMap(([k, v]) => strings(v, `${path}.${k}`));
  return [];
}

// A signer certificate with a 100,000-byte serial, found by its key identifier (so the serial is in the CMS once), a
// name of 20,000 control characters, and digest and signature algorithm OIDs of 40,000 arcs each.
const serialAndAlgorithms = (): Promise<Uint8Array> =>
  hostileShared((signed) => {
    const cert = signed.certificates?.[0] as pkijs.Certificate;
    cert.serialNumber = new asn1js.Integer({ valueHex: new Uint8Array(100_000).fill(0x5a) });
    cert.tbsView = new Uint8Array(cert.encodeTBS().toBER());
    const info = signed.signerInfos[0] as pkijs.SignerInfo;
    info.sid = new asn1js.Primitive({
      idBlock: { tagClass: 3, tagNumber: 0 },
      valueHex: new Uint8Array(sha1(cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView)),
    });
    info.digestAlgorithm = new pkijs.AlgorithmIdentifier({ algorithmId: longOid(40_000) });
    info.signatureAlgorithm = new pkijs.AlgorithmIdentifier({ algorithmId: longOid(40_000) });
  }, '\u0001'.repeat(20_000));

// An ECDSA signer whose key names a curve by an OID of 100,000 arcs, and whose subject holds an attribute whose type is
// an OID of 50,000 arcs.
const curveAndNameType = (): Promise<Uint8Array> =>
  hostileShared((signed) => {
    const cert = signed.certificates?.[0] as pkijs.Certificate;
    cert.subjectPublicKeyInfo.algorithm.algorithmParams = new asn1js.ObjectIdentifier({ value: longOid(100_000) });
    // A fresh name: pkijs writes a parsed name back from its original bytes, so pushing onto it would change nothing.
    // The written name starts with the CN and is cut at the long type.
    cert.subject = new pkijs.RelativeDistinguishedNames({
      typesAndValues: [
        new pkijs.AttributeTypeAndValue({
          type: '2.5.4.3',
          value: new asn1js.Utf8String({ value: 'Tooly Test Signer' }),
        }),
        new pkijs.AttributeTypeAndValue({ type: longOid(50_000), value: new asn1js.Utf8String({ value: 'x' }) }),
      ],
    });
    cert.tbsView = new Uint8Array(cert.encodeTBS().toBER());
  });

describe('every string the report writes from the file is bounded (follow-up N-1)', () => {
  it.each([
    ['a long serial and long algorithm OIDs', serialAndAlgorithms],
    ['a long curve OID and a long attribute type', curveAndNameType],
  ])('%s: no string exceeds MAX_NAME_CHARS + 1', async (_name, build) => {
    const report = await checkPdfSignatures(await build());
    expect(report.signatures).toHaveLength(MAX_SIGNATURES);
    expect(report.certificates).toHaveLength(MAX_SIGNATURES);
    expect(report.signatures.every((s) => s.status === 'unsupported')).toBe(true);
    const long = strings(report).filter(([, text]) => text.length > MAX_NAME_CHARS + 1);
    expect(long.map(([path, text]) => `${path}: ${String(text.length)}`)).toEqual([]);
  });

  it('cuts the serial and the OID labels with …', async () => {
    const [row] = (await checkPdfSignatures(await serialAndAlgorithms())).signatures;
    expect(row).toMatchObject({ detail: 'digest-algorithm', serial: `${'5a'.repeat(MAX_NAME_CHARS / 2)}…` });
    for (const label of [row?.digestAlgorithm, row?.signatureAlgorithm]) {
      expect(label?.endsWith('…')).toBe(true);
      expect(label?.slice(0, -1)).toMatch(/^1\.2(\.3)+$/);
    }
    const [curve] = (await checkPdfSignatures(await curveAndNameType())).signatures;
    expect(curve?.detail).toBe('signature-algorithm');
    expect(curve?.signatureAlgorithm.startsWith('ECDSA 1.2.3.3.')).toBe(true);
    expect(curve?.signatureAlgorithm.endsWith('…')).toBe(true);
    // The long attribute type does not fit after the CN, so the name ends there, cut.
    expect(curve?.signer).toBe('CN=Tooly Test Signer…');
  });

  it('keeps the result of 25 entries that share such a CMS small', async () => {
    const report = await checkPdfSignatures(await serialAndAlgorithms());
    // Per entry about 6 kB of signature row and 4 kB of certificate row (JSON doubles every backslash of the \01
    // escapes), 253 kB in all; before the bound the serial alone gave 2 × 200 kB per entry, 10 MB in all.
    expect(JSON.stringify(report).length).toBeLessThan(300_000);
  });
});

/** Adds `extra` after the last field of the SignedData (after signerInfos): it sits in the unsigned gap. */
const withTrailing = (file: Uint8Array, extra: asn1js.BaseBlock): Uint8Array => {
  const info = asn1js.fromBER(cmsOf(file).slice()).result;
  if (!(info instanceof asn1js.Sequence)) throw new Error('no ContentInfo');
  const [type, wrapper] = info.valueBlock.value;
  const signedData = wrapper instanceof asn1js.Constructed ? wrapper.valueBlock.value[0] : undefined;
  if (!type || !(signedData instanceof asn1js.Sequence)) throw new Error('no SignedData');
  const grown = new asn1js.Sequence({ value: [...signedData.valueBlock.value, extra] });
  const out = new asn1js.Sequence({
    value: [type, new asn1js.Constructed({ idBlock: { tagClass: 3, tagNumber: 0 }, value: [grown] })],
  });
  return replaceContents(file, 1, new Uint8Array(out.toBER()));
};

const oidSeq = (oid: string): asn1js.Sequence =>
  new asn1js.Sequence({ value: [new asn1js.ObjectIdentifier({ value: oid })] });

describe('algorithm labels are read as pkijs reads the SignerInfo (round 2, R-1)', () => {
  it.each([
    ['SET', () => new asn1js.Set({ value: [new asn1js.Null()] })],
    ['[2]', () => new asn1js.Constructed({ idBlock: { tagClass: 3, tagNumber: 2 }, value: [new asn1js.Null()] })],
  ])('a trailing %s after signerInfos leaves an intact signature intact', async (_name, extra) => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    expect(await firstRow(withTrailing(file, extra()))).toMatchObject({ status: 'intact', detail: '' });
  });

  it('labels unknown algorithms by the OIDs that were checked, not by a trailing look-alike', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const unknown = edit(file, (signed) => {
      const info = signed.signerInfos[0] as pkijs.SignerInfo;
      info.digestAlgorithm = new pkijs.AlgorithmIdentifier({ algorithmId: '1.2.3.4' });
      info.signatureAlgorithm = new pkijs.AlgorithmIdentifier({ algorithmId: '1.2.3.5' });
    });
    const decoy = new asn1js.Set({
      value: [
        new asn1js.Sequence({
          value: [new asn1js.Integer({ value: 1 }), oidSeq('2.9.9'), oidSeq('2.8.8'), new asn1js.OctetString()],
        }),
      ],
    });
    expect(await firstRow(withTrailing(unknown, decoy))).toMatchObject({
      status: 'unsupported',
      detail: 'digest-algorithm',
      digestAlgorithm: '1.2.3.4',
      signatureAlgorithm: '1.2.3.5',
    });
  });

  it('labels an unknown signature algorithm after signed attributes and with a key identifier sid', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const row = await firstRow(
      edit(file, (signed) => {
        const info = signed.signerInfos[0] as pkijs.SignerInfo;
        const cert = signed.certificates?.[0] as pkijs.Certificate;
        info.sid = new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 0 },
          valueHex: new Uint8Array(sha1(cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView)),
        });
        info.signatureAlgorithm = new pkijs.AlgorithmIdentifier({ algorithmId: '1.2.3.5' });
      }),
    );
    expect(row).toMatchObject({ status: 'unsupported', detail: 'signature-algorithm', signatureAlgorithm: '1.2.3.5' });
  });
});

describe('an EC key whose curve OID is empty (round 2, R-4)', () => {
  it('is labelled ECDSA without a trailing space', async () => {
    const file = await buildSignedPdf({ algorithm: 'ECDSA-P256' });
    const row = await firstRow(
      edit(file, (signed) => {
        const cert = signed.certificates?.[0] as pkijs.Certificate;
        cert.subjectPublicKeyInfo.algorithm.algorithmParams = asn1js.fromBER(new Uint8Array([0x06, 0x00])).result;
        cert.tbsView = new Uint8Array(cert.encodeTBS().toBER());
      }),
    );
    expect(row).toMatchObject({ status: 'unsupported', detail: 'signature-algorithm', signatureAlgorithm: 'ECDSA' });
  });
});

/** The CMS with an unsigned attribute of `filler` bytes: unsigned, so the signature stays intact. */
function withFiller(cms: Uint8Array, filler: number): Uint8Array {
  const signed = parse(cms);
  (signed.signerInfos[0] as pkijs.SignerInfo).unsignedAttrs = new pkijs.SignedAndUnsignedAttributes({
    type: 1,
    attributes: [
      new pkijs.Attribute({ type: '1.2.3.99', values: [new asn1js.OctetString({ valueHex: new Uint8Array(filler) })] }),
    ],
  });
  return encode(signed);
}

/** The CMS padded by its unsigned attribute to exactly `length` bytes. */
function toLength(cms: Uint8Array, length: number): Uint8Array {
  let filler = length - cms.length;
  for (let tries = 0; tries < 8; tries++) {
    const out = withFiller(cms, filler);
    if (out.length === length) return out;
    filler += length - out.length;
  }
  throw new Error('no filler gives that length');
}

/** 30 82 hi lo <content>  ->  30 80 <content> 00 00 */
function indefinite(der: Uint8Array): Uint8Array {
  if (der[1] !== 0x82) throw new Error('not a two-byte length');
  return new Uint8Array([0x30, 0x80, ...der.subarray(4), 0x00, 0x00]);
}

interface Link {
  /** Unsigned attribute bytes. */
  filler?: number;
  /** Exact blob length. */
  length?: number;
  /** Written in indefinite-length form; the rest of the gap is zero padding. */
  indefinite?: boolean;
  /** Hex digits of the gap (default: room for the blob). */
  digits?: number;
}

/**
 * One signature per link, each an incremental update over the ones before, so each has a gap of its own and every one
 * is intact. RSA, so that a blob's length does not vary with the signature value.
 */
async function chain(links: readonly Link[]): Promise<Uint8Array> {
  let file: Uint8Array | undefined;
  for (const [k, link] of links.entries()) {
    const room = link.digits ?? Math.min(2 * MAX_CMS_BYTES, 2 * Math.max(link.filler ?? 0, link.length ?? 0) + 8192);
    file = await buildSignedPdf({ algorithm: 'RSA-2048', placeholderHexDigits: room }, file);
    let cms = cmsOf(file, k + 1);
    if (link.filler !== undefined) cms = withFiller(cms, link.filler);
    if (link.length !== undefined) cms = toLength(cms, link.length);
    if (link.indefinite) cms = indefinite(cms);
    file = replaceContents(file, k + 1, cms);
  }
  if (!file) throw new Error('no links');
  return file;
}

const blobLengths = (file: Uint8Array): number[] => findSignatures(file).map((s) => s.cms?.length ?? 0);
const statuses = (report: PdfSignatureReport): string[] =>
  report.signatures.map((s) => (s.detail ? `${s.status}/${s.detail}` : s.status));
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/** The report, and how many CMS blobs pkijs was given. */
async function checkCounting(file: Uint8Array): Promise<{ report: PdfSignatureReport; parses: number }> {
  let report: PdfSignatureReport | undefined;
  const parses = await countCalls(pkijs.SignedData.prototype, 'fromSchema', async () => {
    report = await checkPdfSignatures(file);
  });
  if (!report) throw new Error('no report');
  return { report, parses };
}

const BIG = 240_000;
const SKIPPED = 'unsupported/too-complex';

describe('a budget on the signature data parsed per call (round 3: strict fit)', () => {
  it('skips the gaps that do not fit and still checks a small whole-file signature after them', async () => {
    const file = await chain([...Array<Link>(5).fill({ filler: BIG }), {}]);
    const sizes = blobLengths(file);
    expect(sum(sizes.slice(0, 4))).toBeLessThanOrEqual(MAX_PARSED_CMS_BYTES);
    expect(sum(sizes.slice(0, 5))).toBeGreaterThan(MAX_PARSED_CMS_BYTES);
    const { report, parses } = await checkCounting(file);
    expect(statuses(report)).toEqual(['intact', 'intact', 'intact', 'intact', SKIPPED, 'intact']);
    expect(report.signatures[5]?.coversWholeFile).toBe(true);
    expect(report.summary).toBe('not-all-checked');
    expect(parses).toBe(5);
  });

  it('charges nothing for a gap that does not fit: two small signatures after it are both checked', async () => {
    const file = await chain([...Array<Link>(5).fill({ filler: BIG }), {}, {}]);
    const { report, parses } = await checkCounting(file);
    expect(statuses(report)).toEqual(['intact', 'intact', 'intact', 'intact', SKIPPED, 'intact', 'intact']);
    expect(parses).toBe(6);
  });

  it('always parses the first gap, even at MAX_CMS_BYTES', async () => {
    // The invariant that makes "the first gap is always parsed" safe: one blob always fits in the budget.
    expect(MAX_CMS_BYTES).toBeLessThanOrEqual(MAX_PARSED_CMS_BYTES);
    const file = await chain([{ length: MAX_CMS_BYTES }]);
    expect(blobLengths(file)).toEqual([MAX_CMS_BYTES]);
    expect(statuses(await checkPdfSignatures(file))).toEqual(['intact']);
  });

  it.each([
    [0, 'intact'],
    [1, SKIPPED],
  ])('parses gaps whose total is the budget plus %i only when it fits', async (over, last) => {
    const head = await chain(Array<Link>(4).fill({ filler: 200_000 }));
    const rest = MAX_PARSED_CMS_BYTES - sum(blobLengths(head)) + over;
    expect(rest).toBeLessThanOrEqual(MAX_CMS_BYTES);
    const file = await chain([...Array<Link>(4).fill({ filler: 200_000 }), { length: rest }]);
    expect(sum(blobLengths(file))).toBe(MAX_PARSED_CMS_BYTES + over);
    expect(statuses(await checkPdfSignatures(file))).toEqual(['intact', 'intact', 'intact', 'intact', last]);
  });

  it('reports a changed small signature after large intact ones as a problem', async () => {
    const file = await chain([...Array<Link>(5).fill({ filler: BIG }), {}]);
    // The last byte before %%EOF: signed only by the last signature.
    const report = await checkPdfSignatures(flip(file, file.length - 7));
    expect(statuses(report)).toEqual(['intact', 'intact', 'intact', 'intact', SKIPPED, 'digest-mismatch']);
    expect(report.summary).toBe('problems');
  });

  it('charges what the parse read, not the zero padding behind an indefinite-length blob', async () => {
    const digits = 400_000;
    const file = await chain(Array<Link>(8).fill({ indefinite: true, digits }));
    const sizes = blobLengths(file);
    // Each blob is the whole padded gap; charged by that, the sixth would not fit.
    expect(sizes.every((size) => size === digits / 2)).toBe(true);
    expect(sum(sizes)).toBeGreaterThan(MAX_PARSED_CMS_BYTES);
    const { report, parses } = await checkCounting(file);
    expect(statuses(report)).toEqual(Array<string>(8).fill('intact'));
    expect(parses).toBe(8);
  });

  it('counts a blob that MAX_SIGNATURES entries share once', async () => {
    const file = await hostileShared((signed) => {
      (signed.signerInfos[0] as pkijs.SignerInfo).unsignedAttrs = new pkijs.SignedAndUnsignedAttributes({
        type: 1,
        attributes: [
          new pkijs.Attribute({
            type: '1.2.3.99',
            values: [new asn1js.OctetString({ valueHex: new Uint8Array(240_000) })],
          }),
        ],
      });
    });
    expect(MAX_SIGNATURES * 240_000).toBeGreaterThan(MAX_PARSED_CMS_BYTES);
    const report = await checkPdfSignatures(file);
    expect(report.signatures.map((s) => s.status)).toEqual(Array<string>(MAX_SIGNATURES).fill('intact'));
    expect(report.summary).toBe('all-intact');
  });
});

/** Calls of `proto.fromBER` (an asn1js block or value block), from anyone, while `run` is pending. */
async function countDecodes(proto: object, run: () => Promise<unknown>): Promise<number> {
  return countCalls(proto, 'fromBER', run);
}

const NULL_DECODER = Object.getPrototypeOf(new asn1js.Null()) as object;
const INTEGER_VALUE_DECODER = Object.getPrototypeOf(new asn1js.Integer().valueBlock) as object;

/** The decodes of `proto` in a check of `file`. */
async function decodesIn(proto: object, file: Uint8Array): Promise<{ count: number; report: PdfSignatureReport }> {
  let report: PdfSignatureReport | undefined;
  const count = await countDecodes(proto, async () => {
    report = await checkPdfSignatures(file);
  });
  if (!report) throw new Error('no report');
  return { count, report };
}

// An ECDSA signature value that is SEQUENCE { NULL, NULL }: decoded by the signature-value parse only (the CMS parse
// does not look inside OCTET STRINGs), and not SEQUENCE { INTEGER, INTEGER }, so the signature cannot verify.
const nullPairSignature = (signed: pkijs.SignedData): void => {
  (signed.signerInfos[0] as pkijs.SignerInfo).signature = new asn1js.OctetString({
    valueHex: new asn1js.Sequence({ value: [new asn1js.Null(), new asn1js.Null()] }).toBER(),
  });
};

describe('per-entry work after the digest is parsed once per gap (round 4, I-1)', () => {
  it('decodes a shared ECDSA signature value once, not once per entry', async () => {
    const single = edit(await buildSignedPdf({ algorithm: 'ECDSA-P256' }), nullPairSignature);
    const shared = await hostileShared(nullPairSignature);
    const one = await decodesIn(NULL_DECODER, single);
    const many = await decodesIn(NULL_DECODER, shared);
    expect(one.report.signatures.map((s) => s.status)).toEqual(['signature-invalid']);
    expect(many.report.signatures.map((s) => s.status)).toEqual(
      Array<string>(MAX_SIGNATURES).fill('signature-invalid'),
    );
    expect(many.count).toBe(one.count);
  });

  it('gives signature-invalid for every entry sharing a signature value that is one long OID', async () => {
    const report = await checkPdfSignatures(
      await hostileShared((signed) => {
        (signed.signerInfos[0] as pkijs.SignerInfo).signature = new asn1js.OctetString({
          valueHex: new asn1js.Sequence({ value: [new asn1js.ObjectIdentifier({ value: longOid(5_000) })] }).toBER(),
        });
      }),
    );
    expect(report.signatures.map((s) => s.status)).toEqual(Array<string>(MAX_SIGNATURES).fill('signature-invalid'));
    expect(report.summary).toBe('problems');
  });

  it('decodes a shared RSA key once, not once per entry, and every entry stays intact', async () => {
    const single = await buildSignedPdf({ algorithm: 'RSA-2048' });
    const shared = await sharedGap({ algorithm: 'RSA-2048' });
    const one = await decodesIn(INTEGER_VALUE_DECODER, single);
    const many = await decodesIn(INTEGER_VALUE_DECODER, shared);
    expect(many.report.signatures.map((s) => s.status)).toEqual(Array<string>(MAX_SIGNATURES).fill('intact'));
    expect(many.count).toBe(one.count);
  });

  it('imports a shared signer key into WebCrypto once, not once per entry', async () => {
    const subtle = globalThis.crypto.subtle;
    const imports = async (file: Uint8Array): Promise<number> =>
      countCalls(subtle, 'importKey', () => checkPdfSignatures(file));
    const one = await imports(await buildSignedPdf({ algorithm: 'ECDSA-P256' }));
    const many = await imports(await sharedGap({ algorithm: 'ECDSA-P256' }));
    expect(one).toBeGreaterThan(0);
    expect(many).toBe(one);
  });

  it('still finds a genuine shared ECDSA signature intact for every entry', async () => {
    const report = await checkPdfSignatures(await sharedGap({ algorithm: 'ECDSA-P256' }));
    expect(report.signatures.map((s) => s.status)).toEqual(Array<string>(MAX_SIGNATURES).fill('intact'));
    expect(report.summary).toBe('all-intact');
  });
});
