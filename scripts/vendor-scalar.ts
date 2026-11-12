// Run with `pnpm vendor:scalar <version>`. Node strips the types, so this file must stay erasable TypeScript and
// use only Node built-ins. It never installs anything: the tarball is fetched with `npm pack`, which resolves no
// dependencies and runs no lifecycle scripts (--ignore-scripts), and is verified before a byte is used.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const PACKAGE = '@scalar/api-reference';
const BUNDLE = 'dist/browser/standalone.js';
const MIN_AGE_DAYS = 2;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const target = new URL('../apps/server/vendor/scalar/', import.meta.url);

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
    const name = header.toString('utf8', 0, 100).replace(/\0.*$/s, '');
    const prefix = header.toString('utf8', 345, 500).replace(/\0.*$/s, '');
    const size = Number.parseInt(header.toString('utf8', 124, 136).replace(/\0.*$/s, '').trim() || '0', 8);
    const type = String.fromCharCode(header[156] ?? 0);
    const start = offset + 512;
    if (type === '0' || type === '\0')
      files.set(prefix === '' ? name : `${prefix}/${name}`, tar.subarray(start, start + size));
    offset = start + Math.ceil(size / 512) * 512;
  }
  return files;
}

function main(): void {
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
  try {
    npm(['pack', spec, '--pack-destination', work, '--ignore-scripts', '--json']);
    const tarball = readFileSync(join(work, `${PACKAGE.replace('@', '').replace('/', '-')}-${version}.tgz`));
    const actual = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;
    if (actual !== integrity)
      throw new Error(`${spec}: tarball integrity ${actual} does not match the registry's ${integrity}`);

    const files = readTar(tarball);
    const bundle = files.get(`package/${BUNDLE}`);
    const manifest = files.get('package/package.json');
    if (bundle === undefined || manifest === undefined)
      throw new Error(`${spec}: ${BUNDLE} or package.json is missing`);
    const licenceName = [...files.keys()].find((name) => /^package\/(LICEN[SC]E|COPYING)(\.[a-z]+)?$/i.test(name));
    const { license, repository } = JSON.parse(manifest.toString('utf8')) as {
      license?: string;
      repository?: { url?: string } | string;
    };
    const repositoryUrl = typeof repository === 'string' ? repository : (repository?.url ?? 'unknown');
    // Some versions ship no licence file. Rather than invent a copyright line, record what the package declares.
    const licenceText =
      licenceName === undefined
        ? `${spec} ships no licence file in its tarball.\nIts package.json declares the licence: ${license ?? 'unknown'}\nUpstream repository: ${repositoryUrl}\n`
        : (files.get(licenceName) ?? Buffer.alloc(0)).toString('utf8');

    mkdirSync(target, { recursive: true });
    writeFileSync(new URL('standalone.js', target), bundle);
    writeFileSync(new URL('LICENSE', target), licenceText);
    const record = {
      package: PACKAGE,
      version,
      file: BUNDLE,
      sha256: createHash('sha256').update(bundle).digest('hex'),
      tarballIntegrity: integrity,
      publishedAt,
    };
    writeFileSync(new URL('VENDORED.json', target), `${JSON.stringify(record, null, 2)}\n`);
    console.log(`[vendor-scalar] wrote ${target.pathname} (${record.sha256})`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main();
