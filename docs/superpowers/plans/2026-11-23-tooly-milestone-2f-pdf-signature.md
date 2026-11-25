# tooly Milestone 2F Implementation Plan: PDF signature checker and the parity close-out

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the last tool of the old list, `pdf-signature` (old slug `pdf-signature-checker`): for every signature in a PDF it says whether the signed bytes are intact and who signed, and it says plainly what it does not check. Then close Milestone 2: no pending slug is left.

**Architecture:** Two layers in `packages/core/src/pdfsig/`. An own, bounded reader finds signatures in the raw file bytes by their `/ByteRange` and takes the CMS blob from the gap the ranges leave (it never builds the PDF object tree). `pkijs` parses the CMS SignedData and the certificates and verifies the signature with WebCrypto. One async core function serves the browser, the API and the CLI through the existing binary-input contract (`file-base64` pattern), as a `heavy` mode. The generic form UI shows the result: no custom UI.

**Tech Stack:** unchanged, plus `pkijs`, `asn1js` (core).

**Spec:** `docs/superpowers/specs/2026-11-11-tooly-rewrite-design.md` (Validate row: "PDF signature (eIDAS)"). Roadmap: `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md` (2F). How tools are built: `docs/adding-a-tool.md`.

## Global Constraints

- **Clean-room, MIT.** Never open, copy or paraphrase it-tools source, tests or translations. Only the URL slug is reused. PDF and CMS behaviour comes from ISO 32000 (as publicly described), RFC 5652, RFC 5280 and ETSI EN 319 142-1; do not copy code or prose from any other project.
- **Owner's decisions (2026-11-23):** depth is "integrity plus signer details" (no trust decision, no revocation, no timestamp verification, no user-supplied roots); the tool runs in the browser, the API and the CLI; the file limit is 10 MiB (10,485,760 bytes); libraries are `pkijs` and its peer `asn1js` with an own PDF reader. **Nothing else is approved:** no PDF library, no other package. No licence exception and no fallback entry is approved; if one seems needed, stop and ask.
- **Dependencies:** exact pins of the newest version pnpm's 1-day release-age gate accepts (checked 2026-11-23: pkijs 4.0.1, asn1js 4.1.0, both BSD-3-Clause; transitive bytestreamjs 3.0.0 BSD-3-Clause, @peculiar/utils 4.1.1 MIT, @noble/hashes already in core). Never add `minimumReleaseAgeExclude`. Deny dependency build scripts. Read the installed package's types and docs (context7 or `node_modules`) before using its API. `pnpm pins:check` and `pnpm licenses:check` must pass.
- **No runtime network from browser-side code.** The CSP, auth and netguard are not touched. pkijs must never be given a way to fetch (no OCSP, no CRL, no AIA).
- **Core code is pure:** no DOM, no `Date.now()`, no `new Date()` without an argument, no `Math.random()`. The verdict never depends on today's date: a certificate's validity is compared with the signing time the signature claims, never with now. `globalThis.crypto.subtle` is allowed (as in `key-pair`). The web main thread never imports values from `@tooly/core`.
- **One answer everywhere.** Browser, API and CLI give the same output for the same file. Dates are written as UTC ISO 8601 (`2026-11-23T10:00:00Z`); names as RFC 4514 strings built by own code from the parsed attributes, never by a locale-dependent API.
- **The file is hostile.** Every offset and length read from the file is checked against the file length before use. No library exception reaches the caller: everything pkijs, asn1js or WebCrypto throws (including `RangeError` from deep recursion) is caught per signature and becomes that signature's `status`, never a failed run and never a crash. Library error texts are never passed on. Messages never contain file content.
- **Bounds in input units:** file at most 10,485,760 bytes; at most 25 `/ByteRange` matches (`too-many-signatures` above; lowered to 25 in Task 2 on measurement); one CMS blob at most 262,144 bytes after hex decoding (status `malformed` above); at most 100 certificates read per signature (added after the final review: the parser reads at most 1,048,576 bytes of signature data per call over the distinct gaps, `MAX_PARSED_CMS_BYTES`; a gap whose blob does not fit in what is left is `unsupported`, `too-complex`, and uses up nothing). These constants live in `packages/core/src/pdfsig/limits.ts` and the README quotes them. (changed after the final review: exceeding a size or complexity limit is `unsupported`; broken structure stays `malformed`)
- **Errors:** `ToolError` with a stable kebab-case `code` and the field name `data`; never a bare `Error` for something a user can cause. A PDF without signatures is a result (`signatureCount: 0`), not an error.
- **Privacy:** the file is never in `urlFields` or `persistFields`; nothing about it is stored. The e2e leak check covers it (signer name as the needle).
- **TDD:** failing test first, watch it fail for the right reason, then implement. Tests build their signed PDFs with the builder of Task 2; no test asserts wall-clock time except where a step says so, and then with a bound at least ten times the measured value.
- **i18n:** every new message in `en.json` and `de.json` with a real German translation. The tool description does not say where the tool runs.
- **Per task, before commit:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`; `pnpm openapi:write` when a manifest changed; the full `pnpm e2e` when a tool or UI changed. New libraries get `LIBRARIES` markers in `apps/web/scripts/check-build.ts` (grep the built chunk first) and must appear in the web `THIRD_PARTY_LICENSES.txt`.
- **Shared files:** never run a file-wide search-and-replace on `apps/web/messages/*.json`, `README.md` or a snapshot. `rm`, `mv`, `cp` are interactive in this shell: use `command rm` etc. Wrap long commands in `caffeinate -is`. Leave no process running. Do not start the podman machine.
- **Formatting:** Prettier, 120 characters. Comments explain why.
- **Commits:** conventional-commit style, at least one per task, on branch `milestone-2f`. No AI attribution lines (the commit hook rejects them). Never commit `.superpowers/`, `dist/` or Playwright output. Never push.

## Calls made while planning (please check)

| Call | Why | Cost if wrong |
|---|---|---|
| Signatures are found by scanning the raw bytes for `/ByteRange [a b c d]`; the CMS blob is whatever sits in the gap `[a+b, c)`, which must be exactly one hex string `<…>` | The gap is the only place the signature can be without being signed itself, so reading it from the gap cannot disagree with the ranges (the usual signature-wrapping trick moves `/Contents` elsewhere). No object tree, no xref, no decompression | A `/ByteRange` inside a compressed object stream is not seen (a real signature cannot be there); a crafted `/ByteRange` in a comment or string is listed as a signature even though a PDF viewer would not show it. The README says so |
| The tool does not say which signature a PDF viewer displays, and reads no `/Reason`, `/Location`, `/Name` or field names | That needs the object tree and PDF string decoding | Less detail than a viewer's signature panel |
| Supported `/SubFilter`: `adbe.pkcs7.detached`, `ETSI.CAdES.detached`. Listed but not checked (`status: unsupported`): `adbe.pkcs7.sha1`, `adbe.x509.rsa_sha1`, `ETSI.RFC3161` (document timestamp), anything else | The two detached forms are what current signing software writes | Old SHA-1 style signatures and document timestamps are named, not verified |
| Algorithms are what WebCrypto has in every browser and in Node: RSA PKCS#1 v1.5, RSA-PSS, ECDSA P-256/P-384/P-521, with SHA-1 (flagged weak), SHA-256, SHA-384, SHA-512. Everything else is `unsupported` | No second crypto library; the same answer in all three places | Brainpool curves (some German signature cards) and Ed25519/Ed448 signatures are named, not verified |
| "Covers the whole file" means the ranges start at 0 and end at the last byte. A signature that does not is reported with the number of bytes added after it, as information, not as a failure | A second signature or a form fill-in legitimately appends an incremental update; only the last signature covers everything | A file changed after its last signature is shown as "intact, N bytes added afterwards", which the user must read. The page note explains it |
| Certificate validity is compared with the signed `signingTime` attribute; without one the answer is `unknown` | The core has no clock, and "valid today" is the wrong question for an old contract | A signer can claim any signing time; the note says the time is the signer's claim |
| The API keeps `MAX_BODY_BYTES` at its default of 1 MiB; larger PDFs through the API need the operator to raise it (docs say 11 MiB for a 10 MiB file) | Raising the default would raise it for every endpoint; `encrypt` already documents the same rule | Out of the box the API refuses PDFs above about 1 MiB with 413; web and CLI take 10 MiB |
| The schema example is a committed 2 to 3 kB signed PDF (ECDSA P-256, self-signed test certificate, subject `CN=Tooly Test Signer`), generated once by the builder | The smoke tests and the OpenAPI example need a fixed input | A test key's signature is in the repo; the private key is not kept |
| Three small wrong-output cases from the 2E reviews are fixed in Task 4 | They were found after 2E's single fix wave | — |

## Review Focus

Inputs the spec implies that are most likely to bite. Each has a test in the task named.

1. **A file changed after signing.** One byte flipped inside the signed range gives `digest-mismatch`; bytes appended give `intact` with `bytesAfter > 0` and `coversWholeFile: false` (Task 2).
2. **A moved or forged `/Contents`.** Ranges whose gap is not exactly one hex string, ranges out of bounds, overlapping, negative or not ordered: `malformed`, never an exception and never a read outside the file (Task 1).
3. **Hostile DER.** 10,000 levels of nested constructed elements, nested OCTET STRINGs, an indefinite length that never ends, a length field of 2^31: status `malformed` within the time bound, the worker survives (Tasks 2 and 3). (changed after the final review: exceeding a size or complexity limit is `unsupported`; broken structure stays `malformed`)
4. **Two signatures.** The first covers part of the file, the second all of it; both `intact`, each with its own signer (Task 2).
5. **Not a PDF, or a 10 MiB file without signatures.** `not-a-pdf` for the first; `signatureCount: 0` for the second within the pool's limits (Tasks 1 and 3).

---

### Task 1: The byte-range reader

**Files:**
- Create: `packages/core/src/pdfsig/limits.ts`, `packages/core/src/pdfsig/byteRange.ts`, `packages/core/src/pdfsig/byteRange.test.ts`

**Interfaces:**
- Produces:

```ts
// limits.ts
export const MAX_PDF_BYTES = 10_485_760;
export const MAX_SIGNATURES = 25; // (lowered to 25 in Task 2 on measurement)
export const MAX_CMS_BYTES = 262_144;
export const MAX_CERTIFICATES = 100;

// byteRange.ts
export interface RawSignature {
  /** Order of appearance in the file, from 1. */
  index: number;
  /** The /SubFilter name without the slash, or '' when none is found in the same dictionary. */
  subFilter: string;
  /** The two signed ranges as [start, end) pairs, or null when the ranges are unusable. */
  ranges: readonly [readonly [number, number], readonly [number, number]] | null;
  /** The DER or BER bytes from the gap, trailing zero padding removed; null when the gap is not one hex string. */
  cms: Uint8Array | null;
  /** Why ranges or cms is null: 'bad-range' | 'bad-contents' | 'contents-too-large'; '' when both are set. */
  problem: '' | 'bad-range' | 'bad-contents' | 'contents-too-large';
  coversWholeFile: boolean;
  /** Bytes of the file after the end of the second range; 0 when ranges is null. */
  bytesAfter: number;
}
export function findSignatures(file: Uint8Array): RawSignature[];
```

- Throws `ToolError`: `not-a-pdf` (no `%PDF-` in the first 1,024 bytes), `file-too-large` (above `MAX_PDF_BYTES`), `too-many-signatures` (more than `MAX_SIGNATURES` matches). All with field `data`.

- [ ] **Step 1: Failing tests** in `byteRange.test.ts`, on bytes built in the test from strings (a helper `pdfWith(dict: string, …)` that writes `%PDF-1.7\n`, the given text and computes real offsets):
  - one well-formed signature: `ranges` equal the written offsets, `cms` equals the bytes encoded in the hex string, `coversWholeFile: true`, `bytesAfter: 0`
  - whitespace forms `/ByteRange[0 10 20 5]`, `/ByteRange [ 0 10 20 5 ]`, line breaks between the numbers: accepted
  - hex string with whitespace and lower-case digits inside: accepted; an odd number of digits: `bad-contents`
  - trailing zero padding is removed by reading the outer DER/BER length, not by stripping zero bytes (a blob whose last real byte is `00` keeps it; an indefinite-length blob keeps everything up to its end-of-contents)
  - gap that holds `(literal)` instead of `<hex>`, or `<hex>` plus other bytes: `bad-contents`
  - ranges: first start not 0, second range before the first, overlap, `b` or `d` larger than the file, a number above 2^53, a negative number, three or five numbers: `bad-range`, `cms: null`, nothing thrown
  - appended bytes after the second range: `coversWholeFile: false`, `bytesAfter` = their count
  - `/SubFilter /ETSI.CAdES.detached` before or after `/ByteRange` in the same `<< … >>`: read; none: `''`; a name with `#20` escapes is returned decoded
  - 51 matches (lowered to 25 in Task 2): `too-many-signatures`; no `%PDF-`: `not-a-pdf`; `MAX_PDF_BYTES + 1` bytes: `file-too-large`
  - a file with no `/ByteRange`: `[]`
  - property test (fast-check, as elsewhere in core): random bytes with `%PDF-` prepended and random `/ByteRange [...]` texts inserted never throw anything but the three `ToolError` codes
