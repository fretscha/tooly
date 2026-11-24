// Test support only, never exported from the index: builds small signed PDFs for the tests and the example fixture.
// It holds a private key in memory for one call; nothing it generates is written anywhere by this module. It uses the
// engine pkijs sets up from globalThis.crypto on import: the engine's declared type differs between the libs of the
// packages that check this file, so passing one explicitly does not type-check everywhere.
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { findSignatures } from './byteRange.ts';

export interface BuildOptions {
  algorithm: 'ECDSA-P256' | 'RSA-2048' | 'RSA-PSS-2048';
  digest?: 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512';
  /** Common name of the signer. */
  subject?: string;
  /** null: no signing-time attribute. */
  signingTime?: Date | null;
  notBefore?: Date;
  notAfter?: Date;
  subFilter?: string;
  includeCertificate?: boolean;
  /** Hex digits reserved for /Contents (default 8192). */
  placeholderHexDigits?: number;
  /** Adds an unsigned signature-time-stamp attribute with dummy content (it is never verified). */
  timestampAttribute?: boolean;
  /** Certificate serial number as lower-case hex (default '7f01'). */
  serial?: string;
  /** Common name of an issuing CA: the signer's certificate is then signed by that CA and both are embedded. */
  issuer?: string;
  /**
   * Hash of the signature itself (the key's hash, the RSA-PSS parameters); default `digest`. The message-digest
   * attribute and the digestAlgorithm field still use `digest`, as a downgrade attempt would write them.
   */
  signatureDigest?: 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512';
  /** Writes the signing-time value verbatim: tag 0x17 (UTCTime) or 0x18 (GeneralizedTime) and its ASCII content. */
  rawSigningTime?: { tag: 0x17 | 0x18; text: string };
  /**
   * Signature dictionary entries written between /SubFilter and /ByteRange, and after the /Contents gap. Each
   * character is one byte (code points up to U+00FF), so a UTF-16BE PDF string can be written as its bytes.
   */
  dictionaryBefore?: string;
  dictionaryAfter?: string;
}

const OID_DATA = '1.2.840.113549.1.7.1';
const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';
const OID_CONTENT_TYPE = '1.2.840.113549.1.9.3';
const OID_MESSAGE_DIGEST = '1.2.840.113549.1.9.4';
const OID_SIGNING_TIME = '1.2.840.113549.1.9.5';
const OID_TIMESTAMP_TOKEN = '1.2.840.113549.1.9.16.2.14';
const OID_CN = '2.5.4.3';

const enc = new TextEncoder();
const latin1 = new TextDecoder('latin1');

/** One byte per character, so string offsets are byte offsets; a character above U+00FF is a mistake in a test. */
function bytesOf(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0xff) throw new Error('The builder writes characters up to U+00FF only.');
    out[i] = code;
  }
  return out;
}

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string): Uint8Array => Uint8Array.from(h.match(/../g) ?? [], (x) => Number.parseInt(x, 16));
const pad10 = (n: number): string => String(n).padStart(10, '0');

// Declared here: the root tsconfig, which checks the fixture script, has no DOM or WebWorker lib.
interface KeyPair {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
}

// RSA key generation takes a noticeable fraction of a second; tests reuse one key per algorithm and digest.
const keys = new Map<string, Promise<KeyPair>>();

function keyPair(algorithm: BuildOptions['algorithm'], digest: string): Promise<KeyPair> {
  const id = `${algorithm}/${digest}`;
  let pair = keys.get(id);
  if (!pair) {
    const rsa = { modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: digest };
    const params =
      algorithm === 'ECDSA-P256'
        ? { name: 'ECDSA', namedCurve: 'P-256' }
        : { name: algorithm === 'RSA-2048' ? 'RSASSA-PKCS1-v1_5' : 'RSA-PSS', ...rsa };
    pair = globalThis.crypto.subtle.generateKey(params, false, ['sign', 'verify']);
    keys.set(id, pair);
  }
  return pair;
}

const time = (date: Date): pkijs.Time =>
  // RFC 5280: UTCTime through 2049, GeneralizedTime from 2050.
  new pkijs.Time({
    type: date.getUTCFullYear() < 2050 ? pkijs.TimeType.UTCTime : pkijs.TimeType.GeneralizedTime,
    value: date,
  });

const name = (cn: string): pkijs.RelativeDistinguishedNames =>
  new pkijs.RelativeDistinguishedNames({
    typesAndValues: [new pkijs.AttributeTypeAndValue({ type: OID_CN, value: new asn1js.Utf8String({ value: cn }) })],
  });

interface CertSpec {
  subject: string;
  issuer: string;
  serial: string;
  publicKey: CryptoKey;
  signingKey: CryptoKey;
  digest: string;
  notBefore: Date;
  notAfter: Date;
}

