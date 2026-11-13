import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorkspaceError, listManifestPaths, parseWorkspaceFile } from './lib/workspace.ts';
import { findInexactWorkspaceSettings } from './lib/exactPins.ts';

describe('parseWorkspaceFile', () => {
  it('reads the package globs', () => {
    expect(parseWorkspaceFile('packages:\n  - packages/*\n  - apps/*\n  - tests/*\n').packages).toEqual([
      'packages/*',
      'apps/*',
      'tests/*',
    ]);
  });

  it('keeps overrides and catalogs for the pin check', () => {
    const parsed = parseWorkspaceFile('packages:\n  - a/*\noverrides:\n  x: 1.0.0\ncatalog:\n  y: 2.0.0\n');
    expect(parsed.overrides).toEqual({ x: '1.0.0' });
    expect(parsed.catalog).toEqual({ y: '2.0.0' });
  });

  it('refuses a file without package globs, or with malformed YAML', () => {
    expect(() => parseWorkspaceFile('overrides: {}\n')).toThrow(WorkspaceError);
    expect(() => parseWorkspaceFile('packages: [')).toThrow(WorkspaceError);
    expect(() => parseWorkspaceFile('packages: 3')).toThrow(WorkspaceError);
  });
});

describe('listManifestPaths', () => {
  function makeRoot(): string {
    const root = mkdtempSync(join(tmpdir(), 'tooly-ws-'));
    writeFileSync(join(root, 'package.json'), '{}');
    for (const dir of ['packages/a', 'apps/b', 'extra/c', 'packages/nomanifest'])
      mkdirSync(join(root, dir), { recursive: true });
    for (const dir of ['packages/a', 'apps/b', 'extra/c']) writeFileSync(join(root, dir, 'package.json'), '{}');
    return root;
  }

  it('lists the root and every directory a glob matches, in the order of the globs', () => {
    const root = makeRoot();
    expect(listManifestPaths(root, ['packages/*', 'apps/*', 'extra/c'])).toEqual([
      'package.json',
      'packages/a/package.json',
      'apps/b/package.json',
      'extra/c/package.json',
    ]);
  });

  it('follows the workspace file rather than a fixed list of directories', () => {
    expect(listManifestPaths(makeRoot(), ['extra/*'])).toEqual(['package.json', 'extra/c/package.json']);
  });

  it('refuses a glob form it cannot expand instead of ignoring it', () => {
    expect(() => listManifestPaths(makeRoot(), ['packages/**'])).toThrow(WorkspaceError);
    expect(() => listManifestPaths(makeRoot(), ['!packages/a'])).toThrow(WorkspaceError);
  });
});

describe('findInexactWorkspaceSettings', () => {
  it('passes exact overrides and catalogs', () => {
    expect(
      findInexactWorkspaceSettings('pnpm-workspace.yaml', {
        overrides: { a: '1.0.0' },
        catalog: { b: '2.0.0' },
        catalogs: { legacy: { c: '3.0.0' } },
      }),
    ).toEqual([]);
  });

  it('flags ranges in overrides, the default catalog and named catalogs', () => {
    const found = findInexactWorkspaceSettings('pnpm-workspace.yaml', {
      overrides: { a: '^1.0.0' },
      catalog: { b: '~2.0.0' },
      catalogs: { legacy: { c: '>=3' } },
    });
    expect(found.map((f) => `${f.section}.${f.name}`)).toEqual(['overrides.a', 'catalog.b', 'catalogs.legacy.c']);
  });
});
