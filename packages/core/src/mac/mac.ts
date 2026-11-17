import { ToolError } from '../errors.ts';
import { type RandomSource } from '../random.ts';

export type MacSeparator = 'colon' | 'hyphen' | 'dot' | 'none';

const OCTETS = 6;
const MAX_PREFIX_OCTETS = 5;
const MIN_LOOKUP_OCTETS = 3;
// The three spellings in use: aa:bb:cc, aa-bb-cc (also with a different case) and the Cisco style aabb.ccdd.
const FORMS = [
  /^[0-9a-f]{2}(?::[0-9a-f]{2})*$/i,
  /^[0-9a-f]{2}(?:-[0-9a-f]{2})*$/i,
  /^[0-9a-f]{4}(?:\.[0-9a-f]{4})*$/i,
];
const PLAIN_HEX = /^(?:[0-9a-f]{2})+$/i;

/** The hex digits of an address in any accepted spelling, or undefined. An odd digit count is never accepted. */
function hexDigits(text: string): string | undefined {
  const trimmed = text.trim();
  if (PLAIN_HEX.test(trimmed)) return trimmed.toUpperCase();
  if (FORMS.some((form) => form.test(trimmed))) return trimmed.replaceAll(/[:.-]/g, '').toUpperCase();
  return undefined;
}

function parseOctets(text: string, bounds: { min: number; max: number }): number[] | undefined {
  const digits = hexDigits(text);
  if (digits === undefined) return undefined;
  const count = digits.length / 2;
  if (count < bounds.min || count > bounds.max) return undefined;
  return Array.from({ length: count }, (_, i) => Number.parseInt(digits.slice(i * 2, i * 2 + 2), 16));
}

const hex = (octet: number): string => octet.toString(16).padStart(2, '0');

function format(octets: readonly number[], separator: MacSeparator, uppercase: boolean): string {
  const digits = octets.map(hex).join('');
  const groups = {
    colon: () => digits.match(/../g)?.join(':'),
    hyphen: () => digits.match(/../g)?.join('-'),
    dot: () => digits.match(/..../g)?.join('.'),
    none: () => digits,
  }[separator]();
  const text = groups ?? digits;
  return uppercase ? text.toUpperCase() : text;
}

export function generateMacs(
  input: { count: number; prefix: string; separator: MacSeparator; uppercase: boolean },
  source: RandomSource,
): string[] {
  const prefix = input.prefix.trim() === '' ? [] : parseOctets(input.prefix, { min: 1, max: MAX_PREFIX_OCTETS });
  if (prefix === undefined) {
    throw new ToolError('invalid-prefix', 'The prefix must be one to five hex octets, such as 00:1A:2B.', {
      field: 'prefix',
    });
  }
  return Array.from({ length: input.count }, () => {
    const octets = [...prefix, ...source.randomBytes(OCTETS - prefix.length)];
    // Without a prefix the address is not from any vendor's block, so it is marked locally administered and unicast.
    if (prefix.length === 0) octets[0] = ((octets[0] ?? 0) & 0xfe) | 0x02;
    return format(octets, input.separator, input.uppercase);
  });
}

export interface VendorLookup {
  prefix: string;
  vendor: string;
  found: boolean;
  locallyAdministered: boolean;
  multicast: boolean;
}

/** Prefix digits as colon-separated pairs; a block of an odd digit count ends in one lone digit. */
const showPrefix = (digits: string): string => digits.match(/..?/g)?.join(':') ?? digits;

/** The table holds 24, 28 and 36-bit blocks (6, 7 and 9 hex digits); the longest registered one wins. */
export function lookupVendor(address: string, table: ReadonlyMap<string, string>): VendorLookup {
  const digits = hexDigits(address);
  const count = digits === undefined ? 0 : digits.length / 2;
  if (digits === undefined || count < MIN_LOOKUP_OCTETS || count > OCTETS) {
    throw new ToolError('invalid-mac', 'The address must be three to six hex octets, such as 00:00:0C:12:34:56.', {
      field: 'address',
    });
  }
  const first = Number.parseInt(digits.slice(0, 2), 16);
  const flags = { locallyAdministered: (first & 0x02) !== 0, multicast: (first & 0x01) !== 0 };
  for (const length of [9, 7, 6]) {
    const candidate = digits.slice(0, length);
    const vendor = candidate.length === length ? table.get(candidate) : undefined;
    if (vendor !== undefined) return { prefix: showPrefix(candidate), vendor, found: true, ...flags };
  }
  return { prefix: showPrefix(digits.slice(0, 6)), vendor: '', found: false, ...flags };
}
