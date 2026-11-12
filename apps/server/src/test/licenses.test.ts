import { describe, expect, it } from 'vitest';
import { isAllowedLicense, renderLicenseFile, type BundledPackage } from '../build/licenses.ts';

const pkg = (name: string, license: string | null, text: string | null = 'text'): BundledPackage => ({
  name,
  version: '1.0.0',
  license,
  licenseText: text,
});

describe('isAllowedLicense', () => {
  it.each([
    'MIT',
    'ISC',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'Apache-2.0',
    '0BSD',
    'CC0-1.0',
    'BlueOak-1.0.0',
    'Unlicense',
  ])('accepts %s', (id) => {
    expect(isAllowedLicense(id)).toBe(true);
  });

  it('accepts an OR expression when one side is allowed, with or without parentheses', () => {
    expect(isAllowedLicense('(MIT OR GPL-3.0-only)')).toBe(true);
    expect(isAllowedLicense('GPL-2.0-only OR ISC')).toBe(true);
  });

  it('requires every side of an AND expression to be allowed', () => {
    expect(isAllowedLicense('MIT AND ISC')).toBe(true);
    expect(isAllowedLicense('MIT AND GPL-3.0-only')).toBe(false);
  });

  it.each(['GPL-3.0-only', 'AGPL-3.0-or-later', 'SEE LICENSE IN LICENSE', 'UNLICENSED', '', 'mit'])(
    'rejects %j',
    (id) => {
      expect(isAllowedLicense(id)).toBe(false);
    },
  );
});

describe('renderLicenseFile', () => {
  it('lists each package with name, version, licence and text, sorted by name', () => {
    const text = renderLicenseFile([pkg('zeta', 'MIT', 'ZETA TEXT'), pkg('alpha', 'ISC', 'ALPHA TEXT')], []);
    expect(text).toMatch(/alpha@1\.0\.0 \(ISC\)[\s\S]*ALPHA TEXT[\s\S]*zeta@1\.0\.0 \(MIT\)[\s\S]*ZETA TEXT/);
  });

  it('appends the extra sections (copied or vendored software that the bundler did not see)', () => {
    expect(renderLicenseFile([pkg('a', 'MIT')], [{ title: 'piscina@5 (MIT)', text: 'PISCINA TEXT' }])).toContain(
      'PISCINA TEXT',
    );
  });

  it('fails naming the package when its licence is not allowed', () => {
    expect(() => renderLicenseFile([pkg('copyleft-thing', 'GPL-3.0-only')], [])).toThrow(
      /copyleft-thing.*GPL-3\.0-only/,
    );
  });

  it('fails naming the package when it declares no licence', () => {
    expect(() => renderLicenseFile([pkg('mystery', null)], [])).toThrow(/mystery.*no licen[cs]e/i);
  });

  it('fails naming the package when it ships no licence text', () => {
    expect(() => renderLicenseFile([pkg('textless', 'MIT', null)], [])).toThrow(/textless.*no licen[cs]e text/i);
  });

  it('fails when the bundler reported no third-party package at all', () => {
    expect(() => renderLicenseFile([], [])).toThrow(/no third-party packages/i);
  });
});
