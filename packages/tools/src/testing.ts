import type { Deps, DnsResolver } from './deps.ts';

// Test support only: its own subpath, so no production module (server, worker, index) can pull it in.
// mulberry32: Fixtures need reproducible bytes; it is NOT a secure generator.
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function createFixedDeps(options: { now?: Date; seed?: number; dns?: DnsResolver } = {}): Deps {
  const now = options.now ?? new Date('2026-01-01T00:00:00.000Z');
  const next = mulberry32(options.seed ?? 1);
  const deps: Deps = {
    now: () => new Date(now),
    randomBytes(length) {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        out[i] = Math.floor(next() * 256);
      }
      return out;
    },
  };
  if (options.dns) {
    deps.dns = options.dns;
  }
  return deps;
}