async function certificate(spec: CertSpec): Promise<pkijs.Certificate> {
  const cert = new pkijs.Certificate();
  cert.version = 2;
  cert.serialNumber = new asn1js.Integer({ valueHex: fromHex(spec.serial) });
  cert.subject = name(spec.subject);
  cert.issuer = name(spec.issuer);
  cert.notBefore = time(spec.notBefore);
  cert.notAfter = time(spec.notAfter);
  await cert.subjectPublicKeyInfo.importKey(spec.publicKey);
  await cert.sign(spec.signingKey, spec.digest);
  return cert;
}

async function buildCms(options: BuildOptions, signedBytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const digest = options.digest ?? 'SHA-256';
  const notBefore = options.notBefore ?? new Date('2026-01-01T00:00:00Z');
  const notAfter = options.notAfter ?? new Date('2036-01-01T00:00:00Z');
  const subject = options.subject ?? 'Tooly Test Signer';
  const serial = options.serial ?? '7f01';
  const signatureDigest = options.signatureDigest ?? digest;
  const keys = await keyPair(options.algorithm, signatureDigest);
  const dates = { notBefore, notAfter };
  const certificates: pkijs.Certificate[] = [];
  let signer: pkijs.Certificate;
  if (options.issuer === undefined) {
    const self = { subject, issuer: subject, serial, publicKey: keys.publicKey, signingKey: keys.privateKey };
    signer = await certificate({ ...self, digest, ...dates });
  } else {
    // A separate CA key, so the signer's certificate does not verify with its own key.
    const caDigest = digest === 'SHA-256' ? 'SHA-384' : 'SHA-256';
    const ca = await keyPair(options.algorithm, caDigest);
    const caName = options.issuer;
    const common = { issuer: caName, signingKey: ca.privateKey, digest: caDigest, ...dates };
    certificates.push(await certificate({ ...common, subject: caName, serial: '01', publicKey: ca.publicKey }));
    signer = await certificate({ ...common, subject, serial, publicKey: keys.publicKey });
  }
  certificates.unshift(signer);

  const messageDigest = await globalThis.crypto.subtle.digest(digest, signedBytes);
  const attributes = [
    new pkijs.Attribute({ type: OID_CONTENT_TYPE, values: [new asn1js.ObjectIdentifier({ value: OID_DATA })] }),
    new pkijs.Attribute({ type: OID_MESSAGE_DIGEST, values: [new asn1js.OctetString({ valueHex: messageDigest })] }),
  ];
  const signingTime = options.signingTime === undefined ? new Date('2026-11-23T10:00:00Z') : options.signingTime;
  if (options.rawSigningTime) {
    const { tag, text } = options.rawSigningTime;
    const value = new asn1js.Primitive({ idBlock: { tagClass: 1, tagNumber: tag }, valueHex: enc.encode(text) });
    attributes.push(new pkijs.Attribute({ type: OID_SIGNING_TIME, values: [value] }));
  } else if (signingTime) {
    const value =
      signingTime.getUTCFullYear() < 2050
        ? new asn1js.UTCTime({ valueDate: signingTime })
        : new asn1js.GeneralizedTime({ valueDate: signingTime });
    attributes.push(new pkijs.Attribute({ type: OID_SIGNING_TIME, values: [value] }));
  }
  const signed = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: OID_DATA }),
    signerInfos: [
      new pkijs.SignerInfo({
        version: 1,
        sid: new pkijs.IssuerAndSerialNumber({ issuer: signer.issuer, serialNumber: signer.serialNumber }),
        signedAttrs: new pkijs.SignedAndUnsignedAttributes({ type: 0, attributes }),
      }),
    ],
    ...(options.includeCertificate === false ? {} : { certificates }),
  });
  await signed.sign(keys.privateKey, 0, signatureDigest);
  // pkijs names the signature's hash as the digest algorithm; the field is outside the signed attributes.
  const digestOid = {
    'SHA-1': '1.3.14.3.2.26',
    'SHA-256': '2.16.840.1.101.3.4.2.1',
    'SHA-384': '2.16.840.1.101.3.4.2.2',
    'SHA-512': '2.16.840.1.101.3.4.2.3',
  }[digest];
  (signed.signerInfos[0] as pkijs.SignerInfo).digestAlgorithm = new pkijs.AlgorithmIdentifier({
    algorithmId: digestOid,
    algorithmParams: new asn1js.Null(),
  });
  if (options.timestampAttribute) {
    const token = new asn1js.Sequence({ value: [new asn1js.ObjectIdentifier({ value: OID_SIGNED_DATA })] });
    const info = signed.signerInfos[0] as pkijs.SignerInfo;
    info.unsignedAttrs = new pkijs.SignedAndUnsignedAttributes({
      type: 1,
      attributes: [new pkijs.Attribute({ type: OID_TIMESTAMP_TOKEN, values: [token] })],
    });
  }
  const contentInfo = new pkijs.ContentInfo({ contentType: OID_SIGNED_DATA, content: signed.toSchema(true) });
  return new Uint8Array(contentInfo.toSchema().toBER());
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Object text and xref rows for objects numbered from `first`, starting at byte `offset`. */
function objects(bodies: string[], first: number, offset: number): { text: string; xref: string } {
  let text = '';
  let xref = '';
  bodies.forEach((body, i) => {
    xref += `${pad10(offset + text.length)} 00000 n \n`;
    text += `${String(first + i)} 0 obj\n${body}\nendobj\n`;
  });
  return { text, xref };
}

