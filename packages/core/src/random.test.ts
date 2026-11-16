import { describe, expect, it } from 'vitest';
import { randomBelow, randomFloat, type RandomSource } from './random.ts';

// Bytes 0..255 in a loop: the byte a draw reads is known, so a biased reduction would show in the counts.
function cycling(): RandomSource & { read: number } {
  const source = {
    read: 0,
    randomBytes(length: number): Uint8Array {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        out[i] = source.read % 256;
        source.read++;
      }
      return out;
    },
  };
  return source;
}

function constant(byte: number): RandomSource {
  return { randomBytes: (length) => new Uint8Array(length).fill(byte) };
}

describe('randomBelow', () => {
  it('hits every value equally often: draws rejected for bias do not count', () => {
    const source = cycling();
    const counts = new Array<number>(6).fill(0);
    for (let i = 0; i < 6000; i++) {
      const value = randomBelow(6, source);
      counts[value] = (counts[value] ?? 0) + 1;
    }
    expect(counts).toEqual([1000, 1000, 1000, 1000, 1000, 1000]);
    // 252 of every 256 bytes are accepted, so the 6,000 results cost more than 6,000 bytes.
    expect(source.read).toBeGreaterThan(6000);
  });

  it('is 0 for n of 1 without reading bytes', () => {
    const source = cycling();
    expect(randomBelow(1, source)).toBe(0);
    expect(source.read).toBe(0);
  });

  it('stays in range for the largest n, 2^32, which never rejects', () => {
    expect(randomBelow(2 ** 32, constant(0xff))).toBe(2 ** 32 - 1);
    expect(randomBelow(2 ** 32, constant(0))).toBe(0);
  });

  it('rejects a draw in the biased tail of a wider range and draws again', () => {
    // n = 300 needs two bytes (65536 values); 65535 is above the 65400 limit, so 0xffff is skipped.
    const draws = [0xff, 0xff, 0x01, 0x2c];
    const source: RandomSource = { randomBytes: (length) => Uint8Array.from(draws.splice(0, length)) };
    expect(randomBelow(300, source)).toBe(0x012c % 300);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 32 + 1])('throws a RangeError for n = %s', (n) => {
    expect(() => randomBelow(n, cycling())).toThrow(RangeError);
  });
});

describe('randomFloat', () => {
  it('is 0 for four zero bytes', () => {
    expect(randomFloat(constant(0))).toBe(0);
  });

  it('is below 1 for four 0xff bytes', () => {
    const value = randomFloat(constant(0xff));
    expect(value).toBeLessThan(1);
    expect(value).toBeGreaterThan(0.999999);
  });

  it('reads exactly four bytes, most significant first', () => {
    const source: RandomSource = {
      randomBytes: (length) => (length === 4 ? Uint8Array.of(0x80, 0, 0, 0) : new Uint8Array(0)),
    };
    expect(randomFloat(source)).toBe(0.5);
  });
});
