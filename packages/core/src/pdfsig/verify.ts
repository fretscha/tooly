import { sha1 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { findSignatures, type RawSignature } from './byteRange.ts';
import { MAX_CERTIFICATES, MAX_CMS_DEPTH, MAX_CMS_NODES, MAX_NAME_CHARS, MAX_PARSED_CMS_BYTES } from './limits.ts';
import { distinguishedName, writtenHex, writtenOid } from './names.ts';

export type SignatureStatus =
  | 'intact' // digest matches the signed bytes and the signature verifies with the signer's certificate
  | 'digest-mismatch' // the signed bytes were changed
  | 'signature-invalid' // digest matches but the signature does not verify
  | 'no-signer-certificate' // the CMS names a signer whose certificate is not in it
  | 'unsupported' // not checked: a sub-filter, algorithm or key the tool does not check, or data beyond its limits
  | 'malformed'; // ranges, contents or CMS unusable

export interface SignatureRow {
  index: number;
  status: SignatureStatus;
  /**
   * '' or one of: bad-range, bad-contents, bad-cms, signer-count (malformed); contents-too-large, too-complex,
   * sub-filter, digest-algorithm, signature-algorithm (unsupported)
   */
  detail: string;
  subFilter: string;
  coversWholeFile: boolean;
  bytesAfter: number;
  /** RFC 4514 subject of the signer certificate, '' when unknown. */
  signer: string;
  issuer: string;
  /** The serial INTEGER's content bytes exactly as encoded, lower-case hex (a leading 00 is kept: ff01 and 00ff01
   * are different numbers); cut like a name. */
  serial: string;
  /** Signed attribute as UTC ISO 8601 to the second, '' when absent or not a valid UTC time. */
  signingTime: string;
  validAtSigningTime: 'yes' | 'no' | 'unknown';
  /** 'SHA-256' …, or the dotted OID when unknown, cut like a name. */
  digestAlgorithm: string;
  /** 'RSA PKCS#1 v1.5' | 'RSA-PSS' | 'ECDSA P-256' …, or the dotted OID (of the algorithm or the curve), cut like a
   * name. */
  signatureAlgorithm: string;
  /** True when SHA-1 is involved: as the digest or as the signature's own hash. */
  weakDigest: boolean;
  /** Subject equals issuer and the certificate's signature verifies with its own key. */
  selfSigned: boolean;
  /** An unsigned signature-time-stamp attribute is present (not verified). */
  timestampToken: boolean;
}

export interface CertificateRow {
  /** SignatureRow.index */
  signature: number;
  role: 'signer' | 'other';
  subject: string;
  issuer: string;
  /** As SignatureRow.serial. */
  serial: string;
  /** UTC ISO 8601 to the second; '' when the date is not a valid UTC time. */
  validFrom: string;
  validTo: string;
  /** Fingerprint of the DER, lower-case hex. */
  sha256: string;
}

export interface PdfSignatureReport {
  signatureCount: number;
  /**
   * In this order: no-signatures without entries; problems when an entry failed its check (digest-mismatch,
   * signature-invalid, no-signer-certificate, malformed); not-all-checked when none failed but one is unsupported;
   * all-intact when every entry is intact and one of them covers the whole file; intact-then-changed when every entry
   * is intact but none covers the whole file, so bytes after the last signature are signed by nobody.
   */
  summary: 'no-signatures' | 'all-intact' | 'intact-then-changed' | 'not-all-checked' | 'problems';
  signatures: SignatureRow[];
  certificates: CertificateRow[];
}

const SUPPORTED_SUB_FILTERS = new Set(['adbe.pkcs7.detached', 'ETSI.CAdES.detached']);

const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';
const OID_CONTENT_TYPE = '1.2.840.113549.1.9.3';
const OID_MESSAGE_DIGEST = '1.2.840.113549.1.9.4';
const OID_SIGNING_TIME = '1.2.840.113549.1.9.5';
const OID_TIMESTAMP_TOKEN = '1.2.840.113549.1.9.16.2.14';
const OID_SUBJECT_KEY_ID = '2.5.29.14';
const OID_RSA = '1.2.840.113549.1.1.1';
const OID_RSA_PSS = '1.2.840.113549.1.1.10';
const OID_MGF1 = '1.2.840.113549.1.1.8';
const OID_EC_PUBLIC_KEY = '1.2.840.10045.2.1';

const DIGESTS: ReadonlyMap<string, string> = new Map([
  ['1.3.14.3.2.26', 'SHA-1'],
  ['2.16.840.1.101.3.4.2.1', 'SHA-256'],
  ['2.16.840.1.101.3.4.2.2', 'SHA-384'],
  ['2.16.840.1.101.3.4.2.3', 'SHA-512'],
]);
// Signature OIDs that name their hash; CMS also allows the bare key OIDs (rsaEncryption, ecPublicKey).
const RSA_WITH: ReadonlyMap<string, string> = new Map([
  ['1.2.840.113549.1.1.5', 'SHA-1'],
  ['1.2.840.113549.1.1.11', 'SHA-256'],
  ['1.2.840.113549.1.1.12', 'SHA-384'],
  ['1.2.840.113549.1.1.13', 'SHA-512'],
]);
const ECDSA_WITH: ReadonlyMap<string, string> = new Map([
  ['1.2.840.10045.4.1', 'SHA-1'],
  ['1.2.840.10045.4.3.2', 'SHA-256'],
  ['1.2.840.10045.4.3.3', 'SHA-384'],
  ['1.2.840.10045.4.3.4', 'SHA-512'],
]);
const CURVES: ReadonlyMap<string, string> = new Map([
  ['1.2.840.10045.3.1.7', 'P-256'],
  ['1.3.132.0.34', 'P-384'],
  ['1.3.132.0.35', 'P-521'],
]);

/** Thrown inside this module only; the per-signature catch turns it, like anything else thrown, into bad-cms. */
class BadCms extends Error {}

/** The CMS has more nodes or deeper nesting than the parser's limits allow: not checked, rather than malformed. */
class TooComplex extends Error {}

// How asn1js reports that a parse reached its own limits (asn1js 4.1.0, pinned; it exports no code for them).
// verify.test.ts reaches both limits, so a changed text shows up there as bad-cms instead of too-complex.
const PARSER_LIMITS = new Set(['Maximum ASN.1 node count exceeded', 'Maximum ASN.1 nesting depth exceeded']);

/** Ends the checks of one signature with a status; carries no input. */
class Verdict {
  readonly status: SignatureStatus;
  readonly detail: string;
  constructor(status: SignatureStatus, detail = '') {
    this.status = status;
    this.detail = detail;
  }
}

// Bytes that pkijs or asn1js would otherwise re-parse with asn1js's default limits (10,000 nodes each time) are parsed
// here, with limits that fit exactly what may be there.
const ONE_PRIMITIVE = { maxDepth: 0, maxNodes: 1, parseEmbedded: false, requireFullInput: true } as const;
const TWO_INTEGERS = { maxDepth: 1, maxNodes: 3, parseEmbedded: false, requireFullInput: true } as const;

// RFC 8017 needs sLen <= emLen - hLen - 2; 1,024 bytes is beyond any key WebCrypto accepts and keeps the number sane.
const MAX_PSS_SALT = 1024;

const CURVE_BYTES: ReadonlyMap<string, number> = new Map([
  ['P-256', 32],
  ['P-384', 48],
  ['P-521', 66],
]);

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
  return diff === 0;
}

