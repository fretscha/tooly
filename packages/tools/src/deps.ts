import type { DnsRecordType, DnsResolver } from '@tooly/core';

export type { DnsRecordType, DnsResolver };

export interface Deps {
  now(): Date;
  randomBytes(length: number): Uint8Array;
  dns?: DnsResolver;
}

// crypto.getRandomValues throws for requests over 65536 bytes.
const MAX_RANDOM_CHUNK = 65_536;

export function createDefaultDeps(extra: Partial<Deps> = {}): Deps {
  return {
    now: () => new Date(),
    randomBytes(length) {
      const out = new Uint8Array(length);
      for (let offset = 0; offset < length; offset += MAX_RANDOM_CHUNK) {
        globalThis.crypto.getRandomValues(out.subarray(offset, offset + MAX_RANDOM_CHUNK));
      }
      return out;
    },
    ...extra,
  };
}

// mulberry32: test support only. Fixtures need reproducible bytes; it is NOT a secure generator.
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
