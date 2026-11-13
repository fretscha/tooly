import { describe, expect, it } from 'vitest';
import {
  LicenseCheckError,
  checkLicenses,
  checkVendoredLicense,
  findUncoveredDependencies,
  parseExceptions,
  type LicenseException,
} from './lib/licenseCheck.ts';

/** The shape `pnpm licenses list --json` prints: packages grouped under their licence. */
function listing(groups: Record<string, { name: string; versions: string[]; license?: string }[]>): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(groups).map(([license, packages]) => [
        license,
        packages.map((p) => ({ license, paths: [], ...p })),
      ]),
    ),
  );
}

describe('checkLicenses', () => {
  it('passes when every licence is on the allowlist', () => {
    const result = checkLicenses(
      listing({ MIT: [{ name: 'a', versions: ['1.0.0'] }], ISC: [{ name: 'b', versions: ['2.0.0'] }] }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.violations).toEqual([]);
    expect(result.packageCount).toBe(2);
  });

  it('fails and names the package and licence for a GPL-3.0 package', () => {
    const result = checkLicenses(
      listing({ MIT: [{ name: 'fine', versions: ['1.0.0'] }], 'GPL-3.0': [{ name: 'copyleft', versions: ['3.1.4'] }] }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.violations).toHaveLength(1);
    expect(result.report).toContain('copyleft@3.1.4');
    expect(result.report).toContain('GPL-3.0');
    expect(result.report).not.toContain('fine@');
  });

  it('accepts an `MIT OR GPL-3.0` expression', () => {
    const result = checkLicenses(listing({ 'MIT OR GPL-3.0': [{ name: 'dual', versions: ['1.0.0'] }] }));
    expect(result.exitCode).toBe(0);
  });

  it('needs both sides of an AND expression to be allowed', () => {
    expect(checkLicenses(listing({ 'MIT AND ISC': [{ name: 'both', versions: ['1.0.0'] }] })).exitCode).toBe(0);
    const result = checkLicenses(listing({ 'MIT AND GPL-3.0': [{ name: 'half', versions: ['1.0.0'] }] }));
    expect(result.exitCode).toBe(1);
    expect(result.report).toContain('half@1.0.0');
  });

  it('fails a WITH exception', () => {
    const result = checkLicenses(
      listing({ '(Apache-2.0 WITH LLVM-exception)': [{ name: 'shim', versions: ['1.0.0'] }] }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.report).toContain('shim@1.0.0');
  });

  it('fails a missing licence, however pnpm spells it', () => {
    for (const license of ['Unknown', '']) {
      const result = checkLicenses(listing({ [license]: [{ name: 'nameless', versions: ['1.0.0'] }] }));
      expect(result.exitCode, JSON.stringify(license)).toBe(1);
      expect(result.report).toContain('nameless@1.0.0');
      expect(result.report).toContain('no licence');
    }
  });

  it('reports a package with several versions once per version', () => {
    const result = checkLicenses(listing({ 'GPL-3.0': [{ name: 'twice', versions: ['1.0.0', '2.0.0'] }] }));
    expect(result.violations.map((v) => `${v.name}@${v.version}`)).toEqual(['twice@1.0.0', 'twice@2.0.0']);
    expect(result.packageCount).toBe(2);
  });

  it("turns pnpm's error document into a LicenseCheckError instead of a silent pass", () => {
    const error = JSON.stringify({
      error: { code: 'ERR_PNPM_LICENSES_NO_LOCKFILE', message: 'No pnpm-lock.yaml found' },
    });
    expect(() => checkLicenses(error)).toThrow(LicenseCheckError);
    expect(() => checkLicenses(error)).toThrow(/ERR_PNPM_LICENSES_NO_LOCKFILE/);
  });

  it('refuses output that is not JSON, or is empty', () => {
    expect(() => checkLicenses('not json')).toThrow(LicenseCheckError);
    expect(() => checkLicenses('')).toThrow(LicenseCheckError);
    // An empty listing would mean nothing was checked.
    expect(() => checkLicenses('{}')).toThrow(/no packages/);
  });

  it('refuses a malformed entry rather than skipping it', () => {
    expect(() => checkLicenses(JSON.stringify({ MIT: [{ versions: ['1.0.0'] }] }))).toThrow(LicenseCheckError);
    expect(() => checkLicenses(JSON.stringify({ MIT: 'a' }))).toThrow(LicenseCheckError);
  });

  describe('exceptions', () => {
    const exceptions: LicenseException[] = [
      { name: 'native-*', license: 'LGPL-3.0-or-later', reason: 'optional native build tool, not shipped' },
      { name: 'exact', license: 'MPL-2.0', reason: 'build tool' },
    ];
    const run = (groups: Parameters<typeof listing>[0]) => checkLicenses(listing(groups), { exceptions });

    it('lets an excepted package through and says it did', () => {
      const result = run({
        'LGPL-3.0-or-later': [{ name: 'native-linux-x64', versions: ['1.0.0'] }],
        'MPL-2.0': [{ name: 'exact', versions: ['1.0.0'] }],
      });
      expect(result.exitCode).toBe(0);
      expect(result.report).toContain('native-linux-x64@1.0.0');
      expect(result.report).toContain('excepted');
    });

    it('does not cover another licence on the same package name', () => {
      expect(run({ 'GPL-3.0': [{ name: 'native-linux-x64', versions: ['1.0.0'] }] }).exitCode).toBe(1);
    });

    it('does not cover another package with a similar name', () => {
      expect(run({ 'MPL-2.0': [{ name: 'exact-other', versions: ['1.0.0'] }] }).exitCode).toBe(1);
      expect(run({ 'LGPL-3.0-or-later': [{ name: 'xnative-a', versions: ['1.0.0'] }] }).exitCode).toBe(1);
    });

    it('rejects an exception without a reason', () => {
      expect(() =>
        checkLicenses(listing({ MIT: [{ name: 'a', versions: ['1'] }] }), {
          exceptions: [{ name: 'a', license: 'MIT', reason: ' ' }],
        }),
      ).toThrow(LicenseCheckError);
    });
  });
});

describe('findUncoveredDependencies', () => {
  const listed = new Set(['jose', 'he']);

  it('sees a dependency of @tooly/core in the merged listing', () => {
    const manifests = [
      { path: 'packages/core/package.json', dependencies: { jose: '6.2.17', he: '2.0.0', '@tooly/x': 'workspace:*' } },
    ];
    expect(findUncoveredDependencies(manifests, listed)).toEqual([]);
  });

  it('names a production dependency the listing did not cover', () => {
    const manifests = [{ path: 'packages/core/package.json', dependencies: { jose: '6.2.17', yaml: '2.9.1' } }];
    expect(findUncoveredDependencies(manifests, listed)).toEqual([
      { path: 'packages/core/package.json', name: 'yaml' },
    ]);
  });

  it('ignores workspace links and devDependencies', () => {
    const manifests = [
      { path: 'a/package.json', dependencies: { '@tooly/core': 'workspace:*' }, devDependencies: { vitest: '1.0.0' } },
    ];
    expect(findUncoveredDependencies(manifests, listed)).toEqual([]);
  });
});

describe('checkVendoredLicense', () => {
  const vendored = { package: '@scalar/api-reference', license: 'MIT' };

  it('passes with a non-empty licence file and an allowed declared licence', () => {
    expect(checkVendoredLicense({ licenseText: 'MIT License ...', vendored })).toEqual([]);
  });

  it('fails when the licence file is missing or blank', () => {
    expect(checkVendoredLicense({ licenseText: null, vendored })[0]).toMatch(/LICENSE.*missing/i);
    expect(checkVendoredLicense({ licenseText: '  \n', vendored })[0]).toMatch(/LICENSE.*empty/i);
  });

  it('fails when the declared licence is not allowed or not declared', () => {
    expect(checkVendoredLicense({ licenseText: 'x', vendored: { ...vendored, license: 'GPL-3.0' } })[0]).toMatch(
      /GPL-3.0/,
    );
    expect(checkVendoredLicense({ licenseText: 'x', vendored: { package: 'p' } })[0]).toMatch(/declares no licence/);
    expect(checkVendoredLicense({ licenseText: 'x', vendored: null })[0]).toMatch(/VENDORED.json/);
  });
});

describe('parseExceptions', () => {
  const entry = { name: '@scope/pkg-*', license: 'MPL-2.0', reason: 'build tool' };

  it('accepts exact names, scoped prefixes and the shipped file', async () => {
    const { readFileSync } = await import('node:fs');
    expect(parseExceptions([entry, { ...entry, name: 'plain' }])).toHaveLength(2);
    const shipped: unknown = JSON.parse(readFileSync(new URL('./license-exceptions.json', import.meta.url), 'utf8'));
    expect(parseExceptions(shipped).length).toBeGreaterThan(0);
  });

  it('refuses a wildcard on an unscoped name, and a bare star', () => {
    expect(() => parseExceptions([{ ...entry, name: 'lightningcss-*' }])).toThrow(LicenseCheckError);
    expect(() => parseExceptions([{ ...entry, name: '*' }])).toThrow(LicenseCheckError);
    expect(() => parseExceptions([{ ...entry, name: '@scope/*' }])).not.toThrow();
    expect(() => parseExceptions([{ ...entry, name: '@*' }])).toThrow(LicenseCheckError);
    expect(() => parseExceptions([{ ...entry, name: 'a*b' }])).toThrow(LicenseCheckError);
  });

  it('refuses unknown keys, missing keys and the wrong shape', () => {
    expect(() => parseExceptions([{ ...entry, extra: 1 }])).toThrow(LicenseCheckError);
    expect(() => parseExceptions([{ name: 'a', license: 'MIT' }])).toThrow(LicenseCheckError);
    expect(() => parseExceptions([{ ...entry, reason: ' ' }])).toThrow(LicenseCheckError);
    expect(() => parseExceptions({})).toThrow(LicenseCheckError);
    expect(() => parseExceptions([{ ...entry, license: 3 }])).toThrow(LicenseCheckError);
  });
});

describe('findUncoveredDependencies with optional dependencies', () => {
  it('also requires optionalDependencies to be in the listing', () => {
    const manifests = [{ path: 'a/package.json', optionalDependencies: { native: '1.0.0' } }];
    expect(findUncoveredDependencies(manifests, new Set())).toEqual([{ path: 'a/package.json', name: 'native' }]);
  });
});
