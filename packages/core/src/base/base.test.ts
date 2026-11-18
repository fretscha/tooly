import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { convertBase } from './base.ts';

const b = (value: string, from = 10, to = 36, uppercase = false) => convertBase({ value, from, to, uppercase });

describe('convertBase', () => {
  it('writes the value in the fixed bases and the chosen one', () => {
    expect(b('255')).toEqual({
      binary: '11111111',
      octal: '377',
      decimal: '255',
      hex: 'ff',
      base64: '3/',
      custom: '73',
    });
  });

  it('trims the value, reads it in any case up to base 36 and uppercases the outputs on request', () => {
    expect(b(' FF ', 16, 2, true)).toMatchObject({ decimal: '255', hex: 'FF', custom: '11111111' });
    expect(b('ff', 16, 36, true).custom).toBe('73');
    expect(b('255', 10, 36, true).base64).toBe('3/');
    expect(b('35', 10, 36, true).custom).toBe('Z');
    expect(b('35', 10, 36, false).custom).toBe('z');
  });

  it('keeps a sign and turns -0 into 0', () => {
    expect(b('-255', 10, 2)).toMatchObject({ binary: '-11111111', hex: '-ff' });
    expect(b('-0')).toMatchObject({ decimal: '0', binary: '0', custom: '0' });
  });

  it('is exact beyond the range of a double', () => {
    expect(b('18446744073709551616')).toMatchObject({ hex: '10000000000000000' });
  });

  it('reads and writes bases 37 to 64 with a case-sensitive alphabet', () => {
    expect(b('3/', 64, 10).decimal).toBe('255');
    expect(b('a', 62, 10).decimal).toBe('10');
    expect(b('A', 62, 10).decimal).toBe('36');
    expect(b('255', 10, 62).custom).toBe('47');
    expect(b('62', 10, 64).custom).toBe('+');
    expect(b('63', 10, 64).custom).toBe('/');
    expect(b('36', 10, 37, true).custom).toBe('A');
    expect(b('37', 10, 37, true).custom).toBe('10');
    expect(b('35', 10, 62, true).custom).toBe('z');
  });

  it('handles the longest value', () => {
    expect(b('9'.repeat(1_000), 10, 2).binary.length).toBeGreaterThan(3_000);
    expect(b('/'.repeat(1_000), 64, 2).binary).toBe('1'.repeat(6_000));
  });

  it('refuses a digit the base does not have', () => {
    for (const [value, from] of [
      ['0xff', 16],
      ['1_000', 10],
      ['z', 10],
      ['2', 2],
      ['', 10],
      ['-', 10],
      ['1.5', 10],
      ['+', 62],
      ['1 0', 10],
      ['--1', 10],
      ['A', 10],
      ['٣', 10],
      ['\u212A', 36],
      ['\u017F', 36],
      ['ß', 36],
      ['\u0130', 36],
    ] as const) {
      expect(() => b(value, from)).toThrow(expect.objectContaining({ code: 'invalid-digit', field: 'value' }));
    }
  });

  it('does not echo the value in the error message', () => {
    expect(() => b('secret!', 10)).toThrow(
      expect.objectContaining({ code: 'invalid-digit', message: expect.not.stringContaining('secret') as unknown }),
    );
  });

  it('converts there and back for any integer and any two bases', () => {
    fc.assert(
      fc.property(fc.bigInt(), fc.integer({ min: 2, max: 64 }), fc.integer({ min: 2, max: 64 }), (n, from, to) => {
        const decimal = n.toString();
        const there = b(decimal, 10, from).custom;
        expect(b(there, from, to).decimal).toBe(decimal);
        expect(b(b(decimal, 10, to).custom, to, 10).decimal).toBe(decimal);
      }),
    );
  });
});
