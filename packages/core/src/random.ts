export interface RandomSource {
  randomBytes(length: number): Uint8Array;
}

const MAX_BELOW = 2 ** 32;

/** Uniform integer in [0, n); n is an integer from 1 to 2^32. Rejection sampling, no modulo bias. */
export function randomBelow(n: number, source: RandomSource): number {
  // A range error is a bug in the calling tool, not bad user input, so it is not a ToolError.
  if (!Number.isInteger(n) || n < 1 || n > MAX_BELOW) {
    throw new RangeError('randomBelow needs an integer n from 1 to 2^32');
  }
  if (n === 1) {
    return 0;
  }
  // The fewest bytes that cover n keep the rejected share under half, so the loop ends quickly.
  const byteCount = Math.ceil(Math.log2(n) / 8);
  const range = 256 ** byteCount;
  const limit = range - (range % n);
  for (;;) {
    const bytes = source.randomBytes(byteCount);
    let value = 0;
    for (const byte of bytes) {
      value = value * 256 + byte;
    }
    if (value < limit) {
      return value % n;
    }
  }
}

/** Uniform float in [0, 1) from 32 random bits. */
export function randomFloat(source: RandomSource): number {
  let value = 0;
  for (const byte of source.randomBytes(4)) {
    value = value * 256 + byte;
  }
  return value / MAX_BELOW;
}