- [ ] **Step 2: Run** `pnpm --filter @tooly/core test byteRange` — fails: module missing.
- [ ] **Step 3: Implement.** One forward pass for the token `/ByteRange` (byte compare, no regex over the whole file, no string conversion of the file). The dictionary around a match is found by scanning back to the nearest `<<` and forward to the matching `>>` within 4,096 bytes on each side, only to read `/SubFilter`; if that fails, `subFilter` is `''`. Hex decoding is a loop with a size check before allocating (`contents-too-large` above `2 * MAX_CMS_BYTES` hex digits).
- [ ] **Step 4: Run** — passes. Run the whole core suite.
- [ ] **Step 5: Commit** `feat(core): find PDF signatures by their byte ranges`.

### Task 2: Verifying a signature

**Files:**
- Modify: `packages/core/package.json` (pkijs, asn1js, exact pins), `packages/core/src/index.ts`, `.github/dependabot.yml` only if the existing rules need the new names
- Create: `packages/core/src/pdfsig/verify.ts`, `packages/core/src/pdfsig/names.ts`, `packages/core/src/pdfsig/verify.test.ts`, `packages/core/src/pdfsig/names.test.ts`, `packages/core/src/pdfsig/signedPdfBuilder.ts` (test support, not exported from the index), `packages/core/src/pdfsig/exampleSignedPdf.ts` (generated bytes as a Base64 constant), `scripts/write-example-signed-pdf.ts`

