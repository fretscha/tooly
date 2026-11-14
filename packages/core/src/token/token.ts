import { ToolError } from '../errors.ts';

/** Narrower than the id tool's source: a token needs no clock, so callers only have to supply randomness. */
export interface TokenSource {
  randomBytes(length: number): Uint8Array;
}

export interface TokenInput {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  numbers: boolean;
  symbols: boolean;
}

const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWERCASE = 'abcdefghijklmnopqrstuvwxyz';
const NUMBERS = '0123456789';
const SYMBOLS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';

/** Stops a source that only returns rejected bytes (for example all 255) from looping forever. */
const MAX_ROUNDS = 1_000;

export function generateToken(input: TokenInput, source: TokenSource): string {
  const alphabet =
    (input.uppercase ? UPPERCASE : '') +
    (input.lowercase ? LOWERCASE : '') +
    (input.numbers ? NUMBERS : '') +
    (input.symbols ? SYMBOLS : '');
  if (alphabet.length === 0) {
    throw new ToolError('empty-alphabet', 'Select at least one character type.');
  }
  // Bytes at or above the largest multiple of the alphabet size would make the first characters likelier, so
  // they are discarded instead of wrapped with a modulo.
  const usable = 256 - (256 % alphabet.length);
  let token = '';
  for (let round = 0; token.length < input.length && round < MAX_ROUNDS; round++) {
    const missing = input.length - token.length;
    // Over-asking by the expected rejection rate keeps the loop to about one round.
    const batch = Math.ceil((missing * 256) / usable) + 8;
    for (const byte of source.randomBytes(batch)) {
      if (byte < usable && token.length < input.length) {
        token += alphabet.charAt(byte % alphabet.length);
      }
    }
  }
  if (token.length < input.length) {
    throw new ToolError('random-source-failed', 'The random source did not provide usable bytes.');
  }
  return token;
}
