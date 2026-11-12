import { base64ToUint8Array, uint8ArrayToBase64 } from 'uint8array-extras';
import { ToolError } from './errors.ts';

export type Base64Alphabet = 'base64' | 'base64url' | 'either';

const ALPHABETS: Record<Base64Alphabet, RegExp> = {
  base64: /^[A-Za-z0-9+/]*={0,2}$/,
  base64url: /^[A-Za-z0-9_-]*={0,2}$/,
  // Either alphabet, but never a mix of both.
  either: /^(?:[A-Za-z0-9+/]*|[A-Za-z0-9_-]*)={0,2}$/,
};

// The library encodes blocks of 65 535 bytes through String.fromCodePoint.apply, which overflows the much smaller stack
// of a Web Worker (where the browser runs every mode). Measured in Chrome 157: a worker handles 50 000 arguments but
// not 65 535. 12 288 leaves a wide margin below that limit and is a multiple of 3, so every block but the last
// encodes without padding.
export const ENCODE_BLOCK_BYTES = 12_288;

export function encodeBase64(bytes: Uint8Array, options: { urlSafe?: boolean } = {}): string {
  const encoderOptions = options.urlSafe ? { urlSafe: true } : undefined;
  let encoded = '';
  for (let start = 0; start < bytes.length; start += ENCODE_BLOCK_BYTES) {
    encoded += uint8ArrayToBase64(bytes.subarray(start, start + ENCODE_BLOCK_BYTES), encoderOptions);
  }
  return encoded;
}

export function decodeBase64(text: string, alphabet: Base64Alphabet, label = 'Base64'): Uint8Array {
  // uint8array-extras is lenient (it accepts both alphabets mixed), so enforce the chosen one first.
  const cleaned = text.replace(/\s+/g, '');
  if (!ALPHABETS[alphabet].test(cleaned)) {
    throw new ToolError('invalid-base64', `The input is not valid ${label}.`);
  }
  try {
    return base64ToUint8Array(cleaned);
  } catch (cause) {
    throw new ToolError('invalid-base64', `The input is not valid ${label}.`, { cause });
  }
}
