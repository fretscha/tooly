// Test support only, never exported from the index: mulberry32, seeded and NOT a secure generator. Production code
// takes its randomness from the source it is handed, so tests hand it this one for reproducible results.
export interface SeededSource {
  now(): Date;
  randomBytes(length: number): Uint8Array;
}

export function seededSource(seed = 1, now = '2026-01-01T00:00:00.000Z'): SeededSource {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    now: () => new Date(now),
    randomBytes: (length) => Uint8Array.from({ length }, () => Math.floor(next() * 256)),
  };
}