const UTC_TIME = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/;
const GENERALIZED_TIME = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/;

const daysIn = (year: number, month: number): number =>
  month === 2
    ? year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
      ? 29
      : 28
    : [4, 6, 9, 11].includes(month)
      ? 30
      : 31;

/**
 * The instant of a UTCTime or GeneralizedTime, read from its own bytes: only the UTC forms with seconds and Z that
 * RFC 5280 allows, with real calendar ranges. asn1js's own conversion reads a time without Z as local time (so the
 * answer would depend on the machine's time zone) and rolls invalid dates over; it is not used.
 */
function utcTime(node: unknown): Date | null {
  // GeneralizedTime is a subclass of UTCTime in asn1js, so it is asked first.
  const generalized = node instanceof asn1js.GeneralizedTime;
  const utc = !generalized && node instanceof asn1js.UTCTime;
  if ((!utc && !generalized) || node.idBlock.isConstructed) return null;
  const bytes = node.valueBlock.valueHexView;
  if (bytes.length > 15) return null;
  const match = (utc ? UTC_TIME : GENERALIZED_TIME).exec(String.fromCharCode(...bytes));
  if (!match) return null;
  const [y, mo, d, h, mi, s] = match.slice(1).map(Number) as [number, number, number, number, number, number];
  const year = utc ? (y < 50 ? 2000 + y : 1900 + y) : y;
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(year, mo) || h > 23 || mi > 59 || s > 59) return null;
  // Date.UTC maps years 0-99 to 1900-1999; setUTCFullYear does not.
  const date = new Date(Date.UTC(2000, mo - 1, d, h, mi, s));
  date.setUTCFullYear(year);
  return date;
}

/** UTC ISO 8601 to the second (toISOString is locale- and zone-independent; whole seconds only). */
const iso = (date: Date): string => date.toISOString().replace('.000Z', 'Z');

/** RFC 4514 string of a name node of our own parse (pkijs flattens multi-valued RDNs, so its objects are not used). */
function nameOf(node: unknown): string {
  if (!(node instanceof asn1js.Sequence)) throw new BadCms();
  const rdns = node.valueBlock.value.map((set) => {
    if (!(set instanceof asn1js.Set)) throw new BadCms();
    return set.valueBlock.value.map((pair) => {
      if (!(pair instanceof asn1js.Sequence)) throw new BadCms();
      const [type, value] = pair.valueBlock.value;
      if (!(type instanceof asn1js.ObjectIdentifier) || !value) throw new BadCms();
      // RFC 4514 2.4: a value that is not a string is written as # and the hex of its encoding. Only as many bytes as
      // the written name can hold are converted.
      const encoding = value.valueBeforeDecodeView;
      return value instanceof asn1js.BaseStringBlock
        ? { type: writtenOid(type), value: value.getValue() }
        : { type: writtenOid(type), value: `#${toHex(encoding.subarray(0, MAX_NAME_CHARS))}`, encoded: true };
    });
  });
  return distinguishedName(rdns);
}

/** The only value of the single attribute of `type`; undefined when absent, bad-cms when repeated or multi-valued. */
function attribute(attrs: readonly pkijs.Attribute[], type: string): unknown {
  const found = attrs.filter((a) => a.type === type);
  if (found.length === 0) return undefined;
  if (found.length > 1 || found[0]?.values.length !== 1) throw new BadCms();
  return found[0].values[0] as unknown;
}

/**
 * An embedded certificate. pkijs checks its structure; everything this module reads comes from the nodes of our own
 * bounded parse, so no pkijs getter (Extension.parsedValue, PublicKeyInfo.parsedKey) parses anything again.
 */
interface Embedded {
  cert: pkijs.Certificate;
  der: Uint8Array;
  tbs: Uint8Array;
  serial: Uint8Array;
  issuer: asn1js.Sequence;
  subject: asn1js.Sequence;
  notBefore: Date | null;
  notAfter: Date | null;
  spki: Uint8Array;
}

