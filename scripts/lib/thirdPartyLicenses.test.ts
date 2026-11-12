import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderThirdPartyLicenses, type LicenseReport } from './thirdPartyLicenses.ts';

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'tooly-licenses-'));
  for (const [name, files] of Object.entries({
    alpha: { LICENSE: 'Alpha licence text' },
    beta: { 'LICENCE.md': 'Beta licence text', 'COPYING.txt': 'Beta copying text' },
    gamma: { 'README.md': 'not a licence' },
    workspace: { LICENSE: 'must not appear' },
  })) {
    mkdirSync(join(root, name));
    for (const [file, body] of Object.entries(files)) writeFileSync(join(root, name, file), body);
  }
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const report = (): LicenseReport => ({
  MIT: [
    { name: 'alpha', versions: ['1.0.0'], paths: [join(root, 'alpha')], license: 'MIT' },
    { name: '@tooly/workspace', versions: ['0.0.0'], paths: [join(root, 'workspace')], license: 'MIT' },
  ],
  ISC: [{ name: 'beta', versions: ['2.1.0'], paths: [join(root, 'beta')], license: 'ISC' }],
});

describe('renderThirdPartyLicenses', () => {
  it('lists every package with name, version, declared licence and the full licence text', () => {
    const text = renderThirdPartyLicenses(report());
    expect(text).toContain('alpha@1.0.0 (MIT)');
    expect(text).toContain('Alpha licence text');
    expect(text).toContain('beta@2.1.0 (ISC)');
    expect(text).toContain('Beta licence text');
    expect(text).toContain('Beta copying text');
  });

  it('leaves out the project’s own workspace packages', () => {
    expect(renderThirdPartyLicenses(report())).not.toContain('must not appear');
  });

  it('sorts packages by name so the output is reproducible', () => {
    const text = renderThirdPartyLicenses(report());
    expect(text.indexOf('alpha@')).toBeLessThan(text.indexOf('beta@'));
  });

  it('fails loudly when a package ships no licence file, naming it', () => {
    const broken: LicenseReport = {
      MIT: [{ name: 'gamma', versions: ['3.0.0'], paths: [join(root, 'gamma')], license: 'MIT' }],
    };
    expect(() => renderThirdPartyLicenses(broken)).toThrow(/gamma@3\.0\.0.*no licence file/i);
  });

  it('accepts a package without a licence file only when it is explicitly allowed', () => {
    const broken: LicenseReport = {
      MIT: [{ name: 'gamma', versions: ['3.0.0'], paths: [join(root, 'gamma')], license: 'MIT' }],
    };
    const text = renderThirdPartyLicenses(broken, { allowMissingText: ['gamma'] });
    expect(text).toContain('gamma@3.0.0 (MIT)');
    expect(text).toContain('no licence file');
  });

  it('leaves out excluded packages, by exact name or trailing-star prefix', () => {
    const text = renderThirdPartyLicenses(report(), { exclude: ['alpha', 'be*'] });
    expect(text).not.toContain('alpha@');
    expect(text).not.toContain('beta@');
  });

  it('rejects input that is not a licence report, such as a pnpm error document', () => {
    const error = { error: { code: 'ERR_PNPM_LICENSES_NO_LOCKFILE', message: 'No pnpm-lock.yaml found' } };
    expect(() => renderThirdPartyLicenses(error as unknown as LicenseReport)).toThrow(/ERR_PNPM_LICENSES_NO_LOCKFILE/);
  });
});
