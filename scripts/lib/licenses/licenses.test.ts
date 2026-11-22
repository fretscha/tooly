import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isAllowedLicense,
  libphonenumberMetadataSection,
  ouiDataSection,
  renderLicenseFile,
  type BundledPackage,
} from './licenses.ts';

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
  // argparse (Python-2.0) is excepted for `pnpm licenses:check` only because it is the CLI-only dependency of
  // sql-formatter. This gate has its own allowlist, so it must fail the server build if it is ever bundled.
  it('refuses to bundle argparse, whose Python-2.0 licence is not on the allowlist', () => {
    expect(() => renderLicenseFile([pkg('argparse', 'Python-2.0'), pkg('sql-formatter', 'MIT')], [], [])).toThrow(
      'argparse@1.0.0 has the licence "Python-2.0", which is not allowed.',
    );
  });

  it('lists each package with name, version, licence and text, sorted by name', () => {
    const text = renderLicenseFile([pkg('zeta', 'MIT', 'ZETA TEXT'), pkg('alpha', 'ISC', 'ALPHA TEXT')], [], []);
    expect(text).toMatch(/alpha@1\.0\.0 \(ISC\)[\s\S]*ALPHA TEXT[\s\S]*zeta@1\.0\.0 \(MIT\)[\s\S]*ZETA TEXT/);
  });

  it('appends the extra sections (copied or vendored software that the bundler did not see)', () => {
    expect(renderLicenseFile([pkg('a', 'MIT')], [{ title: 'piscina@5 (MIT)', text: 'PISCINA TEXT' }], [])).toContain(
      'PISCINA TEXT',
    );
  });

  it('fails naming the package when its licence is not allowed', () => {
    expect(() => renderLicenseFile([pkg('copyleft-thing', 'GPL-3.0-only')], [], [])).toThrow(
      /copyleft-thing.*GPL-3\.0-only/,
    );
  });

  it('fails naming the package when it declares no licence', () => {
    expect(() => renderLicenseFile([pkg('mystery', null)], [], [])).toThrow(/mystery.*no licen[cs]e/i);
  });

  it('fails naming the package when it ships no licence text', () => {
    expect(() => renderLicenseFile([pkg('textless', 'MIT', null)], [], [])).toThrow(/textless.*no licen[cs]e text/i);
  });

  it('carries the NOTICE file of a package that ships one, after its licence text', () => {
    const withNotice = { ...pkg('apache-thing', 'Apache-2.0', 'APACHE TEXT'), noticeText: 'NOTICE TEXT' };
    const text = renderLicenseFile([withNotice, pkg('plain', 'MIT', 'PLAIN TEXT')], [], []);
    expect(text).toMatch(
      /apache-thing@1\.0\.0 \(Apache-2\.0\)[\s\S]*APACHE TEXT[\s\S]*NOTICE file:\n\nNOTICE TEXT[\s\S]*plain@/,
    );
    expect(text.match(/NOTICE file:/g)).toHaveLength(1);
  });

  it('opens with the line that says what the file covers: the image by default, or the given title', () => {
    expect(renderLicenseFile([pkg('a', 'MIT')], [], [])).toMatch(
      /^Third-party software contained in this image\.\n\n-/,
    );
    expect(renderLicenseFile([pkg('a', 'MIT')], [], [], [], () => null, 'Third-party software in X.')).toMatch(
      /^Third-party software in X\.\n\n-/,
    );
  });

  it('fails when the bundler reported no third-party package at all', () => {
    expect(() => renderLicenseFile([], [], [])).toThrow(/no third-party packages/i);
  });
});

