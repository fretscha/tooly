import * as v from 'valibot';
import { bytes, defineModeSpec, defineToolSpec } from '../../contract.ts';
import { EXAMPLE_PDF_BASE64 } from './example.ts';

// Core's MAX_PDF_BYTES (10 MiB), repeated because a schema may not import a core value; tool.test.ts compares them.
export const MAX_PDF_BYTES = 10_485_760;

const SIGNATURE_STATUSES = [
  'intact',
  'digest-mismatch',
  'signature-invalid',
  'no-signer-certificate',
  'unsupported',
  'malformed',
] as const;

const signatureRow = v.object({
  index: v.number(),
  status: v.picklist(SIGNATURE_STATUSES),
  detail: v.string(),
  subFilter: v.string(),
  coversWholeFile: v.boolean(),
  bytesAfter: v.number(),
  signer: v.string(),
  issuer: v.string(),
  serial: v.string(),
  signingTime: v.string(),
  validAtSigningTime: v.picklist(['yes', 'no', 'unknown']),
  digestAlgorithm: v.string(),
  signatureAlgorithm: v.string(),
  weakDigest: v.boolean(),
  selfSigned: v.boolean(),
  timestampToken: v.boolean(),
});

const certificateRow = v.object({
  signature: v.number(),
  role: v.picklist(['signer', 'other']),
  subject: v.string(),
  issuer: v.string(),
  serial: v.string(),
  validFrom: v.string(),
  validTo: v.string(),
  sha256: v.string(),
});

// Core's PdfSignatureReport; tool.test.ts checks that the two types are equal.
const report = v.object({
  signatureCount: v.number(),
  summary: v.picklist(['no-signatures', 'all-intact', 'problems']),
  signatures: v.array(signatureRow),
  certificates: v.array(certificateRow),
});

const decodeBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const checkModeSpec = defineModeSpec({
  id: 'check',
  title: 'Check signatures',
  // The form's file picker needs the bound as v.maxLength.
  input: v.object({ data: v.pipe(bytes(), v.maxLength(MAX_PDF_BYTES)) }),
  output: report,
  runsOn: 'browser',
  // Hashing a 10 MiB file once per signature and parsing up to 25 CMS blobs takes about a second at the limits.
  heavy: true,
  binary: { input: 'data' },
  ui: { run: 'submit' },
  example: { data: decodeBase64(EXAMPLE_PDF_BASE64) },
});

export const pdfSignatureSpec = defineToolSpec({
  slug: 'pdf-signature',
  name: 'PDF signature checker',
  description: 'Check whether the signatures in a PDF still match its content and show who signed.',
  category: 'validate',
  keywords: [
    'pdf',
    'signature',
    'signed',
    'digital signature',
    'cms',
    'pkcs7',
    'pades',
    'cades',
    'certificate',
    'eidas',
  ],
  aliases: [{ slug: 'pdf-signature-checker', mode: 'check' }],
  modes: [checkModeSpec],
});
