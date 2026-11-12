import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENCODE_BLOCK_BYTES, decodeBase64, encodeBase64 } from './base64.ts';

describe('encodeBase64 on large inputs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Found by the end-to-end suite: the browser runs this inside a Web Worker, whose stack is much smaller than the
  // main thread's. uint8array-extras builds its string with String.fromCodePoint.apply over blocks of 65 535 bytes,
  // and that call overflows the worker stack, so encoding a few tens of kilobytes failed with a RangeError there.
  // Node's stack is large enough to hide the problem, so the test bounds the size of every call instead.
  it('never passes a huge argument list to String.fromCodePoint', () => {
    const original = String.fromCodePoint.bind(String);
    let largest = 0;
    vi.spyOn(String, 'fromCodePoint').mockImplementation((...codePoints: number[]) => {
      largest = Math.max(largest, codePoints.length);
      return original(...codePoints);
    });
    const bytes = new Uint8Array(200_000).map((_, index) => index % 251);
    encodeBase64(bytes);
    expect(largest).toBeLessThanOrEqual(ENCODE_BLOCK_BYTES);
  });

  it('still encodes correctly across block boundaries, with and without the URL-safe alphabet', () => {
    for (const length of [0, 1, 2, 3, ENCODE_BLOCK_BYTES - 1, ENCODE_BLOCK_BYTES, ENCODE_BLOCK_BYTES + 1, 100_003]) {
      const bytes = new Uint8Array(length).map((_, index) => (index * 7) % 256);
      const expected = referenceEncode(bytes);
      expect(encodeBase64(bytes)).toBe(expected);
      expect(encodeBase64(bytes, { urlSafe: true })).toBe(
        expected.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''),
      );
      expect(decodeBase64(expected, 'base64')).toEqual(bytes);
    }
  });
});

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** RFC 4648 section 4, written out so the expectation does not depend on the code under test. */
function referenceEncode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a = 0, b = 0, c = 0] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const word = (a << 16) | (b << 8) | c;
    const chars = [word >> 18, (word >> 12) & 63, (word >> 6) & 63, word & 63].map((n) => ALPHABET.charAt(n));
    const missing = Math.max(0, i + 3 - bytes.length);
    out += chars.slice(0, 4 - missing).join('') + '='.repeat(missing);
  }
  return out;
}
