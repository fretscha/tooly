import { describe, expect, it } from 'vitest';
import { declaredLicense } from './lib/vendorRecord.ts';

const manifest = (value: unknown) => Buffer.from(JSON.stringify(value));

describe('declaredLicense', () => {
  it('reads the licence from the packed package.json', () => {
    expect(declaredLicense(manifest({ name: 'x', license: 'MIT' }), 'x@1.0.0')).toBe('MIT');
  });

  it('keeps an SPDX expression as written', () => {
    expect(declaredLicense(manifest({ license: '(MIT OR Apache-2.0)' }), 'x@1.0.0')).toBe('(MIT OR Apache-2.0)');
  });

  it('refuses a missing package.json, invalid JSON, and a missing, empty or non-string licence, naming the package', () => {
    for (const input of [
      undefined,
      Buffer.from('not json'),
      manifest({}),
      manifest({ license: '' }),
      manifest({ license: { type: 'MIT' } }),
    ]) {
      expect(() => declaredLicense(input, 'x@1.0.0')).toThrow(/x@1\.0\.0.*licen[cs]e/i);
    }
  });
});
