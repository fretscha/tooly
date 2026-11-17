import type { DnsResolver } from '@tooly/core';
import { createDefaultDeps, registry } from '@tooly/tools';
import { describe, expect, it } from 'vitest';
import type { WorkerPool } from '../worker/pool.ts';
import { buildApp } from './helpers.ts';

// A mode without `heavy` runs on the server's event loop, where the call time limit cannot interrupt it: while it
// runs, every other request (and /healthz) waits. Each such mode is listed here with the costliest input its schema
// accepts, so a new inline mode cannot ship without someone timing its worst case. A mode that misses the budget
// belongs in the pool (`heavy: true`) or needs tighter input bounds.
const BUDGET_MS = 1_000;

// The default MAX_BODY_BYTES is 1 MiB; leave room for the rest of the JSON body.
const BODY_FILL = 1_000_000;
// 780,000 bytes are 1,040,000 Base64 characters.
const FILE_BASE64 = Buffer.alloc(780_000, 0xfe).toString('base64');
const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
// A well-formed HS256 token of nearly the 16,384-character limit; its signature does not match, which verify reports.
const BIG_TOKEN = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ data: 'x'.repeat(12_000) })}.${'s'.repeat(43)}`;
// BIP-39's all-zero 256-bit test vector.
const MNEMONIC_24 = `${'abandon '.repeat(23)}art`;
const longName = `${'a'.repeat(62)}.`.repeat(4).slice(0, 253);

// A resolver that answers at once with many long records for every type: the mode's own work is what is timed.
const bigResolver: DnsResolver = {
  resolve: () => Promise.resolve(Array.from({ length: 1_000 }, (_, i) => `${String(i)} ${'x'.repeat(250)}`)),
};

const WORST_INPUT: Record<string, Record<string, unknown>> = {
  'bip39/generate': { words: 24, language: 'japanese' },
  'bip39/from-entropy': { entropy: 'f'.repeat(64), language: 'japanese' },
  'bip39/to-entropy': { mnemonic: MNEMONIC_24, language: 'english' },
  'dns-lookup/lookup': {
    name: longName,
    types: ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'CAA', 'SRV', 'PTR'],
  },
  'file-base64/encode': { data: FILE_BASE64, mime: 'application/octet-stream' },
  'id/generate': {
    kind: 'uuid-v5',
    count: 1_000,
    namespace: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
    name: 'n'.repeat(BODY_FILL),
  },
  'id/inspect': { id: '0'.repeat(256) },
  'ip/subnet': { cidr: '0.0.0.0/0' },
  'ip/range': { start: '0.0.0.0', end: '255.255.255.255' },
  'ip/convert': { address: '255.255.255.255' },
  'ip/ula': { subnet: 65_535 },
  'jwt/decode': { token: BIG_TOKEN },
  'jwt/verify': { token: BIG_TOKEN, key: 'k'.repeat(16_384) },
  'jwt/sign': { payload: { data: 'p'.repeat(BODY_FILL - 20_000) }, key: 'k'.repeat(16_384), alg: 'HS512' },
  'lorem/generate': { paragraphs: 100, sentences: 50, words: 50, startWithLorem: true, asHtml: true },
  'mac/generate': { count: 100, prefix: '', separator: 'colon', uppercase: true },
  'mac/lookup': { address: 'FC:FB:FB:01:23:45' },
  'otp/generate': { secret: 'A'.repeat(256), algorithm: 'sha512', digits: 8, period: 1 },
  'otp/verify': { secret: 'A'.repeat(256), algorithm: 'sha512', digits: 8, period: 1, window: 10, code: '12345678' },
  'otp/new-secret': {},
  'random-port/generate': { min: 1, max: 65_535 },
  'regex/cheat-sheet': {},
  'text-transform/slug': { text: 'Aß&a♥∞ '.repeat(1_428), separator: 'hyphen', lowercase: false },
  'text-transform/numeronym': { text: `a${'\u0301'.repeat(9_999)}` },
  'text-transform/obfuscate': { text: '👩‍👩‍👧 '.repeat(1_111), keepFirst: 100, keepLast: 100, keepSpaces: true },
  'token/generate': { length: 512, uppercase: true, lowercase: true, numbers: true, symbols: true },
};

const unusedPool: WorkerPool = {
  run: () => Promise.reject(new Error('An inline mode reached the pool')),
  close: () => Promise.resolve(),
};

const inlineModes = registry
  .apiModes()
  .filter(({ mode }) => mode.heavy !== true)
  .map(({ tool, mode }) => `${tool.slug}/${mode.id}`);

describe('inline API modes', () => {
  it('has a worst-case input for every mode that runs on the event loop, and none for any other', () => {
    expect(Object.keys(WORST_INPUT).sort()).toEqual([...inlineModes].sort());
  });

  it.each(inlineModes)(
    '%s answers its costliest accepted input inside the budget',
    async (name) => {
      // The server's own random source: drawing from it is part of what a random mode costs.
      const { post } = buildApp(unusedPool, {}, registry, { deps: createDefaultDeps({ dns: bigResolver }) });
      const body = WORST_INPUT[name];
      expect(body, `${name} has no worst-case input`).toBeDefined();
      // The first call loads lazily imported data (word lists, the vendor table); only the second is timed.
      await post(`/api/v1/${name}`, body);
      const started = performance.now();
      const res = await post(`/api/v1/${name}`, body);
      const elapsed = performance.now() - started;
      // A refusal is fine (the schema may accept a shape the tool rejects); an internal error or a timeout is not.
      expect([200, 422]).toContain(res.status);
      expect(elapsed).toBeLessThan(BUDGET_MS);
    },
    30_000,
  );
});
