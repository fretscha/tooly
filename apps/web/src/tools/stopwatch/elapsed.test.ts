import { describe, expect, it } from 'vitest';
import { formatElapsed } from './elapsed.ts';

describe('formatElapsed', () => {
  it.each([
    [0, '00:00.000'],
    [61_234, '01:01.234'],
    [3_599_999, '59:59.999'],
    [3_600_000, '1:00:00.000'],
    [359_999_999, '99:59:59.999'],
    [-5, '00:00.000'],
    [Number.NaN, '00:00.000'],
    [Number.POSITIVE_INFINITY, '00:00.000'],
    [1.9, '00:00.001'],
  ])('formats %s as %s', (milliseconds, expected) => {
    expect(formatElapsed(milliseconds)).toBe(expected);
  });
});
