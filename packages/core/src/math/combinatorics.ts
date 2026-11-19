import type { MathJsInstance } from 'mathjs';
import { refuse } from './bounds.ts';

// Allowed mathjs functions whose time grows with an argument's value rather than with the input's length, as read in
// the mathjs 15.2.0 source. Each bound below answers at once what mathjs would answer mathematically, or refuses
// (`too-large`) arguments its algorithm cannot count; every other call goes to mathjs unchanged, so ordinary results
// stay mathjs's own (math.test.ts compares them with plain mathjs).
//
// - `combinations`, `combinationsWithRep` and `permutations` multiply one factor per loop step: C(1e12, 5e11) runs for
//   hours. Their helper `product(i, n)` halves a range with `(n + i) >> 1`, a 32-bit shift, so a range reaching past
//   2^31 never ends, overflows the stack or gives a wrong number. Above 2^53 adding one to an integer leaves it as it
//   is, so the loop of `combinations` never ends, and `product` returns a wrong number for an empty range.
// - `isPrime` tries divisors up to the square root, about 16 million steps near 2^53 (covered by the 5 s limit), but
//   for Infinity it never ends.
// - `zeta` of a complex number sums a series whose length grows with the imaginary part, in time proportional to its
//   square: zeta(1e4i) takes 13 s.
// - `factorial`, `gamma` and the one-argument `permutations` return Infinity above 171 before any loop, and
//   `multinomial` is not allowed (it takes a list), so they need no bound.

type Implementation = (...args: unknown[]) => unknown;
type Bound = (implementation: Implementation, math: MathJsInstance) => Implementation;

/** A result with at least this many factors, each at least 2, is at least 2^1024: above the largest double. */
const OVERFLOW_FACTORS = 1024;
/** A product of this many distinct positive integers is at least 171!, which is above the largest double. */
const OVERFLOW_FACTORIAL = 171;
/** The largest `from + to` that mathjs's `product(from, to)` halves correctly. */
const PRODUCT_SUM_LIMIT = 2 ** 31 - 1;
/**
 * From this imaginary part on, mathjs's zeta series takes factorials above 170: its terms are Infinity divided by
 * Infinity and the result is NaN + NaNi. mathjs sums round(19.5 + 0.9 |Im|) terms and is NaN from 86 terms on
 * (|Im| > 73.3); 80 leaves a margin, and below it the series costs a few milliseconds.
 */
const ZETA_NAN_IMAGINARY = 80;

/** What mathjs accepts as a count: a finite, non-negative integer. Anything else goes on to mathjs, which refuses it. */
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** Refuses a product of more than one factor that mathjs's `product(from, to)` cannot compute. */
function checkProduct(from: number, to: number): void {
  if (to - from >= 1 && from + to > PRODUCT_SUM_LIMIT) refuse('too-large');
}

const combinations: Bound = (implementation) => (n, k) => {
  if (isCount(n) && isCount(k) && k <= n) {
    if (Math.min(k, n - k) >= OVERFLOW_FACTORS) return Infinity;
    if (n > Number.MAX_SAFE_INTEGER) refuse('too-large');
  }
  return implementation(n, k);
};

// C(n + k - 1, k); mathjs multiplies min(k, n - 1) factors that end at n + k - 1.
const combinationsWithRep: Bound = (implementation) => (n, k) => {
  if (isCount(n) && isCount(k) && n >= 1) {
    const factors = Math.min(k, n - 1);
    if (factors >= OVERFLOW_FACTORS) return Infinity;
    const top = n + k - 1;
    if (top > Number.MAX_SAFE_INTEGER) refuse('too-large');
    checkProduct(top - factors + 1, top);
  }
  return implementation(n, k);
};

// n (n - 1) ... (n - k + 1)
const permutations: Bound = (implementation) => (n, k) => {
  if (isCount(n) && isCount(k) && k <= n) {
    if (k >= OVERFLOW_FACTORIAL) return Infinity;
    if (n > Number.MAX_SAFE_INTEGER) refuse('too-large');
    checkProduct(n - k + 1, n);
  }
  return implementation(n, k);
};

// No number is prime that is not finite; mathjs answers -Infinity already.
const isPrime: Bound = (implementation) => (x) => (x === Infinity ? false : implementation(x));

const zeta: Bound = (implementation, math) => (s) => {
  const { im } = s as { im: number };
  return Math.abs(im) >= ZETA_NAN_IMAGINARY ? math.complex(NaN, NaN) : implementation(s);
};

/** The bounds by function name and typed-function signature, as mathjs 15.2.0 spells the signatures. */
export const BOUNDS: Readonly<Record<string, Readonly<Record<string, Bound>>>> = {
  combinations: { 'number,number': combinations },
  combinationsWithRep: { 'number,number': combinationsWithRep },
  permutations: { 'number,number': permutations },
  isPrime: { number: isPrime },
  zeta: { Complex: zeta },
};