function embedded(element: asn1js.BaseBlock): Embedded {
  const cert = new pkijs.Certificate({ schema: element });
  const tbs = element instanceof asn1js.Sequence ? element.valueBlock.value[0] : undefined;
  if (!(tbs instanceof asn1js.Sequence)) throw new BadCms();
  const fields = tbs.valueBlock.value;
  // The version is an optional [0] in front.
  const at = fields[0]?.idBlock.tagClass === 3 ? 1 : 0;
  const [serial, , issuer, validity, subject, spki] = fields.slice(at, at + 6);
  if (
    !(serial instanceof asn1js.Integer) ||
    !(issuer instanceof asn1js.Sequence) ||
    !(validity instanceof asn1js.Sequence) ||
    !(subject instanceof asn1js.Sequence) ||
    !spki
  ) {
    throw new BadCms();
  }
  return {
    cert,
    der: element.valueBeforeDecodeView,
    tbs: tbs.valueBeforeDecodeView,
    serial: serial.valueBlock.valueHexView,
    issuer,
    subject,
    notBefore: utcTime(validity.valueBlock.value[0]),
    notAfter: utcTime(validity.valueBlock.value[1]),
    spki: spki.valueBeforeDecodeView,
  };
}

/** The certificates (at most MAX_CERTIFICATES) of the SignedData; attribute and other certificate formats are skipped. */
function certificatesOf(signedData: asn1js.Sequence): Embedded[] {
  const set = signedData.valueBlock.value.find((el) => el.idBlock.tagClass === 3 && el.idBlock.tagNumber === 0);
  if (!(set instanceof asn1js.Constructed)) return [];
  return set.valueBlock.value
    .slice(0, MAX_CERTIFICATES)
    .filter((el) => el.idBlock.tagClass === 1)
    .map(embedded);
}

/** The subject key identifier of a certificate, from one primitive OCTET STRING that is the whole extension value. */
function subjectKeyId(cert: pkijs.Certificate): Uint8Array | null {
  const ext = cert.extensions?.find((e) => e.extnID === OID_SUBJECT_KEY_ID);
  if (!ext || ext.extnValue.idBlock.isConstructed) return null;
  const parsed = asn1js.fromBER(ext.extnValue.valueBlock.valueHexView, ONE_PRIMITIVE);
  const value = parsed.result;
  if (parsed.offset === -1 || !(value instanceof asn1js.OctetString) || value.idBlock.isConstructed) return null;
  return value.valueBlock.valueHexView;
}

function findSigner(info: pkijs.SignerInfo, certs: readonly Embedded[]): Embedded | null {
  const sid: unknown = info.sid;
  if (sid instanceof pkijs.IssuerAndSerialNumber) {
    // Byte comparison: RFC 5652 matches the encoded issuer, and pkijs's own name comparison is locale-dependent.
    const issuer = new Uint8Array(sid.issuer.valueBeforeDecode);
    const serial = sid.serialNumber.valueBlock.valueHexView;
    return certs.find((c) => sameBytes(c.issuer.valueBeforeDecodeView, issuer) && sameBytes(c.serial, serial)) ?? null;
  }
  // [0] SubjectKeyIdentifier, primitive or (BER) constructed around an OCTET STRING.
  if (!(sid instanceof asn1js.BaseBlock) || sid.idBlock.tagClass !== 3 || sid.idBlock.tagNumber !== 0) {
    throw new BadCms();
  }
  let keyId: Uint8Array;
  if (sid instanceof asn1js.Constructed) {
    const inner = sid.valueBlock.value[0];
    if (sid.valueBlock.value.length !== 1 || !(inner instanceof asn1js.OctetString)) throw new BadCms();
    keyId = inner.valueBlock.valueHexView;
  } else if (sid instanceof asn1js.Primitive) {
    keyId = sid.valueBlock.valueHexView;
  } else {
    throw new BadCms();
  }
  for (const c of certs) {
    const ski = subjectKeyId(c.cert);
    if (ski && sameBytes(ski, keyId)) return c;
    // RFC 5280 4.2.1.2 method (1): the SHA-1 of the public key bits, for certificates without the extension.
    if (sameBytes(sha1(c.cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView), keyId)) return c;
  }
  return null;
}

/** How to verify a signature with WebCrypto. */
type Scheme =
  | { family: 'rsa'; label: string; hash: string }
  | { family: 'pss'; label: string; hash: string; saltLength: number }
  | { family: 'ecdsa'; label: string; hash: string }
  | { family: 'unsupported'; label: string; hash: string };

/** The RSA-PSS parameters WebCrypto can verify: MGF1 with the message hash, trailer field 1, a sane salt length. */
function pssScheme(params: unknown): Scheme {
  const pss = new pkijs.RSASSAPSSParams({ schema: params });
  const hash = DIGESTS.get(pss.hashAlgorithm.algorithmId) ?? '';
  const mgf = pss.maskGenAlgorithm;
  const mgfHash =
    mgf.algorithmId === OID_MGF1 && mgf.algorithmParams
      ? new pkijs.AlgorithmIdentifier({ schema: mgf.algorithmParams }).algorithmId
      : '';
  const salt = pss.saltLength;
  const usable =
    hash !== '' &&
    DIGESTS.get(mgfHash) === hash &&
    pss.trailerField === 1 &&
    Number.isSafeInteger(salt) &&
    salt >= 0 &&
    salt <= MAX_PSS_SALT;
  return usable
    ? { family: 'pss', label: 'RSA-PSS', hash, saltLength: salt }
    : { family: 'unsupported', label: 'RSA-PSS', hash };
}

