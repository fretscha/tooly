import { sha1 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { findSignatures, type RawSignature } from './byteRange.ts';
import { MAX_CERTIFICATES, MAX_CMS_DEPTH, MAX_CMS_NODES } from './limits.ts';
import { distinguishedName } from './names.ts';

export type SignatureStatus =
  | 'intact' // digest matches the signed bytes and the signature verifies with the signer's certificate
  | 'digest-mismatch' // the signed bytes were changed
  | 'signature-invalid' // digest matches but the signature does not verify
  | 'no-signer-certificate' // the CMS names a signer whose certificate is not in it
  | 'unsupported' // sub-filter or algorithm the tool does not verify
  | 'malformed'; // ranges, contents or CMS unusable

export interface SignatureRow {
  index: number;
  status: SignatureStatus;
  /** '' or one of: bad-range, bad-contents, contents-too-large, bad-cms, sub-filter, digest-algorithm, signature-algorithm, signer-count */
  detail: string;
  subFilter: string;
  coversWholeFile: boolean;
  bytesAfter: number;
  /** RFC 4514 subject of the signer certificate, '' when unknown. */
  signer: string;
  issuer: string;
  /** Lower-case hex without separators. */
  serial: string;
  /** Signed attribute as UTC ISO 8601, '' when absent. */
  signingTime: string;
  validAtSigningTime: 'yes' | 'no' | 'unknown';
  /** 'SHA-256' …, or the dotted OID when unknown. */
  digestAlgorithm: string;
  /** 'RSA PKCS#1 v1.5' | 'RSA-PSS' | 'ECDSA P-256' …, or the dotted OID. */
  signatureAlgorithm: string;
  /** True for SHA-1. */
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
  serial: string;
  validFrom: string;
  validTo: string;
  /** Fingerprint of the DER, lower-case hex. */
  sha256: string;
}

export interface PdfSignatureReport {
  signatureCount: number;
  summary: 'no-signatures' | 'all-intact' | 'problems';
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

/** Ends the checks of one signature with a status; carries no input. */
class Verdict {
  readonly status: SignatureStatus;
  readonly detail: string;
  constructor(status: SignatureStatus, detail = '') {
    this.status = status;
    this.detail = detail;
  }
}

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
  return diff === 0;
}

/** UTC ISO 8601 to the second, written from the parsed instant (toISOString is locale-independent). */
function iso(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new BadCms();
  return date.toISOString().replace('.000Z', 'Z');
}

/** A positive serial's leading 00 is sign padding of the DER integer, not part of the number. */
function serialHex(serial: asn1js.Integer): string {
  const bytes = serial.valueBlock.valueHexView;
  const trimmed = bytes.length > 1 && bytes[0] === 0 && (bytes[1] as number) >= 0x80 ? bytes.subarray(1) : bytes;
  return toHex(trimmed);
}

/** The RFC 4514 string of a parsed name, from its own encoding (pkijs flattens multi-valued RDNs). */
function nameOf(name: pkijs.RelativeDistinguishedNames): string {
  const parsed = asn1js.fromBER(name.valueBeforeDecode, { parseEmbedded: false });
  if (parsed.offset === -1 || !(parsed.result instanceof asn1js.Sequence)) throw new BadCms();
  const rdns = parsed.result.valueBlock.value.map((set) => {
    if (!(set instanceof asn1js.Set)) throw new BadCms();
    return set.valueBlock.value.map((pair) => {
      if (!(pair instanceof asn1js.Sequence)) throw new BadCms();
      const [type, value] = pair.valueBlock.value;
      if (!(type instanceof asn1js.ObjectIdentifier) || !value) throw new BadCms();
      // RFC 4514 2.4: a value that is not a string is written as # and the hex of its encoding.
      const text =
        value instanceof asn1js.BaseStringBlock ? value.getValue() : `#${toHex(value.valueBeforeDecodeView)}`;
      return { type: type.valueBlock.toString(), value: text };
    });
  });
  return distinguishedName(rdns);
}

const nameBytes = (name: pkijs.RelativeDistinguishedNames): Uint8Array => new Uint8Array(name.valueBeforeDecode);

/** The only value of the single attribute of `type`; undefined when absent, bad-cms when repeated or multi-valued. */
function attribute(attrs: readonly pkijs.Attribute[], type: string): unknown {
  const found = attrs.filter((a) => a.type === type);
  if (found.length === 0) return undefined;
  if (found.length > 1 || found[0]?.values.length !== 1) throw new BadCms();
  return found[0].values[0] as unknown;
}

/** The embedded certificates (at most MAX_CERTIFICATES) with the exact bytes each was embedded as. */
function certificatesOf(
  signedDataSchema: asn1js.Sequence,
  signed: pkijs.SignedData,
): { cert: pkijs.Certificate; der: Uint8Array }[] {
  const set = signedDataSchema.valueBlock.value.find(
    (el) => el.idBlock.tagClass === 3 && el.idBlock.tagNumber === 0 && el instanceof asn1js.Constructed,
  );
  if (!(set instanceof asn1js.Constructed)) return [];
  const parsed = signed.certificates ?? [];
  const out: { cert: pkijs.Certificate; der: Uint8Array }[] = [];
  // pkijs builds one entry per element of the set, in order, so the two lists line up.
  for (let i = 0; i < Math.min(set.valueBlock.value.length, MAX_CERTIFICATES); i++) {
    const cert = parsed[i];
    const element = set.valueBlock.value[i];
    if (cert instanceof pkijs.Certificate && element) out.push({ cert, der: element.valueBeforeDecodeView });
  }
  return out;
}

function findSigner(
  info: pkijs.SignerInfo,
  certs: readonly { cert: pkijs.Certificate; der: Uint8Array }[],
): pkijs.Certificate | null {
  const sid: unknown = info.sid;
  if (sid instanceof pkijs.IssuerAndSerialNumber) {
    // Byte comparison: RFC 5652 matches the encoded issuer, and pkijs's own name comparison is locale-dependent.
    const issuer = nameBytes(sid.issuer);
    const serial = sid.serialNumber.valueBlock.valueHexView;
    const match = certs.find(
      ({ cert }) =>
        sameBytes(nameBytes(cert.issuer), issuer) && sameBytes(cert.serialNumber.valueBlock.valueHexView, serial),
    );
    return match?.cert ?? null;
  }
  // [0] SubjectKeyIdentifier, primitive or (BER) constructed around an OCTET STRING.
  if (!(sid instanceof asn1js.BaseBlock) || sid.idBlock.tagClass !== 3 || sid.idBlock.tagNumber !== 0) {
    throw new BadCms();
  }
  let keyId: Uint8Array;
  if (sid instanceof asn1js.Constructed) {
    const inner = sid.valueBlock.value[0];
    if (!(inner instanceof asn1js.OctetString)) throw new BadCms();
    keyId = inner.valueBlock.valueHexView;
  } else if (sid instanceof asn1js.Primitive) {
    keyId = sid.valueBlock.valueHexView;
  } else {
    throw new BadCms();
  }
  for (const { cert } of certs) {
    const ext = cert.extensions?.find((e) => e.extnID === OID_SUBJECT_KEY_ID);
    if (
      ext &&
      ext.parsedValue instanceof asn1js.OctetString &&
      sameBytes(ext.parsedValue.valueBlock.valueHexView, keyId)
    ) {
      return cert;
    }
    // RFC 5280 4.2.1.2 method (1): the SHA-1 of the public key bits, for certificates without the extension.
    if (sameBytes(sha1(cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView), keyId)) return cert;
  }
  return null;
}

type Scheme =
  | { family: 'rsa' | 'pss' | 'ecdsa'; label: string; hash: string }
  | { family: 'unsupported'; label: string; hash: string };

/** Classifies the SignerInfo's signature algorithm; `digest` is the name of its digest algorithm. */
function schemeOf(algorithm: pkijs.AlgorithmIdentifier, digest: string): Scheme {
  const id = algorithm.algorithmId;
  if (id === OID_RSA) return { family: 'rsa', label: 'RSA PKCS#1 v1.5', hash: digest };
  if (RSA_WITH.has(id)) {
    const hash = RSA_WITH.get(id) ?? '';
    return { family: hash === digest ? 'rsa' : 'unsupported', label: 'RSA PKCS#1 v1.5', hash };
  }
  if (id === OID_EC_PUBLIC_KEY) return { family: 'ecdsa', label: 'ECDSA', hash: digest };
  if (ECDSA_WITH.has(id)) {
    const hash = ECDSA_WITH.get(id) ?? '';
    return { family: hash === digest ? 'ecdsa' : 'unsupported', label: 'ECDSA', hash };
  }
  if (id === OID_RSA_PSS) {
    const params = new pkijs.RSASSAPSSParams({ schema: algorithm.algorithmParams });
    const hash = DIGESTS.get(params.hashAlgorithm.algorithmId) ?? '';
    const mgf = params.maskGenAlgorithm;
    const mgfHash =
      mgf.algorithmId === OID_MGF1 && mgf.algorithmParams
        ? new pkijs.AlgorithmIdentifier({ schema: mgf.algorithmParams }).algorithmId
        : '';
    // WebCrypto's RSA-PSS uses MGF1 with the message hash and trailer field 1, nothing else.
    const usable = hash !== '' && DIGESTS.get(mgfHash) === hash && params.trailerField === 1;
    return { family: usable ? 'pss' : 'unsupported', label: 'RSA-PSS', hash };
  }
  return { family: 'unsupported', label: id, hash: '' };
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

async function selfSigned(cert: pkijs.Certificate, engine: pkijs.CryptoEngine): Promise<boolean> {
  if (!sameBytes(nameBytes(cert.subject), nameBytes(cert.issuer))) return false;
  try {
    return await engine.verifyWithPublicKey(
      cert.tbsView.slice(),
      cert.signatureValue,
      cert.subjectPublicKeyInfo,
      cert.signatureAlgorithm,
    );
  } catch {
    // An algorithm WebCrypto lacks, or a broken certificate signature: not shown to be self-signed.
    return false;
  }
}

/** Parses the CMS blob into SignedData; anything unusable throws. */
function parseSignedData(cms: Uint8Array): { signed: pkijs.SignedData; schema: asn1js.Sequence } {
  const parsed = asn1js.fromBER(cms, { maxDepth: MAX_CMS_DEPTH, maxNodes: MAX_CMS_NODES, parseEmbedded: false });
  if (parsed.offset === -1) throw new BadCms();
  // An indefinite-length blob reaches us with the gap's zero padding still behind it; anything else is not padding.
  for (let i = parsed.offset; i < cms.length; i++) if (cms[i] !== 0) throw new BadCms();
  const info = new pkijs.ContentInfo({ schema: parsed.result });
  if (info.contentType !== OID_SIGNED_DATA || !(info.content instanceof asn1js.Sequence)) throw new BadCms();
  return { signed: new pkijs.SignedData({ schema: info.content }), schema: info.content };
}

/** Fills `row` and `certRows` as far as the checks get; returns or throws the verdict. */
async function verifyOne(
  file: Uint8Array,
  raw: RawSignature,
  cms: Uint8Array,
  row: SignatureRow,
  certRows: CertificateRow[],
): Promise<Verdict> {
  const ranges = raw.ranges;
  if (!ranges) throw new BadCms();
  const engine = new pkijs.CryptoEngine({ name: 'tooly', crypto: globalThis.crypto });
  const { signed, schema } = parseSignedData(cms);
  if (signed.signerInfos.length !== 1) return new Verdict('malformed', 'signer-count');
  const info = signed.signerInfos[0] as pkijs.SignerInfo;

  const certs = certificatesOf(schema, signed);
  const signer = findSigner(info, certs);
  for (const { cert, der } of certs) {
    certRows.push({
      signature: raw.index,
      role: cert === signer ? 'signer' : 'other',
      subject: nameOf(cert.subject),
      issuer: nameOf(cert.issuer),
      serial: serialHex(cert.serialNumber),
      validFrom: iso(cert.notBefore.value),
      validTo: iso(cert.notAfter.value),
      // Synchronous: up to 100 small digests per signature would otherwise each wait for a WebCrypto round trip.
      sha256: toHex(sha256(der)),
    });
  }

  const digestOid = info.digestAlgorithm.algorithmId;
  const digest = DIGESTS.get(digestOid);
  row.digestAlgorithm = digest ?? digestOid;
  row.weakDigest = digest === 'SHA-1';
  const scheme = schemeOf(info.signatureAlgorithm, digest ?? '');
  row.signatureAlgorithm = scheme.label;
  const attrs = info.signedAttrs?.attributes ?? [];
  const time = attribute(attrs, OID_SIGNING_TIME);
  let signedAt: Date | null = null;
  if (time !== undefined) {
    if (!(time instanceof asn1js.UTCTime) && !(time instanceof asn1js.GeneralizedTime)) throw new BadCms();
    signedAt = time.toDate();
    row.signingTime = iso(signedAt);
  }
  row.timestampToken = (info.unsignedAttrs?.attributes ?? []).some((a) => a.type === OID_TIMESTAMP_TOKEN);

  let curve = '';
  if (signer) {
    row.signer = nameOf(signer.subject);
    row.issuer = nameOf(signer.issuer);
    row.serial = serialHex(signer.serialNumber);
    row.selfSigned = await selfSigned(signer, engine);
    if (signedAt) {
      // The signer's own claim of when it signed; never today's date, so the answer does not change over time.
      const at = signedAt.getTime();
      const inside = at >= signer.notBefore.value.getTime() && at <= signer.notAfter.value.getTime();
      row.validAtSigningTime = inside ? 'yes' : 'no';
    }
    // An ECDSA signature with a key of another kind is left to the key check below (signature-invalid).
    if (scheme.family === 'ecdsa' && signer.subjectPublicKeyInfo.algorithm.algorithmId === OID_EC_PUBLIC_KEY) {
      const params: unknown = signer.subjectPublicKeyInfo.algorithm.algorithmParams;
      const curveOid = params instanceof asn1js.ObjectIdentifier ? params.valueBlock.toString() : '';
      curve = CURVES.get(curveOid) ?? '';
      row.signatureAlgorithm = `ECDSA ${curve || curveOid}`.trim();
    }
  }

  // The two detached sub-filters sign the PDF bytes through the message-digest attribute and carry no content.
  if (!info.signedAttrs || signed.encapContentInfo.eContent) return new Verdict('unsupported', 'sub-filter');
  if (!digest) return new Verdict('unsupported', 'digest-algorithm');
  if (scheme.family === 'unsupported') return new Verdict('unsupported', 'signature-algorithm');
  const ecKey = signer?.subjectPublicKeyInfo.algorithm.algorithmId === OID_EC_PUBLIC_KEY;
  if (ecKey && scheme.family === 'ecdsa' && !curve) return new Verdict('unsupported', 'signature-algorithm');

  const contentType = attribute(attrs, OID_CONTENT_TYPE);
  if (
    !(contentType instanceof asn1js.ObjectIdentifier) ||
    contentType.valueBlock.toString() !== signed.encapContentInfo.eContentType
  ) {
    throw new BadCms();
  }
  const claimed = attribute(attrs, OID_MESSAGE_DIGEST);
  if (!(claimed instanceof asn1js.OctetString) || claimed.idBlock.isConstructed) throw new BadCms();
  const actual = await digestRanges(file, ranges, digest);
  if (!sameBytes(actual, claimed.valueBlock.valueHexView)) return new Verdict('digest-mismatch');

  if (!signer) return new Verdict('no-signer-certificate');
  const keyOid = signer.subjectPublicKeyInfo.algorithm.algorithmId;
  const keyFits =
    scheme.family === 'ecdsa' ? keyOid === OID_EC_PUBLIC_KEY : keyOid === OID_RSA || keyOid === OID_RSA_PSS;
  if (!keyFits) return new Verdict('signature-invalid');
  const ok = await engine.verifyWithPublicKey(
    info.signedAttrs.encodedValue,
    info.signature,
    signer.subjectPublicKeyInfo,
    info.signatureAlgorithm,
    scheme.hash,
  );
  return new Verdict(ok ? 'intact' : 'signature-invalid');
}

async function checkOne(file: Uint8Array, raw: RawSignature): Promise<{ row: SignatureRow; certs: CertificateRow[] }> {
  const row = blankRow(raw);
  if (raw.problem !== '') return { row: { ...row, detail: raw.problem }, certs: [] };
  if (!SUPPORTED_SUB_FILTERS.has(raw.subFilter))
    return { row: { ...row, status: 'unsupported', detail: 'sub-filter' }, certs: [] };
  const cms = raw.cms;
  if (!cms) return { row: { ...row, detail: 'bad-contents' }, certs: [] };
  const certs: CertificateRow[] = [];
  try {
    const verdict = await verifyOne(file, raw, cms, row, certs);
    return { row: { ...row, status: verdict.status, detail: verdict.detail }, certs };
  } catch {
    // Whatever pkijs, asn1js or WebCrypto threw (a RangeError from deep recursion included) ends this signature only.
    // Its text is never passed on, and nothing half-read about the signer is kept.
    return { row: { ...blankRow(raw), detail: 'bad-cms' }, certs: [] };
  }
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
  // One after another, so at most one copy of the signed bytes exists at a time.
  for (const raw of raws) {
    const { row, certs } = await checkOne(file, raw);
    signatures.push(row);
    certificates.push(...certs);
  }
  const summary =
    signatures.length === 0
      ? 'no-signatures'
      : signatures.every((s) => s.status === 'intact')
        ? 'all-intact'
        : 'problems';
  return { signatureCount: signatures.length, summary, signatures, certificates };
}
