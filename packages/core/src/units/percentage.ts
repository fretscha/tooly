import { ToolError } from '../errors.ts';
import { divide, exact, fraction, multiply, roundToSix, subtract } from '../decimal.ts';

const HUNDRED = fraction(100n);

/**
 * `of`: `a` percent of `b`. `ratio`: `a` is what percent of `b`. `change`: the change from `a` to `b` in percent,
 * measured against the size of `a`, so a rise from -10 to -5 is +50 and not -50.
 */
export function percentage(input: { operation: 'of' | 'ratio' | 'change'; a: number; b: number }): number {
  const a = exact(input.a);
  const b = exact(input.b);
  switch (input.operation) {
    case 'of':
      // Both factors are at most 1e15, so this cannot overflow.
      return roundToSix(divide(multiply(a, b), HUNDRED));
    case 'ratio':
      if (b.numerator === 0n)
        throw new ToolError('division-by-zero', 'The second number must not be zero.', { field: 'b' });
      return finite(roundToSix(multiply(divide(a, b), HUNDRED)), 'b');
    case 'change': {
      if (a.numerator === 0n)
        throw new ToolError('division-by-zero', 'The first number must not be zero.', { field: 'a' });
      const size = fraction(a.numerator < 0n ? -a.numerator : a.numerator, a.denominator);
      return finite(roundToSix(multiply(divide(subtract(b, a), size), HUNDRED)), 'a');
    }
  }
}

/** A tiny divisor (5e-324) makes the quotient overflow a double, and the API would turn Infinity into null. */
function finite(value: number, divisor: 'a' | 'b'): number {
  if (!Number.isFinite(value)) {
    throw new ToolError('out-of-range', 'The result is too large to be a number.', { field: divisor });
  }
  return value;
}
