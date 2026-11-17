import { describe, expect, it } from 'vitest';
import { seededSource } from './testSupport.ts';

describe('seededSource', () => {
  it('is deterministic per seed and advances between calls', () => {
    expect(seededSource(3).randomBytes(8)).toEqual(seededSource(3).randomBytes(8));
    expect(seededSource(3).randomBytes(8)).not.toEqual(seededSource(4).randomBytes(8));
    const source = seededSource();
    expect(source.randomBytes(8)).not.toEqual(source.randomBytes(8));
  });

  it('reproduces the generator the older core tests carry (mulberry32, seed 7)', () => {
    // The first four bytes from mulberry32(7), computed from the algorithm in ids.test.ts.
    expect(seededSource(7).randomBytes(4)).toEqual(expectedMulberry(7, 4));
  });

  it('returns a copy of the given time on each call', () => {
    const source = seededSource(1, '2030-05-06T07:08:09.000Z');
    expect(source.now().toISOString()).toBe('2030-05-06T07:08:09.000Z');
    expect(source.now()).not.toBe(source.now());
  });
});

function expectedMulberry(seed: number, length: number): Uint8Array {
  let state = seed >>> 0;
  return Uint8Array.from({ length }, () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * 256);
  });
}
