import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scanBanners, uncoveredLicenseMarkers } from '../../../../scripts/lib/banners.ts';

const vendorDir = new URL('../../vendor/scalar/', import.meta.url);

describe('scanBanners', () => {
  it('finds a real banner that follows a stray comment start far before it', () => {
    const stray = `var s = "/* not a comment ${'x'.repeat(50_000)}`;
    const banner = '/*!\n* tabbable 6.5.0\n* @license MIT, https://example.test/LICENSE\n*/';
    const found = scanBanners(`${stray}\nvar y = 1;\n${banner}\nmore();`);
    expect(found.map((b) => b.text)).toEqual(['tabbable 6.5.0\n@license MIT, https://example.test/LICENSE']);
  });

  it('does not attach text before the banner when a stray start sits just before it', () => {
    const found = scanBanners('a = "/* junk"; /**\n* foo 1.0\n* @license MIT\n**/');
    expect(found.map((b) => b.text)).toEqual(['foo 1.0\n@license MIT']);
  });

  it('keeps banners that mention a licence in any spelling and drops the rest', () => {
    const found = scanBanners('/*! a | MIT License */ /* plain */ /* the Licence: x */ /* @license MIT */');
    expect(found).toHaveLength(3);
  });

  it('reports @license markers that are not inside a found banner', () => {
    const text = `/* @license MIT */ ${'y'.repeat(10)} // @license ISC trailing`;
    const banners = scanBanners(text);
    expect(uncoveredLicenseMarkers(text, banners)).toHaveLength(1);
  });
});

describe('THIRD_PARTY_NOTICES.md', () => {
  const notices = readFileSync(new URL('THIRD_PARTY_NOTICES.md', vendorDir), 'utf8');
  const bundle = readFileSync(new URL('standalone.js', vendorDir), 'utf8');

  it('names the libraries whose banners the bundle carries', () => {
    for (const name of ['tabbable', 'focus-trap', 'vue', 'tailwindcss']) expect(notices, name).toContain(name);
  });

  it('lists a banner for every @license marker in the bundle', () => {
    const banners = scanBanners(bundle);
    expect(uncoveredLicenseMarkers(bundle, banners)).toEqual([]);
    const markers = bundle.split('@license').length - 1;
    expect(markers).toBeGreaterThan(0);
    for (const { text } of banners) expect(notices).toContain(text);
  });
});
