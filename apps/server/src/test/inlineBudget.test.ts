import type { DnsResolver } from '@tooly/core';
import { createDefaultDeps, registry } from '@tooly/tools';
import { describe, expect, it } from 'vitest';
import type { WorkerPool } from '../worker/pool.ts';
import { buildApp } from './helpers.ts';

// A mode without `heavy` runs on the server's event loop, where the call time limit cannot interrupt it: while it
// runs, every other request (and /healthz) waits. Each such mode is listed here with the costliest input its schema
// accepts and the status that input must get, so a new inline mode cannot ship without someone timing its worst
// case. A mode that misses the budget belongs in the pool (`heavy: true`) or needs tighter input bounds.
// The 1 s is the limit this server promises for uninterruptible main-thread work, not a regression check on speed;
// that is why the ten-times-the-measured-value rule for wall-clock assertions does not apply here.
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
const ints = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i).join(',');
// A list in each of the five fields, within the 200 characters the schema allows.
const CRON_LISTS = [ints(0, 14), ints(0, 23), ints(1, 20), ints(1, 12), ints(0, 6)].join(' ');
const longName = `${'a'.repeat(62)}.`.repeat(4).slice(0, 253);

// A resolver that answers at once with many long records for every type: the mode's own work is what is timed.
const bigResolver: DnsResolver = {
  resolve: () => Promise.resolve(Array.from({ length: 1_000 }, (_, i) => `${String(i)} ${'x'.repeat(250)}`)),
};

interface Row {
  body: Record<string, unknown>;
  /** What the input must answer. A row that is not 200 says why next to it: a refusal times validation only. */
  status: number;
}
const accepted = (body: Record<string, unknown>): Row => ({ body, status: 200 });