/**
 * Classifies a signature algorithm. With `digest` (a SignerInfo), the signature's own hash must be the digest
 * algorithm: digestAlgorithm sits outside the signed attributes, so a mismatch could hide a weaker hash.
 */
function schemeOf(algorithm: pkijs.AlgorithmIdentifier, digest: string | null): Scheme {
  const id = algorithm.algorithmId;
  let scheme: Scheme;
  if (id === OID_RSA && digest !== null) scheme = { family: 'rsa', label: 'RSA PKCS#1 v1.5', hash: digest };
  else if (RSA_WITH.has(id)) scheme = { family: 'rsa', label: 'RSA PKCS#1 v1.5', hash: RSA_WITH.get(id) ?? '' };
  else if (id === OID_EC_PUBLIC_KEY && digest !== null) scheme = { family: 'ecdsa', label: 'ECDSA', hash: digest };
  else if (ECDSA_WITH.has(id)) scheme = { family: 'ecdsa', label: 'ECDSA', hash: ECDSA_WITH.get(id) ?? '' };
  else if (id === OID_RSA_PSS) scheme = pssScheme(algorithm.algorithmParams);
  // Named by the caller, from its own node of the OID (algorithmLabel).
  else return { family: 'unsupported', label: '', hash: '' };
  if (digest !== null && scheme.hash !== digest)
    return { family: 'unsupported', label: scheme.label, hash: scheme.hash };
  return scheme;
}

/**
 * The named curve of an EC key, '' for another kind of key or a curve WebCrypto lacks; and the signature label
 * `ECDSA <curve>`, with the curve OID when the curve is not one WebCrypto has, '' without a named curve.
 */
function curveOf(cert: pkijs.Certificate): { curve: string; label: string } {
  const key = cert.subjectPublicKeyInfo.algorithm;
  const params: unknown = key.algorithmParams;
  if (key.algorithmId !== OID_EC_PUBLIC_KEY || !(params instanceof asn1js.ObjectIdentifier)) {
    return { curve: '', label: '' };
  }
  // A cut OID ends in … and so names no known curve.
  const oid = writtenOid(params);
  const curve = CURVES.get(oid) ?? '';
  // An empty OID names nothing; the label stays the scheme's own ECDSA.
  return { curve, label: curve ? `ECDSA ${curve}` : oid ? writtenOid(params, 'ECDSA ') : '' };
}

/**
 * An ECDSA signature value as WebCrypto wants it (r and s, each padded to the curve size), from exactly
 * SEQUENCE { INTEGER, INTEGER } with nothing after it; null for anything else.
 */
function ecdsaRaw(value: Uint8Array, size: number): Uint8Array<ArrayBuffer> | null {
  const parsed = asn1js.fromBER(value, TWO_INTEGERS);
  const seq = parsed.result;
  if (parsed.offset !== value.length || !(seq instanceof asn1js.Sequence) || seq.valueBlock.value.length !== 2) {
    return null;
  }
  const out = new Uint8Array(2 * size);
  for (const [k, int] of seq.valueBlock.value.entries()) {
    if (!(int instanceof asn1js.Integer) || int.idBlock.isConstructed) return null;
    let bytes = int.valueBlock.valueHexView;
    if (bytes.length === 0 || ((bytes[0] as number) & 0x80) !== 0) return null;
    // DER allows exactly one leading 00, and only in front of a byte with its top bit set; anything else is a
    // different encoding of the same number, which a strict verifier must not accept.
    if (bytes.length > 1 && bytes[0] === 0) {
      if (((bytes[1] as number) & 0x80) === 0) return null;
      bytes = bytes.subarray(1);
    }
    if (bytes.length > size) return null;
    out.set(bytes, k * size + size - bytes.length);
  }
  return out;
}

type ImportedKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;

/** A certificate's public key as the checks need it; copies, so it keeps no parse alive. */
interface PublicKey {
  /** The key algorithm OID. */
  oid: string;
  /** As curveOf. */
  curve: string;
  curveLabel: string;
  /** The whole SubjectPublicKeyInfo, as WebCrypto imports it. */
  spki: Uint8Array;
  /** The content of its BIT STRING; empty when the BIT STRING has unused bits. */
  bits: Uint8Array;
  /** For an rsaEncryption key: whether every engine imports it (rsaUsable); false for any other key. */
  rsaUsable: boolean;
  /**
   * WebCrypto imports of this key, by algorithm: WebCrypto parses the SubjectPublicKeyInfo, so entries that share the
   * gap (and the self-signed check) import it once.
   */
  imports: Map<string, Promise<ImportedKey>>;
}

/**
 * The key of a certificate, read once per gap: the key bits are parsed here and nowhere else, so entries that share
 * the gap do not parse them again.
 */
function publicKeyOf(c: Embedded): PublicKey {
  const info = c.cert.subjectPublicKeyInfo;
  const { curve, label } = curveOf(c.cert);
  const bitString = info.subjectPublicKey.valueBlock;
  const oid = info.algorithm.algorithmId;
  const bits = bitString.unusedBits === 0 ? bitString.valueHexView.slice() : new Uint8Array();
  return {
    oid,
    curve,
    curveLabel: label,
    spki: c.spki.slice(),
    bits,
    rsaUsable: oid === OID_RSA && rsaUsable(bits),
    imports: new Map(),
  };
}

/** Thrown when WebCrypto is not given a key or refuses it; the signature is then one the tool cannot check. */
class KeyRefused extends Error {}

// RSA keys every WebCrypto engine imports. Engines differ outside these bounds (Node imports a 512-bit modulus or an
// even exponent that a browser refuses), and the answer may not depend on the engine, so the tool keeps to them.
const MIN_RSA_BITS = 1024;
const MAX_RSA_BITS = 16_384;
const MAX_RSA_EXPONENT_BYTES = 4;

