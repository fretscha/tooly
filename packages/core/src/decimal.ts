/**
 * Exact arithmetic on the decimals a person typed. 0.1 and 98.6 have no exact binary form, so doubles drift from the
 * value computed by hand (`(98.6 - 32) * 5 / 9` is 36.99999999999999 in binary). A number is read as the decimal its
 * shortest spelling names and every formula runs on fractions of BigInts; only the final rounding to six decimals
 * goes back to a double, and `Number()` of a decimal string is correctly rounded.
 */
export interface Fraction {
  numerator: bigint;
  /** Always positive. */
  denominator: bigint;
}

const SPELLING = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/;
const DECIMALS = 6;
const SCALE = 10n ** BigInt(DECIMALS);

export function fraction(numerator: bigint, denominator = 1n): Fraction {
  return denominator < 0n ? { numerator: -numerator, denominator: -denominator } : { numerator, denominator };
}

/** A finite number as the decimal its shortest spelling names. */
export function exact(value: number): Fraction {
  const match = SPELLING.exec(String(value));
  if (match === null) throw new RangeError('not a finite number');
  const [, sign = '', whole = '', decimals = '', exponentText = '0'] = match;
  const digits = BigInt(sign + whole + decimals);
  const exponent = Number(exponentText) - decimals.length;
  return exponent >= 0 ? fraction(digits * 10n ** BigInt(exponent)) : fraction(digits, 10n ** BigInt(-exponent));
}

export const add = (a: Fraction, b: Fraction): Fraction =>
  fraction(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator);

export const subtract = (a: Fraction, b: Fraction): Fraction => add(a, fraction(-b.numerator, b.denominator));

export const multiply = (a: Fraction, b: Fraction): Fraction =>
  fraction(a.numerator * b.numerator, a.denominator * b.denominator);

export const divide = (a: Fraction, b: Fraction): Fraction =>
  fraction(a.numerator * b.denominator, a.denominator * b.numerator);

export const isNegative = (a: Fraction): boolean => a.numerator < 0n;

/** Six decimals, a half rounded away from zero as in a hand calculation. A tiny negative value gives 0, not -0. */
export function roundToSix(a: Fraction): number {
  const scaled = a.numerator * SCALE;
  const magnitude = scaled < 0n ? -scaled : scaled;
  const quotient = (2n * magnitude + a.denominator) / (2n * a.denominator);
  return Number(`${scaled < 0n && quotient > 0n ? '-' : ''}${String(quotient)}e-${String(DECIMALS)}`);
}