/**
 * A one-page PDF with one signature, or, with `base`, an incremental update that signs `base` plus the update. The
 * /ByteRange holds the real offsets and /Contents a detached CMS SignedData padded with zeros.
 */
export async function buildSignedPdf(options: BuildOptions, base?: Uint8Array): Promise<Uint8Array> {
  const digits = options.placeholderHexDigits ?? 8192;
  const placeholder = '/ByteRange [0 0000000000 0000000000 0000000000]';
  const subFilter = options.subFilter ?? 'ETSI.CAdES.detached';
  const before = options.dictionaryBefore === undefined ? '' : `${options.dictionaryBefore} `;
  const sigDict = `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /${subFilter} ${before}${placeholder} /Contents `;
  const gap = `<${'0'.repeat(digits)}>`;
  const prefix = base ?? new Uint8Array();

  // Everything before the signature object, its number, and the xref rows and trailer entries of what comes before.
  let lead: string;
  let number: number;
  let firstRows: string;
  let trailerExtra: string;
  if (base) {
    // The update appends one object; the base's own objects and xref stay as they are.
    const text = latin1.decode(base.subarray(Math.max(0, base.length - 4096)));
    number = Number(/\/Size (\d+)/.exec(text.slice(text.lastIndexOf('trailer')))?.[1] ?? '1');
    const prev = /startxref\s+(\d+)/.exec(text.slice(text.lastIndexOf('startxref')))?.[1];
    lead = base[base.length - 1] === 0x0a ? '' : '\n';
    firstRows = `${String(number)} 1\n`;
    trailerExtra = prev ? ` /Prev ${prev}` : '';
  } else {
    const header = '%PDF-1.7\n';
    const { text, xref } = objects(
      [
        '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] /SigFlags 3 >> >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Annots [4 0 R] >>',
        '<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature1) /Rect [0 0 0 0] /F 4 /P 3 0 R /V 5 0 R >>',
      ],
      1,
      header.length,
    );
    lead = header + text;
    number = 5;
    firstRows = `0 6\n0000000000 65535 f \n${xref}`;
    trailerExtra = ' /Root 1 0 R';
  }
  const objectAt = prefix.length + lead.length;
  const head = `${lead}${String(number)} 0 obj\n${sigDict}`;
  const b = prefix.length + head.length;
  const c = b + gap.length;
  const close = `${options.dictionaryAfter === undefined ? '' : ` ${options.dictionaryAfter}`} >>\nendobj\n`;
  const tail =
    `${close}xref\n${firstRows}${pad10(objectAt)} 00000 n \n` +
    `trailer\n<< /Size ${String(number + 1)}${trailerExtra} >>\nstartxref\n${String(c + close.length)}\n%%EOF\n`;
  const ranges = `/ByteRange [0 ${pad10(b)} ${pad10(c)} ${pad10(tail.length)}]`;
  const file = concat(prefix, bytesOf(head.replace(placeholder, ranges)), bytesOf(gap), bytesOf(tail));

  const cms = await buildCms(options, concat(file.subarray(0, b), file.subarray(c)));
  const cmsHex = hex(cms);
  if (cmsHex.length > digits) throw new Error(`The CMS needs ${String(cmsHex.length)} hex digits.`);
  file.set(enc.encode(cmsHex), b + 1);
  return file;
}

/**
 * Writes `cms` into the /Contents gap of signature `index` (from 1) of `file`, padded to the gap's size with '0'
 * digits or with spaces (spaces leave an indefinite-length blob without the end-of-contents that zeros would add).
 */
export function replaceContents(file: Uint8Array, index: number, cms: Uint8Array, pad: '0' | ' ' = '0'): Uint8Array {
  const ranges = findSignatures(file)[index - 1]?.ranges;
  if (!ranges) throw new Error('No usable signature at that index.');
  const [start, end] = [ranges[0][1], ranges[1][0]];
  const room = end - start - 2;
  const digits = hex(cms);
  if (digits.length > room)
    throw new Error(`The gap holds ${String(room)} digits, the CMS needs ${String(digits.length)}.`);
  const out = file.slice();
  out.set(enc.encode(`<${digits}${pad.repeat(room - digits.length)}>`), start);
  return out;
}