**Interfaces:**
- Consumes: `findSignatures`, the limits.
- Produces:

```ts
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
  signer: string; // RFC 4514 subject of the signer certificate, '' when unknown
  issuer: string;
  serial: string; // lower-case hex without separators
  signingTime: string; // signed attribute as UTC ISO 8601, '' when absent
  validAtSigningTime: 'yes' | 'no' | 'unknown';
  digestAlgorithm: string; // 'SHA-256' …, or the dotted OID when unknown
  signatureAlgorithm: string; // 'RSA PKCS#1 v1.5' | 'RSA-PSS' | 'ECDSA P-256' …, or the dotted OID
  weakDigest: boolean; // true for SHA-1
  selfSigned: boolean; // subject equals issuer and the signature verifies with its own key
  timestampToken: boolean; // an unsigned signature-time-stamp attribute is present (not verified)
}
export interface CertificateRow {
  signature: number; // SignatureRow.index
  role: 'signer' | 'other';
  subject: string;
  issuer: string;
  serial: string;
  validFrom: string;
  validTo: string;
  sha256: string; // fingerprint of the DER, lower-case hex
}
export interface PdfSignatureReport {
  signatureCount: number;
  summary: 'no-signatures' | 'all-intact' | 'problems';
  signatures: SignatureRow[];
  certificates: CertificateRow[];
}
export function checkPdfSignatures(file: Uint8Array): Promise<PdfSignatureReport>;

// names.ts
/** RFC 4514 string of a parsed name: most specific RDN first, values escaped, unknown types as dotted OIDs. */
export function distinguishedName(rdns: readonly { type: string; value: string }[][]): string;

// signedPdfBuilder.ts (tests and the fixture script only)
export interface BuildOptions {
  algorithm: 'ECDSA-P256' | 'RSA-2048' | 'RSA-PSS-2048';
  digest?: 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512';
  subject?: string; // common name
  signingTime?: Date | null; // null: no attribute
  notBefore?: Date;
  notAfter?: Date;
  subFilter?: string;
  includeCertificate?: boolean;
}
export function buildSignedPdf(options: BuildOptions, base?: Uint8Array): Promise<Uint8Array>; // base: sign an incremental update of an already signed file
```

