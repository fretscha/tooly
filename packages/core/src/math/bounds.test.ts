import { describe, expect, test } from 'vitest';
import { guard, refuse, withBudget } from './bounds.ts';

describe('withBudget', () => {
  test('reports an error of the guard code as internal, not as a fault of the expression', () => {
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
});
