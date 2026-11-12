import { customRandom, urlAlphabet } from 'nanoid';
import { decodeTime, encodeTime, incrementBase32 } from 'ulid';
import { v1, v4, v5, v6, v7, validate as isUuid, version as uuidVersion } from 'uuid';
import { ToolError } from '../errors.ts';

export type IdKind = 'uuid-v1' | 'uuid-v4' | 'uuid-v5' | 'uuid-v6' | 'uuid-v7' | 'ulid' | 'nanoid';

export interface IdSource {
  now(): Date;
  randomBytes(length: number): Uint8Array;
}

export interface GenerateOptions {
  kind: IdKind;
  count: number;
  namespace?: string;
  name?: string;
}

export interface InspectResult {
  kind: 'uuid' | 'ulid' | 'unknown';
  version?: number;
  timestamp?: string;
}

const MAX_COUNT = 1000;
const NANOID_LENGTH = 21;
// Offset between the UUID Gregorian epoch (1582-10-15) and the Unix epoch, in milliseconds.
const GREGORIAN_OFFSET_MS = 12_219_292_800_000n;
// noUncheckedIndexedAccess types every index as possibly undefined; random sources return full-length arrays.
const at = (bytes: Uint8Array, index: number): number => bytes[index] ?? 0;
const TIME_MAX = 2 ** 48 - 1;
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ULID_RANDOM_LENGTH = 16;
const ULID_PATTERN = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

// The libraries' stateful defaults read Date.now() and global crypto, so every call passes explicit
// time and random bytes. That also makes them stateless, so ordering within a batch is handled here.

/** All time-based kinds share the 48-bit millisecond range; anything else is a broken clock, not user input. */
function readClock(source: IdSource): number {
  const ms = source.now().getTime();
  if (!Number.isInteger(ms) || ms < 0 || ms > TIME_MAX) {
    throw new ToolError('invalid-time', 'The clock returned a time outside the range 1970 to year 10889.');
  }
  return ms;
}

function generateV1OrV6(kind: 'uuid-v1' | 'uuid-v6', count: number, source: IdSource): string[] {
  const make = kind === 'uuid-v1' ? v1 : v6;
  const random = source.randomBytes(16);
  const clockseq = ((at(random, 8) << 8) | at(random, 9)) & 0x3fff;
  const node = random.slice(10, 16);
  node[0] = at(node, 0) | 0x01; // multicast bit marks a random node id (RFC 9562 section 6.10)
  let msecs = readClock(source);
  let nsecs = 0;
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    ids.push(make({ random, clockseq, node, msecs, nsecs }));
    // 100ns ticks within a millisecond keep ids unique and ordered while the clock is frozen.
    nsecs++;
    if (nsecs >= 10_000) {
      nsecs = 0;
      msecs++;
    }
  }
  return ids;
}

function generateV7(count: number, source: IdSource): string[] {
  const msecs = readClock(source);
  const random = source.randomBytes(16);
  // Same 31-bit sequence seed the library derives; incrementing it keeps a batch sorted within one millisecond.
  let seq = ((at(random, 6) & 0x7f) << 24) | (at(random, 7) << 16) | (at(random, 8) << 8) | at(random, 9);
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    ids.push(v7({ random: source.randomBytes(16), msecs, seq }));
    seq++;
  }
  return ids;
}

function generateUlids(count: number, source: IdSource): string[] {
  // ulid's own factory treats a seed time of 0 as "unset" and falls back to Date.now(), so the time part is
  // encoded here and only the random-part increment (which is clock-free) is delegated to the library.
  const time = encodeTime(readClock(source), 10);
  let random = Array.from(source.randomBytes(ULID_RANDOM_LENGTH), (byte) => CROCKFORD.charAt(byte % 32)).join('');
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    ids.push(time + random);
    if (i < count - 1) {
      random = incrementBase32(random);
    }
  }
  return ids;
}

function generateV5(options: GenerateOptions): string[] {
  if (options.namespace === undefined || options.namespace === '') {
    throw new ToolError('missing-namespace', 'UUID v5 needs a namespace UUID.', { field: 'namespace' });
  }
  if (options.name === undefined) {
    throw new ToolError('missing-name', 'UUID v5 needs a name.', { field: 'name' });
  }
  if (!isUuid(options.namespace)) {
    throw new ToolError('invalid-namespace', 'The namespace must be a UUID.', { field: 'namespace' });
  }
  const id = v5(options.name, options.namespace);
  return Array.from({ length: options.count }, () => id);
}

export function generateIds(options: GenerateOptions, source: IdSource): string[] {
  const { kind, count } = options;
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new ToolError('invalid-count', `Count must be an integer from 1 to ${String(MAX_COUNT)}.`, {
      field: 'count',
    });
  }
  switch (kind) {
    case 'uuid-v1':
    case 'uuid-v6':
      return generateV1OrV6(kind, count, source);
    case 'uuid-v4':
      return Array.from({ length: count }, () => v4({ random: source.randomBytes(16) }));
    case 'uuid-v5':
      return generateV5(options);
    case 'uuid-v7':
      return generateV7(count, source);
    case 'ulid':
      return generateUlids(count, source);
    case 'nanoid': {
      const nanoid = customRandom(urlAlphabet, NANOID_LENGTH, (size) => source.randomBytes(size));
      return Array.from({ length: count }, () => nanoid());
    }
  }
}

function uuidTimestamp(id: string, version: number): string | undefined {
  const hex = id.replaceAll('-', '');
  let ms: bigint;
  if (version === 7) {
    ms = BigInt(`0x${hex.slice(0, 12)}`);
  } else if (version === 1) {
    ms = BigInt(`0x${hex.slice(13, 16)}${hex.slice(8, 12)}${hex.slice(0, 8)}`) / 10_000n - GREGORIAN_OFFSET_MS;
  } else if (version === 6) {
    ms = BigInt(`0x${hex.slice(0, 12)}${hex.slice(13, 16)}`) / 10_000n - GREGORIAN_OFFSET_MS;
  } else {
    return undefined;
  }
  const date = new Date(Number(ms));
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function inspectId(id: string): InspectResult {
  const text = id.trim();
  if (isUuid(text)) {
    const version = uuidVersion(text);
    const timestamp = uuidTimestamp(text.toLowerCase(), version);
    return timestamp === undefined ? { kind: 'uuid', version } : { kind: 'uuid', version, timestamp };
  }
  const upper = text.toUpperCase();
  // The pattern caps the first character at 7, which keeps the timestamp within 48 bits, so decodeTime cannot throw.
  if (ULID_PATTERN.test(upper)) {
    return { kind: 'ulid', timestamp: new Date(decodeTime(upper)).toISOString() };
  }
  return { kind: 'unknown' };
}