- [ ] **Step 1: Add the two packages** with exact pins; run `pnpm pins:check` and `pnpm licenses:check`. If either needs an exception or a fallback entry, stop and report.
- [ ] **Step 2: Builder and its own test.** `buildSignedPdf` writes a minimal one-page PDF with a signature dictionary, a `/Contents` placeholder of 8,192 hex digits and real `/ByteRange` offsets, generates a key pair and a self-signed certificate with WebCrypto and pkijs, and fills in a detached CMS SignedData with the signed attributes content-type, message-digest and (unless `null`) signing-time. Test: `findSignatures` on its output returns one usable signature.
- [ ] **Step 3: Failing tests** in `verify.test.ts`:
  - each of the three algorithms with SHA-256, and ECDSA with SHA-384 and SHA-512: `status: 'intact'`, `summary: 'all-intact'`, `coversWholeFile: true`, the names, serial, dates and `signatureAlgorithm` equal what the builder was given
  - SHA-1: `intact` with `weakDigest: true`
  - one byte flipped in the first range, and one in the second: `digest-mismatch`, `summary: 'problems'`
  - one byte flipped inside the CMS signature value: `signature-invalid`; inside the message-digest attribute: `digest-mismatch`
  - bytes appended: `intact`, `coversWholeFile: false`, `bytesAfter` equals the count
  - two signatures (builder with `base`): two rows, both `intact`, first `coversWholeFile: false`, second `true`, two different signers, `certificates` rows carry the right `signature` number
  - `includeCertificate: false`: `no-signer-certificate`
  - `signingTime` before `notBefore` or after `notAfter`: `validAtSigningTime: 'no'`; inside: `'yes'`; `null`: `'unknown'` and `signingTime: ''`
  - `subFilter: 'adbe.pkcs7.sha1'` and `'ETSI.RFC3161'`: `unsupported`, `detail: 'sub-filter'`, no verification attempted
  - CMS replaced by: random bytes; a valid DER that is not SignedData; SignedData with two SignerInfos (`detail: 'signer-count'`); 10,000 nested `30 80` headers; 2,000 nested OCTET STRINGs; a length of `84 7f ff ff ff`; an indefinite length without end: each gives `malformed` with `detail: 'bad-cms'` (or `signer-count`), the promise resolves, and the next signature in the same file is still checked
  - a PDF without signatures: `{ signatureCount: 0, summary: 'no-signatures', signatures: [], certificates: [] }`
  - the report never depends on the clock: run one case under `vi.setSystemTime` at two dates 30 years apart and compare
  - `names.test.ts`: order, escaping of `,+"\<>;` and leading `#` or space, a multi-valued RDN joined with `+`, an unknown type as `2.5.4.99=…`
