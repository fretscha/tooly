import { describe, expect, it } from 'vitest';
import { fromRoman, toRoman } from './roman.ts';

describe('toRoman', () => {
  it('writes the canonical spelling', () => {
    expect([1, 4, 9, 14, 40, 90, 400, 1994, 2026, 3999].map(toRoman)).toEqual([
      'I',
      'IV',
      'IX',
      'XIV',
      'XL',
      'XC',
      'CD',
      'MCMXCIV',
      'MMXXVI',
      'MMMCMXCIX',
    ]);
  });

  it('refuses a value outside 1 to 3999, which the schema keeps out', () => {
    for (const value of [0, 4_000, -1, 1.5, Number.NaN]) expect(() => toRoman(value)).toThrow(RangeError);
  });
});

describe('fromRoman', () => {
  it('reads either case and trims', () => {
    expect(fromRoman(' mcmxciv ')).toBe(1994);
    expect(fromRoman('MMMCMXCIX')).toBe(3999);
    expect(fromRoman('i')).toBe(1);
  });

  it('is the inverse of toRoman for every value', () => {
    for (let n = 1; n <= 3999; n++) expect(fromRoman(toRoman(n))).toBe(n);
  });

  it('accepts only the one canonical spelling', () => {
    for (const text of [
      '',
      'IIII',
      'IM',
      'VX',
      'MMMM',
      'ABC',
      'I I',
      'XIIX',
      'VV',
      'IC',
      'XM',
      'VIIII',
      'IVI',
      'N',
      '\u0131',
      'ſ',
      'ß',
    ]) {
      expect(() => fromRoman(text)).toThrow(expect.objectContaining({ code: 'invalid-roman', field: 'roman' }));
    }
  });

  it('does not echo the text in the error message', () => {
    expect(() => fromRoman('secret')).toThrow(
      expect.objectContaining({ code: 'invalid-roman', message: expect.not.stringContaining('secret') as unknown }),
    );
  });
});
