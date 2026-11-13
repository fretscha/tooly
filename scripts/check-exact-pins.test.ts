import { describe, expect, it } from 'vitest';
import { findInexactPins, isExactSpecifier } from './lib/exactPins.ts';

describe('isExactSpecifier', () => {
  it.each([
    '1.2.3',
    '0.0.0',
    '10.20.30',
    '1.0.0-rc.1',
    '1.0.0-beta.2+build.5',
    'workspace:*',
    'npm:typescript@7.0.2',
    'npm:@scope/pkg@1.0.0',
  ])('accepts %s', (spec) => {
    expect(isExactSpecifier(spec)).toBe(true);
  });

  it.each([
    '^1.2.3',
    '~1.2.3',
    '>=1.0.0',
    '>1.0.0',
    '<2.0.0',
    '<=2.0.0',
    '*',
    'x',
    '1.x',
    '1.2.x',
    '1',
    '1.2',
    'latest',
    'next',
    '',
    '1.0.0 - 2.0.0',
    '1.0.0 || 2.0.0',
    'npm:typescript@^7.0.2',
    'npm:typescript@latest',
    'npm:typescript',
    'npm:@typescript/typescript6@~6.0.2',
    'workspace:^',
    'workspace:~1.0.0',
    'workspace:1.0.0',
    'github:owner/repo',
    'git+https://example.com/x.git',
    'https://example.com/x.tgz',
    'file:../x',
    'link:../x',
  ])('rejects %j', (spec) => {
    expect(isExactSpecifier(spec)).toBe(false);
  });
});

describe('findInexactPins', () => {
  it('returns nothing for exact pins and workspace links', () => {
    const manifest = {
      dependencies: { a: '1.0.0', '@tooly/core': 'workspace:*' },
      devDependencies: { b: 'npm:c@2.0.0' },
    };
    expect(findInexactPins('package.json', manifest)).toEqual([]);
  });

  it('names the file, section, package and specifier of every range', () => {
    const manifest = {
      dependencies: { a: '^1.0.0' },
      devDependencies: { b: '~2.0.0', c: '1.0.0' },
      optionalDependencies: { d: 'latest' },
    };
    expect(findInexactPins('packages/x/package.json', manifest)).toEqual([
      { path: 'packages/x/package.json', section: 'dependencies', name: 'a', specifier: '^1.0.0' },
      { path: 'packages/x/package.json', section: 'devDependencies', name: 'b', specifier: '~2.0.0' },
      { path: 'packages/x/package.json', section: 'optionalDependencies', name: 'd', specifier: 'latest' },
    ]);
  });

  it('flags a range inside an npm: alias', () => {
    expect(
      findInexactPins('package.json', { devDependencies: { typescript: 'npm:@typescript/typescript6@^6.0.2' } }),
    ).toHaveLength(1);
  });

  it('flags a non-string specifier instead of crashing', () => {
    expect(findInexactPins('package.json', { dependencies: { a: 1 as unknown as string } })).toHaveLength(1);
  });

  it('also covers pnpm and top-level overrides, which decide what gets installed', () => {
    const manifest = { pnpm: { overrides: { x: '^1.0.0' } }, overrides: { y: '>=2.0.0' } };
    expect(findInexactPins('package.json', manifest).map((p) => p.section)).toEqual(['pnpm.overrides', 'overrides']);
  });

  it('does not check peerDependencies, which are ranges by design', () => {
    expect(findInexactPins('package.json', { peerDependencies: { a: '^1.0.0' } })).toEqual([]);
  });
});