- [ ] **Step 4: Run** — fails: module missing.
- [ ] **Step 5: Implement `checkPdfSignatures`.** Per raw signature, inside one `try`/`catch` that maps anything thrown to `malformed`/`bad-cms`: parse with asn1js and `pkijs.ContentInfo`/`SignedData`; require exactly one SignerInfo; find its certificate among the embedded ones by issuer-and-serial or subject key identifier; digest the two ranges with `crypto.subtle.digest` (concatenate once; the copy is at most 10 MiB); compare with the message-digest attribute in constant shape (same length, byte compare); verify the signature over the DER of the signed attributes with the certificate's key through pkijs with chain checking off and no network callbacks. A signature without signed attributes is `unsupported`/`sub-filter` for the two detached forms (they require them). Map OIDs to the names in the table of this plan; unknown OIDs are `unsupported`. Read at most `MAX_CERTIFICATES` certificates. Do the work for the signatures one after another, not in parallel, so memory stays at one copy of the file.
- [ ] **Step 6: Run** — passes. Then measure and write into the report: time and peak old-generation heap for (a) a 10 MiB file with one RSA signature, (b) 50 signatures (lowered to 25 in Task 2) of 262,144-byte hostile CMS each (the worst accepted input by count). Use `node --max-old-space-size=256`. If (b) is above 2 s or either is above 128 MB of old generation, lower `MAX_CMS_BYTES` or `MAX_SIGNATURES` to measured safe values and say so; do not add a pre-scan of the DER to estimate cost.
- [ ] **Step 7: Example fixture.** `scripts/write-example-signed-pdf.ts` calls the builder (ECDSA P-256, SHA-256, subject `Tooly Test Signer`, fixed dates 2026-01-01 to 2036-01-01, signing time 2026-11-23T10:00:00Z, placeholder of 2,048 hex digits) and writes `exampleSignedPdf.ts`. Run it once, commit the result, and add a test that the committed bytes give `all-intact` with that signer. The private key is not written anywhere.
- [ ] **Step 8: Commit** `feat(core): verify the signatures of a PDF`.

