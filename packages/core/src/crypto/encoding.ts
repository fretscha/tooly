import { hexToUint8Array, uint8ArrayToHex } from 'uint8array-extras';
import { encodeBase64 } from '../base64.ts';
import { ToolError } from '../errors.ts';

export type ByteEncoding = 'hex' | 'base64' | 'base64url' | 'binary';

const encoder = new TextEncoder();
const HEX = /^(?:[0-9a-fA-F]{2})*$/;

/** The one lone-surrogate check of the project; `field` is left out for callers that report no field. */
export function assertWellFormed(text: string, field?: string): void {
  // TextEncoder would silently replace a lone surrogate with U+FFFD, so the bytes would not be the ones typed.
  if (!text.isWellFormed()) {
    throw new ToolError(
      'invalid-unicode',
      'The value contains a lone surrogate and cannot be encoded as UTF-8.',
      field === undefined ? {} : { field },
    );
  }
}

/** UTF-8 bytes; a lone surrogate is `invalid-unicode` on `field`. */
export function utf8Bytes(text: string, field: string): Uint8Array {
  assertWellFormed(text, field);
  return encoder.encode(text);
}

export function encodeBytes(bytes: Uint8Array, encoding: ByteEncoding): string {
  switch (encoding) {
    case 'hex':
      return uint8ArrayToHex(bytes);
    case 'base64':
      return encodeBase64(bytes);
    case 'base64url':
      // Unpadded, as JWT and most URL uses expect.
      return encodeBase64(bytes, { urlSafe: true }).replace(/=+$/, '');
    case 'binary':
      return Array.from(bytes, (byte) => byte.toString(2).padStart(8, '0')).join('');
  }
}

/** Even-length hex, either case; otherwise `invalid-hex` on `field`. */
export function hexToBytes(hex: string, field: string): Uint8Array {
  // The library is lenient about what it accepts, so the pattern pins what is refused (whitespace, prefixes).
  if (!HEX.test(hex)) {
    throw new ToolError('invalid-hex', 'The value must be an even number of hexadecimal digits.', { field });
  }
  return hexToUint8Array(hex);
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  // The length is not a secret in any caller; the content comparison must not stop at the first difference.
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return difference === 0;
}