describe('licence text fallbacks', () => {
  const entry = {
    name: 'textless',
    version: '1.0.0',
    license: 'MIT',
    copyright: 'Copyright (c) Jane Doe',
    reason: 'Ships no licence file.',
  } as const;

  it('supplies the MIT text with the entry copyright and says that tooly supplied it', () => {
    const text = renderLicenseFile([pkg('textless', 'MIT', null)], [], [entry]);
    expect(text).toContain('textless@1.0.0 (MIT)');
    expect(text).toContain('Copyright (c) Jane Doe');
    expect(text).toContain('Permission is hereby granted, free of charge');
    expect(text).toMatch(/supplied by tooly because the package ships no licen[cs]e text/i);
  });

  it('does not touch a package that ships its own text', () => {
    const text = renderLicenseFile([pkg('a', 'MIT', 'OWN TEXT')], [], []);
    expect(text).toContain('OWN TEXT');
    expect(text).not.toMatch(/supplied by tooly/i);
  });

  it('still fails for a textless package without an entry', () => {
    expect(() => renderLicenseFile([pkg('other', 'MIT', null)], [], [])).toThrow(/other.*no licen[cs]e text/i);
  });

  it('matches the exact version only', () => {
    const other = { ...pkg('textless', 'MIT', null), version: '1.0.1' };
    expect(() => renderLicenseFile([other], [], [entry])).toThrow(/textless/);
  });

  it('does not apply when the declared licence differs from the entry', () => {
    expect(() => renderLicenseFile([pkg('textless', 'ISC', null)], [], [entry])).toThrow(
      /textless.*no licen[cs]e text/i,
    );
  });

  it('still refuses a disallowed licence even with an entry', () => {
    const bad = { ...entry, license: 'GPL-3.0-only' } as unknown as typeof entry;
    expect(() => renderLicenseFile([pkg('textless', 'GPL-3.0-only', null)], [], [bad])).toThrow(/not allowed|entry/i);
  });

  it('fails by name when an entry is stale: package not bundled', () => {
    expect(() => renderLicenseFile([pkg('a', 'MIT')], [], [entry])).toThrow(/textless.*stale|stale.*textless/i);
  });

  it('fails by name when an entry is stale: version differs', () => {
    const newer = { ...pkg('textless', 'MIT', null), version: '2.0.0' };
    expect(() => renderLicenseFile([newer], [], [entry])).toThrow(/textless.*stale|stale.*textless/i);
  });

  it('fails by name when an entry is stale: the package now ships its own text', () => {
    expect(() => renderLicenseFile([pkg('textless', 'MIT', 'NOW SHIPPED')], [], [entry])).toThrow(
      /textless.*stale|stale.*textless/i,
    );
  });

  it.each([
    ['a wildcard name', { ...entry, name: '@scope/*' }],
    ['a version range', { ...entry, version: '^1.0.0' }],
    ['a wildcard version', { ...entry, version: '1.x' }],
    ['no copyright line', { ...entry, copyright: '' }],
    ['no reason', { ...entry, reason: '' }],
  ])('rejects an entry with %s', (_n, bad) => {
    expect(() => renderLicenseFile([pkg('textless', 'MIT', null)], [], [bad])).toThrow(/entry/i);
  });

  it('lists @nodable/entities with its exact version, licence and the author copyright line', async () => {
    const { LICENSE_FALLBACKS } = await import('./licenseFallbacks.ts');
    expect(LICENSE_FALLBACKS).toContainEqual(
      expect.objectContaining({
        name: '@nodable/entities',
        version: '3.1.0',
        license: 'MIT',
        copyright: 'Copyright (c) Amit Gupta',
      }),
    );
    for (const e of LICENSE_FALLBACKS) {
      expect(e.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(e.name).not.toContain('*');
      expect(e.license).toBe('MIT');
    }
  });

  it('lists email-normalizer with its exact version, licence and the author copyright line', async () => {
    const { LICENSE_FALLBACKS } = await import('./licenseFallbacks.ts');
    expect(LICENSE_FALLBACKS).toContainEqual(
      expect.objectContaining({
        name: 'email-normalizer',
        version: '1.0.0',
        license: 'MIT',
        copyright: 'Copyright (c) Corentin Th',
      }),
    );
  });

  it('rejects an entry with an empty name', () => {
    expect(() => renderLicenseFile([pkg('textless', 'MIT', null)], [], [{ ...entry, name: '' }])).toThrow(/entry/i);
  });

  it.each(['ISC', 'Apache-2.0', 'BSD-3-Clause'])(
    'rejects an entry for %s: the only text the fallback can supply is MIT',
    (license) => {
      const other = { ...entry, license } as unknown as typeof entry;
      expect(() => renderLicenseFile([pkg('textless', license, null)], [], [other])).toThrow(/entry.*MIT|MIT.*entry/i);
    },
  );
});

describe('licence elections (a dual-licensed package taken under one of its licences)', () => {
  const entry = {
    name: 'dual',
    version: '4.5.4',
    declared: 'MIT or MPL-2.0',
    takenUnder: 'MIT',
    file: 'LICENSE.MIT',
    reason: 'Dual-licensed; the declaration is not an SPDX expression.',
  } as const;
  const MIT_FILE = 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy';
  const dual = (over: Partial<BundledPackage> = {}): BundledPackage => ({
    name: 'dual',
    version: '4.5.4',
    license: 'MIT or MPL-2.0',
    // What the bundler picks up from the package's plain LICENSE file: one line that is not a licence text.
    licenseText: 'MIT OR MPL-2.0',
    ...over,
  });
  const reader = (name: string, version: string, file: string): string | null =>
    name === 'dual' && version === '4.5.4' && file === 'LICENSE.MIT' ? MIT_FILE : null;

  it('accepts the exact package, version and declared string, and renders the text of the named file', () => {
    const text = renderLicenseFile([dual(), pkg('other', 'MIT', 'OTHER TEXT')], [], [], [entry], reader);
    const section = text.slice(text.indexOf('dual@4.5.4'), text.indexOf('other@1.0.0'));
    expect(section).toContain('dual@4.5.4 (MIT or MPL-2.0, taken under MIT)');
    expect(section).toContain('Permission is hereby granted, free of charge');
    expect(section).not.toContain('Mozilla');
    expect(section).not.toContain('MIT OR MPL-2.0');
    expect(section).toMatch(/tooly takes it under MIT/i);
  });

  it('still fails by name for another version', () => {
    expect(() => renderLicenseFile([dual({ version: '4.5.5' })], [], [], [entry], reader)).toThrow(/dual/);
  });

  it('still fails by name for another declared string', () => {
    expect(() => renderLicenseFile([dual({ license: 'MIT or GPL-3.0-only' })], [], [], [entry], reader)).toThrow(
      /dual@4\.5\.4.*not allowed/,
    );
  });

  it('still fails by name for another package with the same string', () => {
    expect(() => renderLicenseFile([dual(), { ...dual(), name: 'impostor' }], [], [], [entry], reader)).toThrow(
      /impostor@4\.5\.4.*not allowed/,
    );
  });

  it('fails the build when the named file is missing or empty', () => {
    expect(() => renderLicenseFile([dual()], [], [], [entry], () => null)).toThrow(/dual.*LICENSE\.MIT/);
    expect(() => renderLicenseFile([dual()], [], [], [entry], () => '  \n')).toThrow(/dual.*LICENSE\.MIT/);
  });

  it('leaves the SPDX parser alone: lower-case "or" stays malformed for everyone', () => {
    expect(isAllowedLicense('MIT or MPL-2.0')).toBe(false);
  });

  it('fails by name when an entry is stale: package not bundled, or a different version', () => {
    expect(() => renderLicenseFile([pkg('a', 'MIT')], [], [], [entry], reader)).toThrow(/stale.*dual|dual.*stale/i);
    expect(() => renderLicenseFile([dual({ version: '5.0.0' })], [], [], [entry], reader)).toThrow(/dual/);
  });

  it.each([
    ['a wildcard name', { ...entry, name: 'du*' }],
    ['a version range', { ...entry, version: '^4.5.4' }],
    ['no declared string', { ...entry, declared: '' }],
    ['a licence that is not allowed', { ...entry, takenUnder: 'MPL-2.0' }],
    ['no file', { ...entry, file: '' }],
    ['a file path that leaves the package', { ...entry, file: '../LICENSE' }],
    ['no reason', { ...entry, reason: '' }],
  ])('rejects an entry with %s', (_n, bad) => {
    expect(() => renderLicenseFile([dual()], [], [], [bad as typeof entry], reader)).toThrow(/election entry/i);
  });

  it('lists exactly ibantools 4.5.4, taken under MIT from LICENSE.MIT', async () => {
    const { LICENSE_ELECTIONS } = await import('./licenseElections.ts');
    expect(LICENSE_ELECTIONS).toEqual([
      expect.objectContaining({
        name: 'ibantools',
        version: '4.5.4',
        declared: 'MIT or MPL-2.0',
        takenUnder: 'MIT',
        file: 'LICENSE.MIT',
      }),
    ]);
  });
});

describe('the MAC vendor data section', () => {
  it('names the installed oui-data version and carries its licence file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tooly-oui-'));
    try {
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'oui-data', version: '7.7.7' }));
      writeFileSync(join(dir, 'LICENSE'), 'OUI LICENCE\n');
      expect(ouiDataSection(dir)).toEqual({
        title: 'oui-data (7.7.7) - the IEEE registry extract behind the MAC address lookup',
        text: 'OUI LICENCE\n',
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the numbering metadata section', () => {
  const withPackage = (files: Record<string, string>, check: (dir: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), 'tooly-phone-'));
    try {
      for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
      check(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const manifest = JSON.stringify({ name: 'libphonenumber-js', version: '9.9.9' });

  it('names the installed version, says where the data comes from and carries the Apache text unchanged', () => {
    withPackage(
      { 'package.json': manifest, 'LICENSE.Apache': '\n  Apache License\n  Version 2.0, January 2004\n' },
      (dir) => {
        const section = libphonenumberMetadataSection(dir);
        expect(section.title).toBe(
          'libphonenumber-js (9.9.9) - numbering metadata derived from Google libphonenumber (Apache-2.0)',
        );
        expect(section.text).toMatch(/derives from Google's libphonenumber/);
        expect(section.text).toContain('Apache License 2.0');
        expect(section.text).toContain('Apache License\n  Version 2.0, January 2004');
      },
    );
  });

  it.each([
    ['is missing', {}],
    ['is empty', { 'LICENSE.Apache': '  \n' }],
  ])('fails the build when LICENSE.Apache %s', (_name, files) => {
    withPackage({ 'package.json': manifest, ...files }, (dir) => {
      expect(() => libphonenumberMetadataSection(dir)).toThrow(/LICENSE\.Apache/);
    });
  });

  it('reads the real installed package, whose licence is the Apache License 2.0', () => {
    const core = createRequire(new URL('../../../packages/core/package.json', import.meta.url));
    const dir = dirname(core.resolve('libphonenumber-js/package.json'));
    const section = libphonenumberMetadataSection(dir);
    expect(section.text).toContain('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION');
    expect(section.title).toMatch(/^libphonenumber-js \(\d+\.\d+\.\d+\) - /);
  });

  it('renders as a section of the notice', () => {
    withPackage({ 'package.json': manifest, 'LICENSE.Apache': 'APACHE TEXT' }, (dir) => {
      expect(renderLicenseFile([pkg('a', 'MIT')], [libphonenumberMetadataSection(dir)], [])).toContain(
        'libphonenumber-js (9.9.9) - numbering metadata',
      );
    });
  });
});