### Task 3: The tool in the web app, the API and the CLI

**Files:**
- Create: `packages/tools/src/tools/pdf-signature/schema.ts`, `tool.ts`, `tool.test.ts`
- Modify: `packages/tools/src/index.ts` (and the generated registries the tool generator edits), `packages/tools/src/legacySlugs.ts` and its test (pending 1 → 0), `apps/web/messages/en.json`, `de.json`, `apps/web/scripts/check-build.ts` (`LIBRARIES`), `apps/web/scripts/notices.ts` only if a package is not found by the module graph, `apps/server/src/test/pool.test.ts`, `apps/server/src/test/contract.test.ts`, the e2e drivers and `tests/e2e/specs/{smoke,secrets,network,aliases}.spec.ts`, `packages/cli` tests, `README.md`, `docs/security-model.md`, `docs/api.md`, `docs/configuration.md`

**Interfaces:**
- Consumes: `checkPdfSignatures`, `PdfSignatureReport`, `MAX_PDF_BYTES`, the example bytes.
- Produces: tool `pdf-signature`, mode `check`:

```ts
input: v.object({ data: v.pipe(bytes(), v.maxLength(MAX_PDF_BYTES)) })  // the form needs maxLength for the file picker
output: the PdfSignatureReport shape with picklists for status, summary, role, validAtSigningTime
runsOn: 'browser', heavy: true, binary: { input: 'data' }, ui: { run: 'submit' }
slug 'pdf-signature', name 'PDF signature checker', category 'validate',
description: 'Check whether the signatures in a PDF still match its content and show who signed.',
aliases: [{ slug: 'pdf-signature-checker', mode: 'check' }]
```