/** The magnitude of a positive INTEGER in minimal DER (one leading 00 only before a top bit), or null. */
function magnitude(node: unknown): Uint8Array | null {
  if (!(node instanceof asn1js.Integer) || node.idBlock.isConstructed) return null;
  const bytes = node.valueBlock.valueHexView;
  const [first, second] = bytes;
  if (first === undefined || (first & 0x80) !== 0) return null;
  if (first !== 0) return bytes;
  return second !== undefined && (second & 0x80) !== 0 ? bytes.subarray(1) : null;
}

/**
 * Whether `key` is one every WebCrypto engine imports for `scheme`: ECDSA on a named curve WebCrypto has, with an
 * uncompressed point of the curve's size (compressed points and explicit curve parameters are not imported
 * everywhere); RSA as rsaEncryption (WebCrypto imports no other RSA key OID) with an odd modulus of 1,024 to 16,384
 * bits and an odd exponent from 3 below 2^32, both in minimal DER.
 */
function usableKey(scheme: Exclude<Scheme, { family: 'unsupported' }>, key: PublicKey): boolean {
  if (scheme.family === 'ecdsa') {
    const size = CURVE_BYTES.get(key.curve);
    return (
      key.oid === OID_EC_PUBLIC_KEY && size !== undefined && key.bits.length === 1 + 2 * size && key.bits[0] === 0x04
    );
  }
  return key.rsaUsable;
}

/** An rsaEncryption key's bits as every engine imports them (usableKey). */
function rsaUsable(bits: Uint8Array): boolean {
  const parsed = asn1js.fromBER(bits, TWO_INTEGERS);
  const seq = parsed.result;
  if (parsed.offset !== bits.length || !(seq instanceof asn1js.Sequence) || seq.valueBlock.value.length !== 2) {
    return false;
  }
  const n = magnitude(seq.valueBlock.value[0]);
  const e = magnitude(seq.valueBlock.value[1]);
  if (!n || !e || e.length > MAX_RSA_EXPONENT_BYTES) return false;
  const modulusBits = 8 * (n.length - 1) + (32 - Math.clz32(n[0] as number));
  const exponent = e.reduce((value, b) => value * 256 + b, 0);
  const odd = ((n[n.length - 1] as number) & 1) === 1;
  return modulusBits >= MIN_RSA_BITS && modulusBits <= MAX_RSA_BITS && odd && exponent >= 3 && exponent % 2 === 1;
}

/**
 * A signature value as WebCrypto takes it for `scheme` and `key`: for ECDSA the raw r and s (ecdsaRaw), null when the
 * value is not SEQUENCE { INTEGER, INTEGER } or the curve is not one WebCrypto has; otherwise the value itself. Done
 * once per gap, so entries that share the gap do not parse the value again.
 */
function preparedSignature(
  scheme: Exclude<Scheme, { family: 'unsupported' }>,
  key: PublicKey,
  value: Uint8Array,
): Uint8Array | null {
  if (scheme.family !== 'ecdsa') return value.slice();
  const size = CURVE_BYTES.get(key.curve);
  return size === undefined ? null : ecdsaRaw(value, size);
}

/**
 * Verifies a prepared signature (preparedSignature; null never verifies) over `data` with `key`, by WebCrypto alone.
 * Throws KeyRefused when the key is outside what every engine imports or WebCrypto refuses it.
 */
async function verifySignature(
  scheme: Exclude<Scheme, { family: 'unsupported' }>,
  key: PublicKey,
  signature: Uint8Array | null,
  data: Uint8Array,
): Promise<boolean> {
  if (!usableKey(scheme, key)) throw new KeyRefused();
  const subtle = globalThis.crypto.subtle;
  const hash = { name: scheme.hash };
  const params =
    scheme.family === 'ecdsa'
      ? { name: 'ECDSA', namedCurve: key.curve }
      : { name: scheme.family === 'pss' ? 'RSA-PSS' : 'RSASSA-PKCS1-v1_5', hash };
  const id = JSON.stringify(params);
  let pending = key.imports.get(id);
  if (!pending) {
    pending = subtle.importKey('spki', key.spki.slice(), params, false, ['verify']);
    key.imports.set(id, pending);
  }
  let imported: ImportedKey;
  try {
    imported = await pending;
  } catch {
    throw new KeyRefused();
  }
  if (!signature) return false;
  if (scheme.family === 'ecdsa')
    return subtle.verify({ name: 'ECDSA', hash }, imported, signature.slice(), data.slice());
  if (scheme.family === 'pss') {
    return subtle.verify({ name: 'RSA-PSS', saltLength: scheme.saltLength }, imported, signature.slice(), data.slice());
  }
  return subtle.verify('RSASSA-PKCS1-v1_5', imported, signature.slice(), data.slice());
}

/** Whether a key of the algorithm `keyOid` can make signatures of `scheme` at all. */
function keyFits(keyOid: string, scheme: Scheme): boolean {
  return scheme.family === 'ecdsa' ? keyOid === OID_EC_PUBLIC_KEY : keyOid === OID_RSA || keyOid === OID_RSA_PSS;
}

/** Whether `c`, whose key is `key`, is self-signed. Runs once per gap, for the signer only. */
async function selfSigned(c: Embedded, key: PublicKey): Promise<boolean> {
  if (!sameBytes(c.subject.valueBeforeDecodeView, c.issuer.valueBeforeDecodeView)) return false;
  try {
    const scheme = schemeOf(c.cert.signatureAlgorithm, null);
    if (scheme.family === 'unsupported' || !keyFits(key.oid, scheme)) return false;
    const signature = preparedSignature(scheme, key, c.cert.signatureValue.valueBlock.valueHexView);
    return await verifySignature(scheme, key, signature, c.tbs);
  } catch {
    // A key the tool cannot give WebCrypto, or one it refuses: not shown to be self-signed, in every engine alike.
    return false;
  }
}

