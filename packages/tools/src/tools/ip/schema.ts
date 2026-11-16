import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const address = v.pipe(v.string(), v.maxLength(50));

export const subnetModeSpec = defineModeSpec({
  id: 'subnet',
  title: 'Subnet',
  input: v.object({ cidr: address }),
  output: v.object({
    network: v.string(),
    prefix: v.number(),
    mask: v.string(),
    wildcard: v.string(),
    broadcast: v.string(),
    firstHost: v.string(),
    lastHost: v.string(),
    hosts: v.number(),
    addresses: v.number(),
    addressClass: v.picklist(['A', 'B', 'C', 'D', 'E']),
    private: v.boolean(),
  }),
  runsOn: 'browser',
  urlFields: ['cidr'],
  example: { cidr: '192.168.1.10/24' },
});

export const rangeModeSpec = defineModeSpec({
  id: 'range',
  title: 'Range to CIDR',
  input: v.object({ start: address, end: address }),
  output: v.object({
    cidr: v.string(),
    first: v.string(),
    last: v.string(),
    addresses: v.number(),
    requested: v.number(),
  }),
  runsOn: 'browser',
  urlFields: ['start', 'end'],
  example: { start: '192.168.1.100', end: '192.168.1.255' },
});

export const convertModeSpec = defineModeSpec({
  id: 'convert',
  title: 'Convert address',
  input: v.object({ address }),
  output: v.object({
    decimal: v.number(),
    hex: v.string(),
    binary: v.string(),
    ipv6Mapped: v.string(),
    ipv6Full: v.string(),
  }),
  runsOn: 'browser',
  urlFields: ['address'],
  example: { address: '192.168.1.1' },
});

export const ulaModeSpec = defineModeSpec({
  id: 'ula',
  title: 'IPv6 ULA',
  input: v.object({ subnet: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)), 1) }),
  output: v.object({ prefix: v.string(), subnet: v.string() }),
  runsOn: 'browser',
  ui: { run: 'submit' },
  example: { subnet: 1 },
});

export const ipSpec = defineToolSpec({
  slug: 'ip',
  name: 'IP addresses',
  description:
    'Work out an IPv4 subnet from an address and prefix or mask, cover an address range with one CIDR block, convert an IPv4 address to decimal, hex, binary and IPv6 forms, or generate a random IPv6 unique local prefix.',
  category: 'network',
  keywords: ['ip', 'ipv4', 'ipv6', 'subnet', 'cidr', 'netmask', 'range', 'ula', 'network', 'address'],
  aliases: [
    { slug: 'ipv4-subnet-calculator', mode: 'subnet' },
    { slug: 'ipv4-range-expander', mode: 'range' },
    { slug: 'ipv4-address-converter', mode: 'convert' },
    { slug: 'ipv6-ula-generator', mode: 'ula' },
  ],
  modes: [subnetModeSpec, rangeModeSpec, convertModeSpec, ulaModeSpec],
});
