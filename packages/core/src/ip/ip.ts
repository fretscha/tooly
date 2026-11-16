import ipaddr from 'ipaddr.js';
import { ToolError } from '../errors.ts';
import type { RandomSource } from '../random.ts';

export interface SubnetInfo {
  network: string;
  prefix: number;
  mask: string;
  wildcard: string;
  broadcast: string;
  firstHost: string;
  lastHost: string;
  hosts: number;
  addresses: number;
  addressClass: 'A' | 'B' | 'C' | 'D' | 'E';
  private: boolean;
}

// All address arithmetic is on unsigned 32-bit integers: JavaScript's bitwise operators return signed values, so
// every result is passed through `>>> 0` before it is compared or formatted.
const OCTET = /^(0|[1-9]\d{0,2})$/;
const PRIVATE_BLOCKS: readonly { network: number; prefix: number }[] = [
  { network: 0x0a000000, prefix: 8 },
  { network: 0xac100000, prefix: 12 },
  { network: 0xc0a80000, prefix: 16 },
];

function parseIpv4(text: string, field: string): number {
  // ipaddr.js accepts shorthand, hex and octal forms that different software reads differently, so only plain
  // four-part decimal with no leading zeros is let through.
  if (
    ipaddr.IPv4.isValidFourPartDecimal(text) &&
    text.split('.').every((part) => OCTET.test(part) && Number(part) <= 255)
  ) {
    return toInt(ipaddr.IPv4.parse(text).octets);
  }
  if (text.includes(':') && ipaddr.IPv6.isValid(text)) {
    throw new ToolError('ipv6-not-supported', 'Only IPv4 addresses are supported here.', { field });
  }
  throw new ToolError('invalid-ip', 'Enter an IPv4 address as four decimal numbers from 0 to 255.', { field });
}

const toInt = (octets: number[]): number => octets.reduce((sum, octet) => sum * 256 + octet, 0) >>> 0;

function format(value: number): string {
  return [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.');
}

const maskOf = (prefix: number): number => (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);

function parsePrefix(text: string): number {
  if (/^(0|[1-9]\d?)$/.test(text) && Number(text) <= 32) {
    return Number(text);
  }
  if (/^\d+(\.\d+){3}$/.test(text)) {
    const octets = text.split('.');
    const inverted = ~toInt(octets.map(Number)) >>> 0;
    // A valid mask is ones then zeros, so its inverse is 2^n - 1 and adding one clears every bit it had set.
    if (octets.every((part) => OCTET.test(part) && Number(part) <= 255) && (inverted & (inverted + 1)) === 0) {
      return Math.clz32(inverted);
    }
    throw new ToolError('invalid-mask', 'The netmask must be contiguous ones followed by zeros.', { field: 'cidr' });
  }
  throw new ToolError('invalid-cidr', 'Write the network as address/prefix (0 to 32) or address/netmask.', {
    field: 'cidr',
  });
}

function addressClass(first: number): SubnetInfo['addressClass'] {
  if (first < 128) return 'A';
  if (first < 192) return 'B';
  if (first < 224) return 'C';
  return first < 240 ? 'D' : 'E';
}

export function subnetInfo(cidr: string): SubnetInfo {
  const parts = cidr.trim().split('/');
  if (parts.length !== 2) {
    throw new ToolError('invalid-cidr', 'Write the network as address/prefix (0 to 32) or address/netmask.', {
      field: 'cidr',
    });
  }
  const [addressText = '', prefixText = ''] = parts;
  const address = parseIpv4(addressText, 'cidr');
  const prefix = parsePrefix(prefixText);
  const mask = maskOf(prefix);
  const network = (address & mask) >>> 0;
  const broadcast = (network | ~mask) >>> 0;
  const addresses = 2 ** (32 - prefix);
  const hasBroadcast = prefix < 31;
  // A block is private only when it lies wholly inside one of the RFC 1918 ranges.
  const isPrivate = PRIVATE_BLOCKS.some(
    (block) => prefix >= block.prefix && (network & maskOf(block.prefix)) >>> 0 === block.network,
  );
  return {
    network: format(network),
    prefix,
    mask: format(mask),
    wildcard: format(~mask >>> 0),
    broadcast: hasBroadcast ? format(broadcast) : '',
    firstHost: format(hasBroadcast ? network + 1 : network),
    lastHost: format(hasBroadcast ? broadcast - 1 : broadcast),
    hosts: hasBroadcast ? addresses - 2 : addresses,
    addresses,
    addressClass: addressClass(network >>> 24),
    private: isPrivate,
  };
}

export function rangeToCidr(input: { start: string; end: string }): {
  cidr: string;
  first: string;
  last: string;
  addresses: number;
  requested: number;
} {
  const start = parseIpv4(input.start.trim(), 'start');
  const end = parseIpv4(input.end.trim(), 'end');
  if (end < start) {
    throw new ToolError('invalid-range', 'The end address must not be before the start address.', { field: 'end' });
  }
  // The shared leading bits of both ends are the longest prefix whose block contains the whole range.
  const prefix = Math.clz32((start ^ end) >>> 0);
  const first = (start & maskOf(prefix)) >>> 0;
  return {
    cidr: `${format(first)}/${String(prefix)}`,
    first: format(first),
    last: format((first | ~maskOf(prefix)) >>> 0),
    addresses: 2 ** (32 - prefix),
    requested: end - start + 1,
  };
}

export function convertIpv4(address: string): {
  decimal: number;
  hex: string;
  binary: string;
  ipv6Mapped: string;
  ipv6Full: string;
} {
  const value = parseIpv4(address.trim(), 'address');
  const mapped = ipaddr.IPv4.parse(format(value)).toIPv4MappedAddress();
  return {
    decimal: value,
    hex: value.toString(16).toUpperCase().padStart(8, '0'),
    binary: value.toString(2).padStart(32, '0'),
    ipv6Mapped: mapped.toString(),
    // toFixedLengthString is missing from ipaddr.js's type declarations, so the groups are padded here.
    ipv6Full: mapped.parts.map((part) => part.toString(16).padStart(4, '0')).join(':'),
  };
}

export function generateUla(input: { subnet: number }, source: RandomSource): { prefix: string; subnet: string } {
  if (!Number.isInteger(input.subnet) || input.subnet < 0 || input.subnet > 0xffff) {
    // The schema bounds the subnet, so reaching this is a bug in the caller, not bad user input.
    throw new RangeError('subnet must be an integer from 0 to 65535');
  }
  // RFC 4193: fd00::/8, then a 40-bit random global ID.
  const id = source.randomBytes(5);
  const group = (high: number, low: number): number => (high << 8) | low;
  const groups = [group(0xfd, id[0] ?? 0), group(id[1] ?? 0, id[2] ?? 0), group(id[3] ?? 0, id[4] ?? 0)];
  const prefix = new ipaddr.IPv6([...groups, 0, 0, 0, 0, 0]);
  const subnet = new ipaddr.IPv6([...groups, input.subnet, 0, 0, 0, 0]);
  return {
    prefix: `${prefix.toRFC5952String()}/48`,
    subnet: `${subnet.toRFC5952String()}/64`,
  };
}