const blankRow = (raw: RawSignature): SignatureRow => ({
  index: raw.index,
  status: 'malformed',
  detail: '',
  subFilter: raw.subFilter,
  coversWholeFile: raw.coversWholeFile,
  bytesAfter: raw.bytesAfter,
  signer: '',
  issuer: '',
  serial: '',
  signingTime: '',
  validAtSigningTime: 'unknown',
  digestAlgorithm: '',
  signatureAlgorithm: '',
  weakDigest: false,
  selfSigned: false,
  timestampToken: false,
});

/** Digest of the two signed ranges, copied once into one buffer (WebCrypto has no streaming digest). */
async function digestRanges(file: Uint8Array, ranges: NonNullable<RawSignature['ranges']>, hash: string) {
  const [[a0, a1], [b0, b1]] = ranges;
  const data = new Uint8Array(a1 - a0 + (b1 - b0));
  data.set(file.subarray(a0, a1), 0);
  data.set(file.subarray(b0, b1), a1 - a0);
  return new Uint8Array(await globalThis.crypto.subtle.digest(hash, data));
}

/** Shown for an unknown algorithm whose OID node is not where pkijs read it; cannot happen once pkijs accepted it. */
const NO_LABEL = '…';

/**
 * The written OID of an unknown digest or signature algorithm of the one SignerInfo, from our own nodes (pkijs keeps
 * only the full string), found where pkijs reads them: from the front, as its schemas match, ignoring trailing
 * elements. `core` is the SignedData without its tagged fields ([0] certificates, [1] CRLs, anything else tagged), as
 * pkijs was given it: version, digestAlgorithms, encapContentInfo, signerInfos. In the SignerInfo (RFC 5652 5.3):
 * version, sid, digestAlgorithm, [0] signedAttrs when present, signatureAlgorithm. A label never decides the status:
 * a node not found gives NO_LABEL.
 */
function algorithmLabel(core: asn1js.Sequence, which: 'digest' | 'signature'): string {
  const set = core.valueBlock.value[3];
  const info = set instanceof asn1js.Set ? set.valueBlock.value[0] : undefined;
  if (!(info instanceof asn1js.Sequence)) return NO_LABEL;
  const fields = info.valueBlock.value;
  const signedAttrs = fields[3]?.idBlock.tagClass === 3 && fields[3].idBlock.tagNumber === 0;
  const algorithm = which === 'digest' ? fields[2] : fields[signedAttrs ? 4 : 3];
  const id = algorithm instanceof asn1js.Sequence ? algorithm.valueBlock.value[0] : undefined;
  return id instanceof asn1js.ObjectIdentifier ? writtenOid(id) : NO_LABEL;
}

/**
 * Parses the CMS blob; anything unusable throws. pkijs gets the SignedData without its certificate and CRL sets: it
 * would build every entry, attribute certificates with their eagerly re-parsed names included, and only the first
 * MAX_CERTIFICATES plain certificates are needed.
 */
function parseSignedData(
  cms: Uint8Array,
  meter: Meter,
): {
  signed: pkijs.SignedData;
  schema: asn1js.Sequence;
  core: asn1js.Sequence;
} {
  const parsed = asn1js.fromBER(cms, { maxDepth: MAX_CMS_DEPTH, maxNodes: MAX_CMS_NODES, parseEmbedded: false });
  if (parsed.offset === -1) throw PARSER_LIMITS.has(parsed.result.error) ? new TooComplex() : new BadCms();
  meter.consumed = parsed.offset;
  // An indefinite-length blob reaches us with the gap's zero padding still behind it; anything else is not padding.
  for (let i = parsed.offset; i < cms.length; i++) if (cms[i] !== 0) throw new BadCms();
  const info = new pkijs.ContentInfo({ schema: parsed.result });
  const schema: unknown = info.content;
  if (info.contentType !== OID_SIGNED_DATA || !(schema instanceof asn1js.Sequence)) throw new BadCms();
  const core = new asn1js.Sequence({ value: schema.valueBlock.value.filter((el) => el.idBlock.tagClass !== 3) });
  return { signed: new pkijs.SignedData({ schema: core }), schema, core };
}

/**
 * The bytes of one blob the parser read: the whole blob until the parse ends, then where it ended. A parse that fails
 * keeps the whole blob, because how far asn1js read is not known.
 */
interface Meter {
  consumed: number;
}

/** What the signed bytes are checked against; copies only, so the parse of the CMS is not kept alive. */
interface Check {
  digest: string;
  claimed: Uint8Array;
  signer: PublicKey | null;
  scheme: Exclude<Scheme, { family: 'unsupported' }>;
  signedAttrs: Uint8Array;
  /** As preparedSignature gives it, for the signer's key. */
  signature: Uint8Array | null;
}

/**
 * Everything one CMS says that does not depend on the signed bytes. Entries that share a gap share its CMS, so this is
 * built once per distinct gap and reused: the parse, the certificate rows and their names are the costly part.
 */
interface Analysis {
  /** Row fields read from the CMS. */
  fields: Partial<SignatureRow>;
  certRows: Omit<CertificateRow, 'signature'>[];
  /** Reached without the signed bytes: a verdict, or what to check the signed bytes against. */
  outcome: Verdict | Check;
}