- [ ] **Step 1: Failing tests.** `tool.test.ts`: the example gives `all-intact`; a text file gives `not-a-pdf`; `MAX_PDF_BYTES + 1` bytes are refused by the schema. `manifests.test.ts` and `legacySlugs.test.ts` expectations (pending count 0, the alias resolves).
- [ ] **Step 2: Manifest** with the generator (`docs/adding-a-tool.md`), then the schema and `withRun`. `pnpm openapi:write`.
- [ ] **Step 3: Messages (EN and DE).** Labels for every output column and every `status`, `detail`, `summary` and `validAtSigningTime` value if the form translates values; otherwise a legend in the page note. The page note must say, in plain words: what "intact" means; that bytes added after a signature are normal for a second signature and suspicious after the last one; that the signing time is the signer's own claim; and **what is not checked: whether the signer's certificate is trusted or qualified (eIDAS trusted lists), whether it was revoked, timestamp tokens, and which signature a PDF viewer shows.** The German text says the same.
- [ ] **Step 4: Build checks.** `pnpm build`; grep the web chunk that holds pkijs for a stable marker of pkijs and of asn1js; add both to `LIBRARIES`; the web notice must name pkijs, asn1js, bytestreamjs and @peculiar/utils. The tool's code must be in the worker chunk only (the existing bundle check for main-thread imports must pass unchanged).
- [ ] **Step 5: Server.** `pool.test.ts`: the example runs in the pool; a PDF whose CMS is 10,000 nested constructed headers returns 200 with `malformed` and the same worker answers the next call; a 1 MiB PDF without signatures returns `signatureCount: 0`. `contract.test.ts`: the mode is in the API with a binary request. With the default `MAX_BODY_BYTES` a 2 MiB body gets 413 (`payload-too-large`): assert it, so the documented behaviour is pinned. No config default changes.
- [ ] **Step 6: CLI.** A test that `tooly pdf-signature check --data @file` prints the report and exits 0 for an intact file and for a tampered one (a tampered signature is a result, not a failure), and non-zero for `not-a-pdf`.
- [ ] **Step 7: e2e.** A driver that uploads the example through the file picker; smoke (root and subpath, both locales through the alias spec); `secrets.spec.ts`: after a run the signer name `Tooly Test Signer` is in the result and in neither URL, storage nor history, and nowhere after a reload; `network.spec.ts`: no request leaves the page during a run. One e2e test uploads a tampered copy and sees the `digest-mismatch` label.
- [ ] **Step 8: Docs.** README: tools table, "Old URLs" row, Known limits (the four limits, supported sub-filters and algorithms, the not-checked list, the `/ByteRange`-in-a-comment limit, the API body limit with `MAX_BODY_BYTES=11534336` for 10 MiB files). `docs/security-model.md`: the file is hostile input; how the reader bounds every offset; that library exceptions are contained per signature; the measured worst case from Task 2. `docs/api.md` and `docs/configuration.md`: the body-limit note next to the existing one for `encrypt`.
- [ ] **Step 9: Run everything** (chain, `openapi:write` with no diff left, `pins:check`, `licenses:check`, full e2e). Commit `feat: PDF signature checker`.

### Task 4: Close-out of Milestone 2

**Files:**
- Modify: `packages/core/src/containers/{words.ts,options.ts}` and tests, `packages/core/src/qr/qr.ts` and test, `packages/tools/src/tools/qr/schema.ts`, `tests/e2e/specs/aliases.spec.ts`, `README.md`, `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md`

- [ ] **Step 1: Carried from the 2E reviews (test first, one commit each).**
  - `docker run -v $( pwd ):/x app` and `-v $(dirname $0):/x app`: an unquoted command substitution that contains whitespace is one shell word. The splitter must not cut it; the whole command is refused with `invalid-command` (the tool cannot express it), instead of writing a service named `pwd`.
  - `` -v '`pwd`'"$(pwd)":/a `` : a literal `` `pwd` `` in the same word as a live substitution must not be rewritten to `${PWD}`. Track the live spans, not one flag per word; if that is not a small change, skip such a volume and name it under `ignored`.
  - Wi-Fi password length: the minimum (8) and the maximum (63) count the same unit. Use code points for both and state it in the schema message.
- [ ] **Step 2: Parity.** `PENDING_LEGACY_SLUGS` is `[]` and the test pins 0. The alias e2e spec covers every slug of `legacySlugs.ts` in both locales (it already loops over the list; assert the count it visited equals the list length). README "Old URLs": every old slug has a row; add a sentence that the list is complete.
- [ ] **Step 3: Roadmap.** 2F marked done with this plan's file name; the rules section says the pending list is empty; Milestone 2 is marked complete.
- [ ] **Step 4: Sizes and notices.** First-load JS of a page that does not use the tool (`codec.html`) against `main` before this branch: unchanged within 1 KiB (pkijs must not reach a shared chunk). Report the size of the worker chunk that holds pkijs.
- [ ] **Step 5: Final checks.** The chain, `pins:check`, `licenses:check`, `openapi:write` (no diff), full e2e. Commit `docs: close out Milestone 2`.
