import { ToolError } from '../errors.ts';

// Up to base 36 the digits are the letters of one case and either case is read; above it the alphabet is the
// base-64 one with its upper-case letters, so it is case-sensitive.
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ+/';
const MAX_CASE_INSENSITIVE_BASE = 36;

const invalidDigit = () =>
  new ToolError('invalid-digit', 'The value has a character that is not a digit of its base.', { field: 'value' });

function digitValue(character: string, base: number): number {
  // ASCII only: toLowerCase would also turn the Kelvin sign (U+212A) into a `k`.
  const index = ALPHABET.indexOf(
    base > MAX_CASE_INSENSITIVE_BASE ? character : character.replace(/[A-Z]/, (letter) => letter.toLowerCase()),
  );
  if (index < 0 || index >= base) throw invalidDigit();
  return index;
}

function parse(text: string, base: number): bigint {
  const negative = text.startsWith('-');
  const digits = negative ? text.slice(1) : text;
  if (digits === '') throw invalidDigit();
  let value = 0n;
  const radix = BigInt(base);
  // `for...of` walks code points, so a character outside the alphabet (even an astral one) is one refusal.
  for (const character of digits) value = value * radix + BigInt(digitValue(character, base));
  return negative ? -value : value;
}

function write(value: bigint, base: number, uppercase: boolean): string {
  if (base <= MAX_CASE_INSENSITIVE_BASE) {
    const text = value.toString(base);
    return uppercase ? text.toUpperCase() : text;
  }
  if (value === 0n) return '0';
  const radix = BigInt(base);
  let rest = value < 0n ? -value : value;
  const digits: string[] = [];
  while (rest > 0n) {
    digits.push(ALPHABET.charAt(Number(rest % radix)));
    rest /= radix;
  }
  return `${value < 0n ? '-' : ''}${digits.reverse().join('')}`;
}

/** The integer `value` written in base 2, 8, 10, 16 and 64 and in the base `to`. Arbitrarily large, exact. */
export function convertBase(input: { value: string; from: number; to: number; uppercase: boolean }): {
  binary: string;
  octal: string;
  decimal: string;
  hex: string;
  base64: string;
  custom: string;
} {
  // BigInt has no negative zero, so "-0" comes out as plain 0 without a special case.
  const value = parse(input.value.trim(), input.from);
  const { uppercase } = input;
  return {
    binary: write(value, 2, uppercase),
    octal: write(value, 8, uppercase),
    decimal: write(value, 10, uppercase),
    hex: write(value, 16, uppercase),
    base64: write(value, 64, uppercase),
    custom: write(value, input.to, uppercase),
  };
}