const WORST_INPUT: Record<string, Row> = {
  // The longest value (1,000 digits of base 64 is a 6,000-bit number) with the pair of bases that measured slowest of
  // all 63 x 63: base 64 into base 37, about 2.6 ms a call, far below the 100 ms limit for inline modes.
  'base/convert': accepted({ value: '/'.repeat(1_000), from: 64, to: 37, uppercase: true }),
  'bip39/generate': accepted({ words: 24, language: 'japanese' }),
  'bip39/from-entropy': accepted({ entropy: 'f'.repeat(64), language: 'japanese' }),
  'bip39/to-entropy': accepted({ mnemonic: MNEMONIC_24, language: 'english' }),
  // Long lists in every field are the costliest of nine accepted shapes measured: about 2.2 ms on the first call and
  // 0.07 ms after it, against 1.8 ms and 0.05 ms for a single list of all 60 minutes; far below the 100 ms limit.
  'cron/explain': accepted({ expression: CRON_LISTS, verbose: true, use24h: false, daysStartAtZero: true }),
  // The 64-character limit cannot be reached by a valid value; this is the longest spelling with a full fraction.
  'date-time/convert': accepted({ value: '-1795005296.123456789', from: 'unix-s' }),
  'dns-lookup/lookup': accepted({
    name: longName,
    types: ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'CAA', 'SRV', 'PTR'],
  }),
  // The cost is the same for every accepted input (a few multiplications and one date). This one uses the largest span
  // and the longest start spelling.
  'eta/calculate': accepted({
    total: 1e12,
    amount: 1e12,
    span: 1e6,
    unit: 'days',
    start: '0001-01-01 00:00:00.123456789-23:59',
  }),
  'file-base64/encode': accepted({ data: FILE_BASE64, mime: 'application/octet-stream' }),
  // The costliest of the shapes measured (a valid IBAN of 33 characters, the longest there is, which also extracts
  // the parts): about 0.004 ms a call, against 0.001 to 0.003 ms for junk of 64 characters. Far below the 100 ms limit.
  'iban/validate': accepted({ iban: 'RU0304452522540817810538091310419' }),
  'id/generate': accepted({
    kind: 'uuid-v5',
    count: 1_000,
    namespace: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
    name: 'n'.repeat(BODY_FILL),
  }),
  'id/inspect': accepted({ id: '0'.repeat(256) }),
  'ip/subnet': accepted({ cidr: '0.0.0.0/0' }),
  'ip/range': accepted({ start: '0.0.0.0', end: '255.255.255.255' }),
  'ip/convert': accepted({ address: '255.255.255.255' }),
  'ip/ula': accepted({ subnet: 65_535 }),
  'jwt/decode': accepted({ token: BIG_TOKEN }),
  'jwt/verify': accepted({ token: BIG_TOKEN, key: 'k'.repeat(16_384) }),
  'jwt/sign': accepted({ payload: { data: 'p'.repeat(BODY_FILL - 20_000) }, key: 'k'.repeat(16_384), alg: 'HS512' }),
  'lorem/generate': accepted({ paragraphs: 100, sentences: 50, words: 50, startWithLorem: true, asHtml: true }),
  'mac/generate': accepted({ count: 100, prefix: '', separator: 'colon', uppercase: true }),
  'mac/lookup': accepted({ address: 'FC:FB:FB:01:23:45' }),
  'otp/generate': accepted({ secret: 'A'.repeat(256), algorithm: 'sha512', digits: 8, period: 1 }),
  'otp/verify': accepted({
    secret: 'A'.repeat(256),
    algorithm: 'sha512',
    digits: 8,
    period: 1,
    window: 10,
    code: '12345678',
  }),
  'otp/new-secret': accepted({}),
  // The costliest of the shapes of up to 64 characters measured (all digits, all plus signs, brackets and dashes,
  // letters, mixed scripts, tel: URIs with long parameters, extensions, vanity letters, padding): 0.005 to 0.027 ms a
  // call, the most for this padded British number that is accepted and read in full. Far below the 100 ms limit for
  // inline modes.
  'phone/parse': accepted({ number: `${'020 7946 0958'.padEnd(63, ' ')}0`, defaultCountry: 'GB' }),
  // The costliest accepted input: 600 empty-valued parameters fill most of the 2,000 characters of the URL; the
  // platform parses them in well under a millisecond.
  'url/parse': accepted({ url: `https://example.org/?${'a=&'.repeat(600)}` }),
  // A safelink near the 8,000-character limit: the wrapped link is percent-encoded, which makes it the longest the
  // decoder must read in full.
  'safelink/decode': accepted({
    url: `https://eur01.safelinks.protection.outlook.com/?url=${encodeURIComponent(`https://example.org/?${'a=1&'.repeat(980)}`)}`,
  }),
  // 21 shapes of 1,000 characters were timed (each of ( / ; space 0 ) a . _ repeated, 'Mozilla/5.0 (' followed by each,
  // a real user agent repeated, and two repeated fragments); 1,000 opening parentheses were slowest: 2.1 ms on the first
  // call, 0.12 ms after it, far below the 100 ms limit for inline modes.
  'user-agent/parse': accepted({ userAgent: '('.repeat(1_000) }),
  // The costliest of 25 shapes of 100 characters measured (long numbers, nested functions, long runs of spaces, chains
  // of units and signs; scripts and raw output in the task report): every one took 0.003 to 0.02 ms a call, the
  // accepted ones slowest with a long alpha. Far below the 100 ms limit.
  'color/convert': accepted({ color: `oklch(0.5 0.2 120 / 0.${'1'.repeat(77)})` }),
  // Nine booleans and three short strings: well under a millisecond.
  'chmod/calculate': accepted({ ownerRead: true, groupWrite: true, otherExecute: true }),
  // The costliest of 16 shapes of up to 10,000 characters measured with scratchpad/2e/measure-containers.ts (outside
  // the repo; raw output in the task report): 5,000 words after the image 5.3 ms a call, 1,300 distinct volumes or 900
  // networks about 4 ms, 1,400 -e options 2.3 ms, 2,500 one-letter flags 0.4 ms, one 9,900-character quoted word
  // 0.05 ms. Far below the 100 ms limit for inline modes.
  'containers/run-to-compose': accepted({ command: `docker run app ${'a '.repeat(4_990)}` }),
  'basic-auth/generate': accepted({ username: 'u'.repeat(255), password: 'p'.repeat(255) }),
  'random-port/generate': accepted({ min: 1, max: 65_535 }),
  'regex/cheat-sheet': accepted({}),
  // Measured with scratchpad/2e/measure.ts (outside the repo): the reference lists cost 0.000 to 0.01 ms a call, a
  // query of 64 letters included.
  'http-status/list': accepted({}),
  'git-cheat-sheet/list': accepted({}),
  // Every field at its cap, each character an entity: a few string replacements over about 5,000 characters,
  // 0.17 to 0.38 ms a call (scratchpad/2e/measure-metatags.ts; line breaks in every value were cheaper), far below
  // the 100 ms limit for inline modes. The longest result is about 26,000 characters.
  'meta-tags/generate': accepted({
    title: '&"<>\''.repeat(40),
    description: '&"<>\''.repeat(100),
    url: `https://example.org/?${'a=b&'.repeat(500)}`.slice(0, 2_000),
    image: `https://example.org/?${'a=b&'.repeat(500)}`.slice(0, 2_000),
    imageAlt: '&"<>\''.repeat(40),
    siteName: '&"<>\''.repeat(20),
    locale: '&"<>\''.repeat(4),
    type: 'article',
    twitterCard: 'summary_large_image',
    twitterSite: '&"<>\''.repeat(10),
    twitterCreator: '&"<>\''.repeat(10),
  }),
  // The first MIME call reads and indexes mime-db: 3.1 ms measured; after that 0.001 to 0.1 ms. An empty query walks
  // all 1,015 types and is the costliest list; every other query was timed at or below it. Far below the 100 ms limit.
  'mime/by-extension': accepted({ extension: 'mp4' }),
  'mime/by-type': accepted({ type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
  'mime/list': accepted({}),
  // Largest sizes and a 100-character text of characters that all need an entity: a string template, one escape pass
  // and one Base64 of under 1 kB: 0.015 ms a call (scratchpad/2e/measure-svg.ts; plain, emoji and empty text were
  // cheaper), far below the 100 ms limit.
  'svg-placeholder/generate': accepted({
    width: 10_000,
    height: 10_000,
    fontSize: 1_000,
    text: '<&"\''.repeat(25),
    background: '#ffffff',
    color: '#000000',
  }),
  // The largest code, 2,953 characters at level L, of mixed ASCII (the costliest shape). scratchpad/2e/measure-qr.ts
  // (4 shapes at L, the largest ASCII text at M, Q and H, 7 runs each): 12 to 29 ms warm, 52 ms for the very first call
  // of the process (the 'a' shape, a cold start). The exact text below, scratchpad/2e/measure-qr-mixed.ts: 41 ms first,
  // 20 to 22 ms after. Below the 100 ms limit, so not heavy.
  // A Wi-Fi payload is at most a few hundred bytes (341 with the 32-backslash SSID and 63 astral characters; 5 ms).
  'qr/text': accepted({
    text: Array.from({ length: 2_953 }, (_, i) => String.fromCharCode(33 + ((i * i * 7 + i * 13) % 90))).join(''),
    ecc: 'L',
    foreground: '#000000',
    background: '#ffffff',
  }),
  'qr/wifi': accepted({
    ssid: '\\'.repeat(32),
    password: '😀'.repeat(63),
    encryption: 'WPA',
    hidden: true,
    ecc: 'H',
    foreground: '#000000',
    background: '#ffffff',
  }),
  // The longest numeral and its value; about 0.001 ms a call, far below the 100 ms limit for inline modes.
  'roman/to-roman': accepted({ value: 3_888 }),
  'roman/from-roman': accepted({ roman: 'MMMDCCCLXXXVIII' }),
  'text-transform/slug': accepted({ text: 'ﷺ'.repeat(10_000), separator: 'hyphen', lowercase: false }),
  'text-transform/numeronym': accepted({ text: "don't ".repeat(1_666) }),
  'text-transform/obfuscate': accepted({ text: '🇩🇪'.repeat(2_500), keepFirst: 0, keepLast: 0, keepSpaces: false }),
  'token/generate': accepted({ length: 512, uppercase: true, lowercase: true, numbers: true, symbols: true }),
  // Exact fractions of BigInts: the longest decimal spellings a double has make the biggest numerators. The cost is
  // 0.003 to 0.01 ms a call (measured, 1e-300 and 5e-324 inputs included), far below the 100 ms limit for inline modes.
  'units/temperature': accepted({ value: 123456789.12345679, from: 'romer' }),
  'units/percentage': accepted({ operation: 'change', a: 123456789012345.6, b: -0.1234567890123456 }),
};

const unusedPool: WorkerPool = {
  run: () => Promise.reject(new Error('An inline mode reached the pool')),
  close: () => Promise.resolve(),
};

// Every mode the server runs on its event loop: those in the API, and those mounted only on /internal/tools (every
// `runsOn: 'server'` mode, whether or not it is in the API).
const routeOf = new Map<string, string>();
for (const tool of registry.tools) {
  for (const mode of tool.modes) {
    if (mode.heavy === true) continue;
    if (mode.api !== false) routeOf.set(`${tool.slug}/${mode.id}`, `/api/v1/${tool.slug}/${mode.id}`);
    else if (mode.runsOn === 'server')
      routeOf.set(`${tool.slug}/${mode.id}`, `/internal/tools/${tool.slug}/${mode.id}`);
  }
}
const inlineModes = [...routeOf.keys()];

describe('inline API modes', () => {
  it('has a worst-case input for every mode that runs on the event loop, and none for any other', () => {
    expect(Object.keys(WORST_INPUT).sort()).toEqual([...inlineModes].sort());
  });

  it.each(inlineModes)(
    '%s answers its costliest accepted input inside the budget',
    async (name) => {
      // The server's own random source: drawing from it is part of what a random mode costs.
      const { post } = buildApp(unusedPool, {}, registry, { deps: createDefaultDeps({ dns: bigResolver }) });
      const row = WORST_INPUT[name];
      const path = routeOf.get(name);
      if (row === undefined || path === undefined) throw new Error(`${name} has no worst-case input or route`);
      const { body } = row;
      // The first call loads lazily imported data (word lists, the vendor table); only the second is timed.
      await post(path, body);
      const started = performance.now();
      const res = await post(path, body);
      const elapsed = performance.now() - started;
      // Not just "not a 500": a row a schema change turned into a refusal would time validation, not the mode.
      expect(res.status).toBe(row.status);
      expect(elapsed).toBeLessThan(BUDGET_MS);
    },
    30_000,
  );
});
