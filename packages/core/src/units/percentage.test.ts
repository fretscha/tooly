import { describe, expect, it } from 'vitest';
import { percentage } from './percentage.ts';

describe('percentage', () => {
  it('computes the three operations', () => {
    expect(percentage({ operation: 'of', a: 15, b: 200 })).toBe(30);
    expect(percentage({ operation: 'ratio', a: 30, b: 200 })).toBe(15);
    expect(percentage({ operation: 'change', a: 200, b: 150 })).toBe(-25);
    expect(percentage({ operation: 'change', a: 150, b: 200 })).toBe(33.333333);
  });

  it('rounds to six decimals', () => {
    expect(percentage({ operation: 'ratio', a: 1, b: 3 })).toBe(33.333333);
    expect(percentage({ operation: 'ratio', a: 2, b: 3 })).toBe(66.666667);
  });

  it('gives the value a person computes by hand for decimal inputs', () => {
    expect(percentage({ operation: 'of', a: 0.1, b: 0.2 })).toBe(0.0002);
    // 0.07 * 100 is 7.000000000000001 in binary floating point.
    expect(percentage({ operation: 'of', a: 7, b: 1 })).toBe(0.07);
    expect(percentage({ operation: 'ratio', a: 0.07, b: 1 })).toBe(7);
    expect(percentage({ operation: 'of', a: 1.1, b: 1.1 })).toBe(0.0121);
  });

  it('rounds a half at the sixth decimal away from zero, on the exact value', () => {
    expect(percentage({ operation: 'of', a: 0.0005, b: 1 })).toBe(0.000005);
    expect(percentage({ operation: 'of', a: 0.00005, b: 1 })).toBe(0.000001);
    expect(percentage({ operation: 'of', a: 0.00004, b: 1 })).toBe(0);
    expect(percentage({ operation: 'of', a: -0.00005, b: 1 })).toBe(-0.000001);
    expect(percentage({ operation: 'of', a: 1.005, b: 1 })).toBe(0.01005);
    expect(percentage({ operation: 'ratio', a: 1.005, b: 100 })).toBe(1.005);
  });

  it('measures a change against the size of the starting value', () => {
    expect(percentage({ operation: 'change', a: -10, b: -5 })).toBe(50);
  });

  it('never returns a negative zero', () => {
    expect(Object.is(percentage({ operation: 'of', a: -0, b: 5 }), 0)).toBe(true);
    expect(Object.is(percentage({ operation: 'of', a: -1, b: 0 }), 0)).toBe(true);
    expect(Object.is(percentage({ operation: 'of', a: -0.0000001, b: 1 }), 0)).toBe(true);
  });

  it('refuses a division by zero', () => {
    expect(() => percentage({ operation: 'ratio', a: 1, b: 0 })).toThrow(
      expect.objectContaining({ code: 'division-by-zero', field: 'b' }),
    );
    expect(() => percentage({ operation: 'change', a: 0, b: 1 })).toThrow(
      expect.objectContaining({ code: 'division-by-zero', field: 'a' }),
    );
  });

  it('handles the largest inputs', () => {
    expect(percentage({ operation: 'of', a: 1e15, b: 1e15 })).toBe(1e28);
    expect(percentage({ operation: 'ratio', a: 1e-6, b: 1e15 })).toBe(0);
  });

  it('refuses a result too large for a number, on the divisor field', () => {
    const outOfRange = (field: string) => expect.objectContaining({ code: 'out-of-range', field }) as unknown;
    expect(() => percentage({ operation: 'ratio', a: 1e15, b: 5e-324 })).toThrow(outOfRange('b'));
    expect(() => percentage({ operation: 'change', a: -5e-324, b: 1e15 })).toThrow(outOfRange('a'));
    expect(() => percentage({ operation: 'change', a: 1e-300, b: -1e15 })).toThrow(outOfRange('a'));
    expect(() => percentage({ operation: 'ratio', a: 1e15, b: 5e-324 })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('e-324') as unknown }),
    );
  });
});
