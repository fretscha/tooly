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