/** Parses and reads one CMS; anything unusable throws. */
async function analyse(cms: Uint8Array, meter: Meter): Promise<Analysis> {
  const { signed, schema, core } = parseSignedData(cms, meter);
  if (signed.signerInfos.length !== 1) {
    return { fields: {}, certRows: [], outcome: new Verdict('malformed', 'signer-count') };
  }
  const info = signed.signerInfos[0] as pkijs.SignerInfo;

  const certs = certificatesOf(schema);
  const signer = findSigner(info, certs);
  // The signer's validity is part of the answer; a date there that is not a valid UTC time makes the CMS unusable.
  if (signer && (!signer.notBefore || !signer.notAfter)) throw new BadCms();
  const certRows = certs.map((c) => ({
    role: c === signer ? ('signer' as const) : ('other' as const),
    subject: nameOf(c.subject),
    issuer: nameOf(c.issuer),
    serial: writtenHex(c.serial),
    validFrom: c.notBefore ? iso(c.notBefore) : '',
    validTo: c.notAfter ? iso(c.notAfter) : '',
    // Synchronous: up to 100 small digests per signature would otherwise each wait for a WebCrypto round trip.
    sha256: toHex(sha256(c.der)),
  }));

  const fields: Partial<SignatureRow> = {};
  const digestOid = info.digestAlgorithm.algorithmId;
  const digest = DIGESTS.get(digestOid);
  fields.digestAlgorithm = digest ?? algorithmLabel(core, 'digest');
  const scheme = schemeOf(info.signatureAlgorithm, digest ?? '');
  fields.signatureAlgorithm = scheme.label || algorithmLabel(core, 'signature');
  fields.weakDigest = digest === 'SHA-1' || scheme.hash === 'SHA-1';
  const attrs = info.signedAttrs?.attributes ?? [];
  // A signing time that is not a valid UTC time is reported as absent; it does not decide the status.
  const signedAt = utcTime(attribute(attrs, OID_SIGNING_TIME));
  if (signedAt) fields.signingTime = iso(signedAt);
  fields.timestampToken = (info.unsignedAttrs?.attributes ?? []).some((a) => a.type === OID_TIMESTAMP_TOKEN);

  const publicKey = signer ? publicKeyOf(signer) : null;
  if (signer && publicKey) {
    const own = certRows[certs.indexOf(signer)];
    fields.signer = own?.subject ?? '';
    fields.issuer = own?.issuer ?? '';
    fields.serial = own?.serial ?? '';
    fields.selfSigned = await selfSigned(signer, publicKey);
    if (signedAt && signer.notBefore && signer.notAfter) {
      // The signer's own claim of when it signed; never today's date, so the answer does not change over time.
      const at = signedAt.getTime();
      fields.validAtSigningTime = at >= signer.notBefore.getTime() && at <= signer.notAfter.getTime() ? 'yes' : 'no';
    }
    if (scheme.family === 'ecdsa' && publicKey.curveLabel) fields.signatureAlgorithm = publicKey.curveLabel;
  }
  const decided = (verdict: Verdict): Analysis => ({ fields, certRows, outcome: verdict });

  // The two detached sub-filters sign the PDF bytes through the message-digest attribute and carry no content.
  if (!info.signedAttrs || signed.encapContentInfo.eContent) return decided(new Verdict('unsupported', 'sub-filter'));
  if (!digest) return decided(new Verdict('unsupported', 'digest-algorithm'));
  if (scheme.family === 'unsupported') return decided(new Verdict('unsupported', 'signature-algorithm'));
  // A key of the right kind that WebCrypto cannot be given (a curve it lacks, explicit curve parameters, an RSA key
  // outside the bounds every engine imports) cannot be checked. A key of another kind is left to the key check
  // (signature-invalid).
  if (publicKey && keyFits(publicKey.oid, scheme) && !usableKey(scheme, publicKey)) {
    return decided(new Verdict('unsupported', 'signature-algorithm'));
  }

  const contentType = attribute(attrs, OID_CONTENT_TYPE);
  if (
    !(contentType instanceof asn1js.ObjectIdentifier) ||
    contentType.valueBlock.toString() !== signed.encapContentInfo.eContentType
  ) {
    throw new BadCms();
  }
  const claimed = attribute(attrs, OID_MESSAGE_DIGEST);
  if (!(claimed instanceof asn1js.OctetString) || claimed.idBlock.isConstructed) throw new BadCms();
  return {
    fields,
    certRows,
    outcome: {
      digest,
      claimed: claimed.valueBlock.valueHexView.slice(),
      signer: publicKey,
      scheme,
      signedAttrs: new Uint8Array(info.signedAttrs.encodedValue),
      // Prepared here, once per gap; null also when no key can check it (the byte check then never verifies).
      signature:
        publicKey && keyFits(publicKey.oid, scheme)
          ? preparedSignature(scheme, publicKey, info.signature.valueBlock.valueHexView)
          : null,
    },
  };
}

/** The signed bytes of one entry against what its CMS says: digest first, then the signature. */
async function checkBytes(
  file: Uint8Array,
  ranges: NonNullable<RawSignature['ranges']>,
  check: Check,
): Promise<Verdict> {
  const actual = await digestRanges(file, ranges, check.digest);
  if (!sameBytes(actual, check.claimed)) return new Verdict('digest-mismatch');
  const signer = check.signer;
  if (!signer) return new Verdict('no-signer-certificate');
  if (!keyFits(signer.oid, check.scheme)) return new Verdict('signature-invalid');
  try {
    const ok = await verifySignature(check.scheme, signer, check.signature, check.signedAttrs);
    return new Verdict(ok ? 'intact' : 'signature-invalid');
  } catch (e) {
    // The key passed the tool's own bounds and WebCrypto still refused it: this engine cannot check the signature.
    if (e instanceof KeyRefused) return new Verdict('unsupported', 'signature-algorithm');
    throw e;
  }
}

