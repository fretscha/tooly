import { describe, expect, test } from 'vitest';
import { ascend, countCall, countFactors, descend, guard, refuse, withBudget } from './bounds.ts';

describe('withBudget', () => {
  test('reports an error of the evaluator code as internal, not as a fault of the expression', () => {
    const bug = new TypeError('guard bug');
    const outcome = withBudget(() => {
      try {
        guard(() => {
          throw bug;
        });
      } catch {
        // mathjs may catch and carry on; the bug must still surface.
      }
      return 1;
    });
    expect(outcome).toEqual({ kind: 'internal', error: bug });
  });

  test('reports a refusal by its code, even when something caught it', () => {
    const outcome = withBudget(() => {
      try {
        guard(() => refuse('too-large'));
      } catch {
        // swallowed on purpose
      }
      return 1;
    });
    expect(outcome).toMatchObject({ kind: 'refused', refusal: { code: 'too-large' } });
  });

  test('reports anything else thrown by the expression as failed, a stack overflow in a guard included', () => {
    expect(
      withBudget(() => {
        throw new Error('from mathjs');
      }),
    ).toEqual({ kind: 'failed' });
    expect(
      withBudget(() =>
        guard(() => {
          throw new RangeError('Maximum call stack size exceeded');
        }),
      ),
    ).toEqual({ kind: 'failed' });
  });

  test('refuses the call after the last one the budget allows, and starts each evaluation afresh', () => {
    const calls = (n: number) => () => {
      for (let i = 0; i < n; i++) countCall();
      return n;
    };
    expect(withBudget(calls(10_000_000))).toEqual({ kind: 'value', value: 10_000_000 });
    expect(withBudget(calls(10_000_001))).toMatchObject({ kind: 'refused', refusal: { code: 'too-large' } });
  });

  test('refuses the unit factor after the last one the budget allows, and starts each evaluation afresh', () => {
    const factors = (units: number) => () => {
      for (let i = 0; i < units; i++) countFactors(32);
      return units;
    };
    expect(withBudget(factors(3_125))).toEqual({ kind: 'value', value: 3_125 });
    expect(
      withBudget(() => {
        factors(3_125)();
        countFactors(1);
      }),
    ).toMatchObject({ kind: 'refused', refusal: { code: 'too-large' } });
    expect(withBudget(factors(3_125))).toEqual({ kind: 'value', value: 3_125 });
  });

  test('refuses the level after the last one that may be open, counts closed levels again, and starts afresh', () => {
    expect(
      withBudget(() => {
        descend(3_000);
        descend(1_000);
        ascend(1_000);
        descend(1_000);
        return 'at the cap';
      }),
    ).toEqual({ kind: 'value', value: 'at the cap' });
    expect(
      withBudget(() => {
        descend(4_000);
        descend(1);
      }),
    ).toMatchObject({ kind: 'refused', refusal: { code: 'too-deep' } });
    expect(
      withBudget(() => {
        descend(4_000);
        return 'afresh';
      }),
    ).toEqual({ kind: 'value', value: 'afresh' });
  });
});
