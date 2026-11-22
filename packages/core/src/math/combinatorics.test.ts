import type { MathJsInstance } from 'mathjs';
import { describe, expect, test } from 'vitest';
import { withBudget } from './bounds.ts';
import { BOUNDS } from './combinatorics.ts';

const math = { complex: (re: number, im: number) => ({ re, im }) } as unknown as MathJsInstance;
const implementation = () => {
  throw new Error('mathjs was reached');
};

describe('the combinatorics bounds', () => {
  // A bound is evaluator code: an error of its own (here a missing part) is a bug of the evaluator, not a fault of the
  // expression, so it must come out as `internal` like the errors of every other wrapper.
  test('a failure of a bound itself is internal', () => {
    const outcome = withBudget(() => BOUNDS.zeta?.Complex?.(implementation, math)(undefined));
    expect(outcome.kind).toBe('internal');
  });

  test('a refusal of a bound is a refusal', () => {
    const outcome = withBudget(() => BOUNDS.permutations?.['number,number']?.(implementation, math)(2 ** 53, 2));
    expect(outcome).toMatchObject({ kind: 'refused', refusal: { code: 'too-large' } });
  });

  test('an error of mathjs stays a fault of the expression', () => {
    const outcome = withBudget(() => BOUNDS.permutations?.['number,number']?.(implementation, math)(5, 2));
    expect(outcome.kind).toBe('failed');
  });
});
