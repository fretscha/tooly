// Run with `pnpm vendor:scalar <version>`. Node strips the types, so this file must stay erasable TypeScript and
// use only Node built-ins. It never installs anything: the tarball is fetched with `npm pack`, which resolves no
// dependencies and runs no lifecycle scripts (--ignore-scripts), and is verified before a byte is used.
// Network access: the npm registry and raw.githubusercontent.com (for the licence text) only.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { scanBanners, uncoveredLicenseMarkers, type Banner } from './lib/banners.ts';

const PACKAGE = '@scalar/api-reference';
const BUNDLE = 'dist/browser/standalone.js';
const MIN_AGE_DAYS = 2;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const REPOSITORY = 'https://github.com/scalar/scalar';
const RAW_BASE = 'https://raw.githubusercontent.com/scalar/scalar';
const MAX_LICENCE_BYTES = 20_000;
const target = new URL('../apps/server/vendor/scalar/', import.meta.url);

const MANUAL = 'Obtain the MIT licence text of the upstream repository for this version manually, then vendor by hand.';

function npm(args: string[]): string {
  return execFileSync('npm', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** Minimal ustar reader: the entries of a gzipped tarball as path -> bytes, regular files only. */
function readTar(archive: Buffer): Map<string, Buffer> {
  const tar = gunzipSync(archive);
  const files = new Map<string, Buffer>();
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const text = (from: number, to: number) => header.toString('utf8', from, to).replace(/\0.*$/s, '');
    const name = text(0, 100);
    const prefix = text(345, 500);
    const size = Number.parseInt(text(124, 136).trim() || '0', 8);
    const type = String.fromCharCode(header[156] ?? 0);
    const start = offset + 512;
    if (type === '0' || type === '\0') {
      files.set(prefix === '' ? name : `${prefix}/${name}`, tar.subarray(start, start + size));
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  return files;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normaliseRepository(url: string): string {
  return url.replace(/^git\+/, '').replace(/\.git$/, '');
}

/**
 * The commit a version was built from: the registry's gitHead when present, otherwise the commit named by the
 * package's SLSA provenance, provided the statement is about exactly this tarball.
 *
 * WHY the signature chain is not verified (that would need a Sigstore dependency): the attestation is only used to
 * locate the licence text of an artifact whose integrity is already pinned by dist.integrity. A forged attestation
 * therefore cannot change the vendored code; at worst it points at another commit's LICENSE, which the content
 * checks (MIT wording) and review of the vendoring commit bound.
 */
async function findSourceCommit(
  spec: string,
  version: string,
  tarballSha512Hex: string,
): Promise<{ commit: string; from: 'gitHead' | 'provenance' }> {
  // npm prints nothing for a field the version lacks, and a bare JSON string for a single field.
  const view = (field: string): unknown => {
    const out = npm(['view', spec, field, '--json']).trim();
    return out === '' ? undefined : JSON.parse(out);
  };
  const repositoryUrl = view('repository.url');
  const repository = typeof repositoryUrl === 'string' ? normaliseRepository(repositoryUrl) : '';
  if (repository !== REPOSITORY) {
    throw new Error(`${spec}: repository is "${repository}", expected ${REPOSITORY}. ${MANUAL}`);
  }
  const gitHead = view('gitHead');
  if (typeof gitHead === 'string' && COMMIT_PATTERN.test(gitHead)) return { commit: gitHead, from: 'gitHead' };

  const url = `https://registry.npmjs.org/-/npm/v1/attestations/${encodeURIComponent(PACKAGE)}@${version}`;
  const response = await fetch(url, { redirect: 'error' });
  if (response.status !== 200) {
    throw new Error(`${spec}: no gitHead and no provenance (HTTP ${String(response.status)}). ${MANUAL}`);
  }
  const body: unknown = await response.json();
  const attestations = isRecord(body) && Array.isArray(body['attestations']) ? (body['attestations'] as unknown[]) : [];
  for (const attestation of attestations) {
    if (!isRecord(attestation) || typeof attestation['predicateType'] !== 'string') continue;
    if (!attestation['predicateType'].startsWith('https://slsa.dev/provenance/')) continue;
    const envelope = isRecord(attestation['bundle']) ? attestation['bundle']['dsseEnvelope'] : undefined;
    const payload = isRecord(envelope) ? envelope['payload'] : undefined;
    if (typeof payload !== 'string') continue;
    const statement: unknown = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
    if (!isRecord(statement) || !Array.isArray(statement['subject']) || !isRecord(statement['predicate'])) continue;
    const matchesTarball = (statement['subject'] as unknown[]).some(
      (subject) => isRecord(subject) && isRecord(subject['digest']) && subject['digest']['sha512'] === tarballSha512Hex,
    );
    if (!matchesTarball) throw new Error(`${spec}: the provenance subject does not match the downloaded tarball.`);
    const definition = statement['predicate']['buildDefinition'];
    if (!isRecord(definition)) continue;
    const workflow = isRecord(definition['externalParameters'])
      ? definition['externalParameters']['workflow']
      : undefined;
    if (!isRecord(workflow) || workflow['repository'] !== REPOSITORY) {
      throw new Error(`${spec}: the provenance names a different source repository. ${MANUAL}`);
    }
    const dependencies = Array.isArray(definition['resolvedDependencies'])
      ? (definition['resolvedDependencies'] as unknown[])
      : [];
    for (const dependency of dependencies) {
      if (!isRecord(dependency) || typeof dependency['uri'] !== 'string' || !isRecord(dependency['digest'])) continue;
      const commit = dependency['digest']['gitCommit'];
      const repo = normaliseRepository(dependency['uri'].split('@')[0] ?? '');
      if (repo === REPOSITORY && typeof commit === 'string' && COMMIT_PATTERN.test(commit)) {
        return { commit, from: 'provenance' };
      }
    }
  }
  throw new Error(`${spec}: neither gitHead nor a usable provenance statement names a source commit. ${MANUAL}`);
}

/** Reads the body but stops as soon as it is larger than the cap, whatever Content-Length claims. */
async function readCapped(response: Response, url: string): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (response.body === null || declared > MAX_LICENCE_BYTES) throw new Error(`${url}: missing or oversized body.`);
  const chunks: Uint8Array[] = [];
  let total = 0;
  // Leaving the loop by throwing cancels the stream, so nothing past the cap is downloaded.
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.length;
    if (total > MAX_LICENCE_BYTES) throw new Error(`${url}: larger than ${String(MAX_LICENCE_BYTES)} bytes.`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchLicence(commit: string): Promise<{ text: string; url: string }> {
  const url = `${RAW_BASE}/${commit}/LICENSE`;
  const response = await fetch(url, { redirect: 'error' });
  if (response.status !== 200) throw new Error(`${url}: HTTP ${String(response.status)}. ${MANUAL}`);
  const text = await readCapped(response, url);
  if (!text.includes('MIT License') || !text.includes('Permission is hereby granted')) {
    throw new Error(`${url}: does not look like the MIT licence text. ${MANUAL}`);
  }
  return { text, url };
}

function noticesFile(version: string, banners: Banner[]): string {
  return [
    '# Third-party notices',
    '',
    `The vendored standalone.js (${PACKAGE}@${version}) embeds third-party libraries. Their licence banners are`,
    'preserved inside the bundle; the banners found there are listed below, generated by `pnpm vendor:scalar`.',
    'The licence of the package itself is in LICENSE.',
    '',
    ...banners.flatMap((banner) => ['```text', banner.text, '```', '']),
  ].join('\n');
}

async function main(): Promise<void> {
  const version = process.argv[2] ?? '';
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(`usage: node scripts/vendor-scalar.ts <version>  (version must match ${String(VERSION_PATTERN)})`);
  }
  const spec = `${PACKAGE}@${version}`;

  const integrity = JSON.parse(npm(['view', spec, 'dist.integrity', '--json'])) as string;
  const times = JSON.parse(npm(['view', PACKAGE, 'time', '--json'])) as Record<string, string>;
  const publishedAt = times[version];
  if (publishedAt === undefined) throw new Error(`${spec}: no publish date in the registry`);
  const ageDays = (Date.now() - new Date(publishedAt).getTime()) / 86_400_000;
  if (ageDays < MIN_AGE_DAYS) {
    throw new Error(
      `${spec} was published ${ageDays.toFixed(1)} days ago; refusing versions younger than ${String(MIN_AGE_DAYS)} days`,
    );
  }

  const work = mkdtempSync(join(tmpdir(), 'vendor-scalar-'));
  const parent = new URL('../', target);
  mkdirSync(parent, { recursive: true });
  // Next to the target, so that the renames below stay on one file system.
  const staging = mkdtempSync(join(parent.pathname, '.vendor-scalar-'));
  try {
    npm(['pack', spec, '--pack-destination', work, '--ignore-scripts', '--json']);
    const tarball = readFileSync(join(work, `${PACKAGE.replace('@', '').replace('/', '-')}-${version}.tgz`));
    const actual = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;
    if (actual !== integrity) {
      throw new Error(`${spec}: tarball integrity ${actual} does not match the registry's ${integrity}`);
    }

    const files = readTar(tarball);
    const bundle = files.get(`package/${BUNDLE}`);
    if (bundle === undefined) throw new Error(`${spec}: ${BUNDLE} is missing`);

    // Everything that can fail (network, content checks) happens before the first byte is written.
    const shipped = [...files.keys()].find((name) => /^package\/(LICEN[SC]E|COPYING)(\.[a-z]+)?$/i.test(name));
    let licence: { text: string; url: string } | undefined;
    let source: { commit: string; from: 'gitHead' | 'provenance' } | undefined;
    if (shipped === undefined) {
      source = await findSourceCommit(spec, version, createHash('sha512').update(tarball).digest('hex'));
      licence = await fetchLicence(source.commit);
    }
    const licenceText =
      shipped === undefined ? (licence?.text ?? '') : (files.get(shipped) ?? Buffer.alloc(0)).toString('utf8');

    const banners = scanBanners(bundle.toString('utf8'));
    // A banner shape the scan does not recognise must stop the run rather than give an incomplete notices file.
    const uncovered = uncoveredLicenseMarkers(bundle.toString('utf8'), banners);
    if (uncovered.length > 0) {
      throw new Error(
        `${spec}: ${String(uncovered.length)} "@license" marker(s) are not in a recognised banner (offsets ${uncovered.join(', ')}).`,
      );
    }

    // Recorded so that `pnpm licenses:check` can verify the vendored file's licence without a package tree.
    const manifest = JSON.parse((files.get('package/package.json') ?? Buffer.alloc(0)).toString('utf8') || '{}') as {
      license?: unknown;
    };
    if (typeof manifest.license !== 'string' || manifest.license === '') {
      throw new Error(`${spec}: package.json declares no licence.`);
    }

    const record = {
      package: PACKAGE,
      version,
      license: manifest.license,
      file: BUNDLE,
      sha256: createHash('sha256').update(bundle).digest('hex'),
      tarballIntegrity: integrity,
      publishedAt,
      ...(licence === undefined || source === undefined
        ? {}
        : { licenseSource: licence.url, sourceCommit: source.commit, sourceCommitFrom: source.from }),
    };
    const outputs: Array<[string, string | Buffer]> = [
      ['standalone.js', bundle],
      ['LICENSE', licenceText],
      ['THIRD_PARTY_NOTICES.md', noticesFile(version, banners)],
      ['VENDORED.json', `${JSON.stringify(record, null, 2)}\n`],
    ];
    for (const [name, content] of outputs) writeFileSync(join(staging, name), content);
    mkdirSync(target, { recursive: true });
    for (const [name] of outputs) renameSync(join(staging, name), new URL(name, target));
    console.log(`[vendor-scalar] wrote ${target.pathname} (${record.sha256})`);
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(staging, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(`[vendor-scalar] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
