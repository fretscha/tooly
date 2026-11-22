// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ASSET_PACKAGES, assetPackageDir, packagesOf, readBundledPackage } from './notices.ts';

const STORE = '/repo/node_modules/.pnpm';

describe('packagesOf', () => {
  it('names the package after the last node_modules segment of a pnpm path', () => {
    expect(packagesOf([`${STORE}/mathjs@15.2.0/node_modules/mathjs/lib/esm/x.js`])).toEqual([
      { name: 'mathjs', dir: `${STORE}/mathjs@15.2.0/node_modules/mathjs` },
    ]);
  });

  it('keeps the scope of a scoped package', () => {
    expect(packagesOf([`${STORE}/@noble+hashes@2.0.1/node_modules/@noble/hashes/esm/sha2.js`])).toEqual([
      { name: '@noble/hashes', dir: `${STORE}/@noble+hashes@2.0.1/node_modules/@noble/hashes` },
    ]);
  });

  it('takes the innermost package of a nested node_modules', () => {
    expect(packagesOf(['/repo/node_modules/outer/node_modules/inner/index.js'])).toEqual([
      { name: 'inner', dir: '/repo/node_modules/outer/node_modules/inner' },
    ]);
  });

  it('ignores workspace files and virtual ids', () => {
    expect(
      packagesOf([
        '/repo/packages/core/src/math/math.ts',
        '/repo/apps/web/src/components/Icon.svelte?svelte&type=style',
        `\0${STORE}/svelte@5.57.3/node_modules/svelte/src/index.js?commonjs-proxy`,
        '\0vite/preload-helper.js',
      ]),
    ).toEqual([]);
  });

  it('lists each package directory once, sorted by name, whatever the query string', () => {
    expect(
      packagesOf([
        `${STORE}/yaml@2.9.1/node_modules/yaml/dist/a.js`,
        `${STORE}/diff@8.0.2/node_modules/diff/lib/index.js?v=1`,
        `${STORE}/yaml@2.9.1/node_modules/yaml/dist/b.js`,
      ]),
    ).toEqual([
      { name: 'diff', dir: `${STORE}/diff@8.0.2/node_modules/diff` },
      { name: 'yaml', dir: `${STORE}/yaml@2.9.1/node_modules/yaml` },
    ]);
  });

  it('keeps two installed versions of one package apart', () => {
    expect(
      packagesOf([`${STORE}/a@1.0.0/node_modules/a/x.js`, `${STORE}/a@2.0.0/node_modules/a/x.js`]).map((p) => p.dir),
    ).toEqual([`${STORE}/a@1.0.0/node_modules/a`, `${STORE}/a@2.0.0/node_modules/a`]);
  });
});

describe('ASSET_PACKAGES', () => {
  const webDir = join(import.meta.dirname, '..');

  it('covers the paraglide runtime compiled into src/paraglide and the island script Astro inlines into pages', () => {
    expect(ASSET_PACKAGES).toEqual(expect.arrayContaining(['@inlang/paraglide-js', '@astrojs/runtime']));
  });

  it.each(ASSET_PACKAGES)('%s is installed and ships an allowed licence with its text', (name) => {
    const bundled = readBundledPackage(assetPackageDir(name, webDir), name);
    expect(bundled.license).toMatch(/^(MIT|ISC|Apache-2\.0|BSD-[23]-Clause)$/);
    expect(bundled.licenseText?.trim()).toBeTruthy();
  });

  it('fails by name for a package that is not installed', () => {
    expect(() => assetPackageDir('no-such-package-here', webDir)).toThrow(/no-such-package-here/);
  });
});

describe('readBundledPackage', () => {
  let dir = '';
  const make = (files: Record<string, string>): string => {
    dir = mkdtempSync(join(tmpdir(), 'tooly-notice-'));
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, name, '..'), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    return dir;
  };
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });
  const manifest = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ name: 'pkg', version: '1.2.3', license: 'MIT', ...over });

  it('reads name, version, declared licence, licence text and NOTICE text', () => {
    const p = readBundledPackage(
      make({ 'package.json': manifest(), LICENSE: 'MIT TEXT', NOTICE: 'NOTICE TEXT' }),
      'pkg',
    );
    expect(p).toEqual({
      name: 'pkg',
      version: '1.2.3',
      license: 'MIT',
      licenseText: 'MIT TEXT',
      noticeText: 'NOTICE TEXT',
    });
  });

  it('finds the licence file by its usual spellings and prefers the plain name', () => {
    expect(readBundledPackage(make({ 'package.json': manifest(), 'licence.md': 'MD' }), 'pkg').licenseText).toBe('MD');
    rmSync(dir, { recursive: true, force: true });
    const both = make({ 'package.json': manifest(), 'LICENSE.Apache': 'APACHE', LICENSE: 'PLAIN' });
    expect(readBundledPackage(both, 'pkg').licenseText).toBe('PLAIN');
  });

  it('gives null texts when the package ships no such files, and ignores them in subfolders', () => {
    const p = readBundledPackage(make({ 'package.json': manifest(), 'docs/LICENSE': 'NESTED' }), 'pkg');
    expect(p.licenseText).toBeNull();
    expect(p.noticeText).toBeNull();
  });

  it('gives a null licence when package.json declares none', () => {
    expect(readBundledPackage(make({ 'package.json': manifest({ license: undefined }) }), 'pkg').license).toBeNull();
  });

  it('fails when the directory holds another package than its path names', () => {
    expect(() => readBundledPackage(make({ 'package.json': manifest({ name: 'other' }) }), 'pkg')).toThrow(
      /pkg.*other|other.*pkg/,
    );
  });
});