/** Analyses of the distinct gaps of one call, keyed by the gap; the detail when the CMS could not be read. */
type Analyses = Map<string, Analysis | 'bad-cms' | 'too-complex'>;

/** The distinct gaps' analyses of one call, and what the parser has read so far (MAX_PARSED_CMS_BYTES). */
interface CallState {
  analyses: Analyses;
  parsedGaps: number;
  parsedBytes: number;
}

async function checkOne(
  file: Uint8Array,
  raw: RawSignature,
  state: CallState,
): Promise<{ row: SignatureRow; certs: CertificateRow[] }> {
  const row = blankRow(raw);
  // A blob above the size limit is not read: not checked, rather than malformed.
  if (raw.problem === 'contents-too-large') {
    return { row: { ...row, status: 'unsupported', detail: raw.problem }, certs: [] };
  }
  if (raw.problem !== '') return { row: { ...row, detail: raw.problem }, certs: [] };
  // A sub-filter that could not be read ('': hidden by text the reader does not understand, or out of its allowance)
  // is not a reason to refuse: the CMS checks refuse what is not a detached signature. The gate carries no security
  // weight; the digest and signature checks do.
  if (raw.subFilter !== '' && !SUPPORTED_SUB_FILTERS.has(raw.subFilter)) {
    return { row: { ...row, status: 'unsupported', detail: 'sub-filter' }, certs: [] };
  }
  const { cms, ranges } = raw;
  if (!cms || !ranges) return { row: { ...row, detail: 'bad-contents' }, certs: [] };
  // The reader decodes each distinct gap once, so entries with the same gap carry the same CMS.
  const gap = `${String(ranges[0][1])}:${String(ranges[1][0])}`;
  let analysis = state.analyses.get(gap);
  // A gap is parsed only when its whole blob fits in what is left of the budget. The blob's length is the check because
  // asn1js never reads past it, so the budget can never be overrun; a cheaper estimate cannot be had without parsing
  // (zero padding behind an indefinite-length blob looks like its end-of-contents octets and zero content bytes). The
  // charge is what the parse read, so padding is not charged. The first gap always fits: one blob is at most
  // MAX_CMS_BYTES. A gap that does not fit charges nothing, so a smaller later one can still be read; the budget only
  // grows, so caching the refusal is safe.
  if (analysis === undefined && state.parsedGaps > 0 && state.parsedBytes + cms.length > MAX_PARSED_CMS_BYTES) {
    // The signatures of this file are together too large to parse all of them: this gap is not read.
    analysis = 'too-complex';
    state.analyses.set(gap, analysis);
  } else if (analysis === undefined) {
    const meter: Meter = { consumed: cms.length };
    try {
      analysis = await analyse(cms, meter);
    } catch (e) {
      // Whatever pkijs, asn1js or WebCrypto threw (a RangeError from deep recursion included) ends this CMS only.
      // Its text is never passed on, and nothing half-read about the signer is kept.
      analysis = e instanceof TooComplex ? 'too-complex' : 'bad-cms';
    }
    state.parsedGaps++;
    state.parsedBytes += meter.consumed;
    state.analyses.set(gap, analysis);
  }
  if (analysis === 'too-complex') return { row: { ...row, status: 'unsupported', detail: analysis }, certs: [] };
  if (analysis === 'bad-cms') return { row: { ...row, detail: analysis }, certs: [] };
  const filled = { ...row, ...analysis.fields };
  const certs = analysis.certRows.map((c) => ({ signature: raw.index, ...c }));
  let verdict: Verdict;
  if (analysis.outcome instanceof Verdict) {
    verdict = analysis.outcome;
  } else {
    try {
      verdict = await checkBytes(file, ranges, analysis.outcome);
    } catch {
      return { row: { ...row, detail: 'bad-cms' }, certs: [] };
    }
  }
  return { row: { ...filled, status: verdict.status, detail: verdict.detail }, certs };
}

/**
 * Checks every signature of a PDF: whether the signed bytes are intact and who signed. No trust decision, no
 * revocation, no timestamp verification, no network. The reader's ToolErrors (not-a-pdf, file-too-large,
 * too-many-signatures) are thrown; everything about one signature becomes that signature's status.
 */
export async function checkPdfSignatures(file: Uint8Array): Promise<PdfSignatureReport> {
  const raws = findSignatures(file);
  const signatures: SignatureRow[] = [];
  const certificates: CertificateRow[] = [];
  const state: CallState = { analyses: new Map(), parsedGaps: 0, parsedBytes: 0 };
  // One after another, so at most one copy of the signed bytes exists at a time.
  for (const raw of raws) {
    const { row, certs } = await checkOne(file, raw, state);
    signatures.push(row);
    certificates.push(...certs);
  }
  return { signatureCount: signatures.length, summary: summaryOf(signatures), signatures, certificates };
}

/**
 * What the table adds up to. A failed check outweighs one that could not be made, and one that could not be made
 * leaves the question open: the tool cannot say the file is unchanged when it could not check every entry.
 */
const FAILED: ReadonlySet<SignatureStatus> = new Set([
  'digest-mismatch',
  'signature-invalid',
  'no-signer-certificate',
  'malformed',
]);

function summaryOf(signatures: readonly SignatureRow[]): PdfSignatureReport['summary'] {
  if (signatures.length === 0) return 'no-signatures';
  if (signatures.some((s) => FAILED.has(s.status))) return 'problems';
  if (signatures.some((s) => s.status === 'unsupported')) return 'not-all-checked';
  return signatures.some((s) => s.coversWholeFile) ? 'all-intact' : 'intact-then-changed';
}
