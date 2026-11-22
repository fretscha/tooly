import { describe, expect, it } from 'vitest';
import { ALLOWED_LICENSES, isAllowedLicense } from './licensePolicy.ts';

describe('isAllowedLicense', () => {
  it('accepts every identifier on the allowlist', () => {
    for (const id of ALLOWED_LICENSES) expect(isAllowedLicense(id)).toBe(true);
  });

  it('refuses identifiers off the allowlist', () => {
    expect(isAllowedLicense('GPL-3.0')).toBe(false);
    expect(isAllowedLicense('LGPL-3.0-or-later')).toBe(false);
    expect(isAllowedLicense('MPL-2.0')).toBe(false);
  });

  it('accepts an OR expression when one side is allowed', () => {
    expect(isAllowedLicense('MIT OR GPL-3.0')).toBe(true);
    expect(isAllowedLicense('GPL-3.0 OR MIT')).toBe(true);
    expect(isAllowedLicense('GPL-3.0 OR AGPL-3.0')).toBe(false);
  });

  it('needs both sides of an AND expression', () => {
    expect(isAllowedLicense('MIT AND ISC')).toBe(true);
    expect(isAllowedLicense('MIT AND GPL-3.0')).toBe(false);
  });

  it('lets AND bind tighter than OR', () => {
    expect(isAllowedLicense('GPL-3.0 OR MIT AND ISC')).toBe(true);
    expect(isAllowedLicense('GPL-3.0 OR MIT AND GPL-2.0')).toBe(false);
  });

  it('honours parentheses instead of discarding them', () => {
    expect(isAllowedLicense('(MIT OR CC0-1.0)')).toBe(true);
    // Stripping the parentheses would read this as "MIT OR (GPL-3.0 AND GPL-2.0)" and let it through.
    expect(isAllowedLicense('(MIT OR GPL-3.0) AND GPL-2.0')).toBe(false);
    expect(isAllowedLicense('(MIT OR GPL-3.0) AND ISC')).toBe(true);
  });

  it('refuses WITH exceptions, even on an allowed licence', () => {
    expect(isAllowedLicense('Apache-2.0 WITH LLVM-exception')).toBe(false);
    expect(isAllowedLicense('(Apache-2.0 WITH LLVM-exception)')).toBe(false);
  });

  it('refuses empty, malformed and unbalanced input', () => {
    for (const bad of ['', '   ', 'MIT OR', 'AND MIT', '(MIT', 'MIT)', 'MIT ISC', 'SEE LICENSE IN LICENSE', '()']) {
      expect(isAllowedLicense(bad), bad).toBe(false);
    }
  });
});
