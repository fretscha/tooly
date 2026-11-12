import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classifyAddress, isPublicAddress } from '../netguard/addresses.ts';

const NON_PUBLIC = [
  '127.0.0.1',
  '10.1.2.3',
  '172.16.0.1',
  '192.168.1.1',
  '169.254.169.254',
  '100.64.0.1',
  '0.0.0.0',
  '224.0.0.1',
  '255.255.255.255',
  '192.0.0.1',
  '198.18.0.1',
  '::1',
  '::',
  'fe80::1',
  'fc00::1',
  'fd12::1',
  'ff02::1',
  '::ffff:127.0.0.1',
  '::ffff:10.0.0.1',
  '64:ff9b::a00:1',
  '2002:7f00:1::',
  'not-an-ip',
];

// Every IPv4 range rule 3 names, one representative edge pair each (first and last address of the block).
const BLOCKED_V4: Array<[string, string, string]> = [
  ['0.0.0.0/8', '0.0.0.0', '0.255.255.255'],
  ['10.0.0.0/8', '10.0.0.0', '10.255.255.255'],
  ['100.64.0.0/10', '100.64.0.0', '100.127.255.255'],
  ['127.0.0.0/8', '127.0.0.0', '127.255.255.255'],
  ['169.254.0.0/16', '169.254.0.0', '169.254.255.255'],
  ['172.16.0.0/12', '172.16.0.0', '172.31.255.255'],
  ['192.0.0.0/24', '192.0.0.0', '192.0.0.255'],
  ['192.0.2.0/24', '192.0.2.0', '192.0.2.255'],
  ['192.168.0.0/16', '192.168.0.0', '192.168.255.255'],
  ['198.18.0.0/15', '198.18.0.0', '198.19.255.255'],
  ['198.51.100.0/24', '198.51.100.0', '198.51.100.255'],
  ['203.0.113.0/24', '203.0.113.0', '203.0.113.255'],
  ['224.0.0.0/4', '224.0.0.0', '239.255.255.255'],
  ['240.0.0.0/4', '240.0.0.0', '255.255.255.254'],
  ['255.255.255.255/32', '255.255.255.255', '255.255.255.255'],
];

/** Just outside each block: these must stay public so the rules are not over-broad. */
const PUBLIC_NEIGHBOURS = [
  '9.255.255.255',
  '11.0.0.0',
  '100.63.255.255',
  '100.128.0.0',
  '126.255.255.255',
  '128.0.0.1',
  '169.253.255.255',
  '169.255.0.0',
  '172.15.255.255',
  '172.32.0.0',
  '192.0.1.1',
  '192.0.3.1',
  '192.167.255.255',
  '192.169.0.0',
  '198.17.255.255',
  '198.20.0.0',
  '198.51.99.255',
  '198.51.101.0',
  '203.0.112.255',
  '203.0.114.0',
  '223.255.255.255',
];

const PUBLIC_V4 = ['8.8.8.8', '1.1.1.1', '93.184.216.34'];
const PUBLIC_V6 = ['2606:4700:4700::1111', '2001:4860:4860::8888'];

describe('isPublicAddress', () => {
  it('rejects every address the brief lists as non-public', () => {
    for (const ip of NON_PUBLIC) expect(isPublicAddress(ip), ip).toBe(false);
  });

  it('accepts well-known public addresses', () => {
    for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111', ...PUBLIC_V4, ...PUBLIC_V6]) {
      expect(isPublicAddress(ip), ip).toBe(true);
    }
  });

  describe('IPv4 ranges', () => {
    for (const [cidr, first, last] of BLOCKED_V4) {
      it(`blocks ${cidr}`, () => {
        expect(isPublicAddress(first), first).toBe(false);
        expect(isPublicAddress(last), last).toBe(false);
      });
    }

    it('keeps the addresses just outside each blocked range public', () => {
      for (const ip of PUBLIC_NEIGHBOURS) expect(isPublicAddress(ip), ip).toBe(true);
    });
  });

  describe('IPv6 ranges', () => {
    const blocked: Record<string, string[]> = {
      unspecified: ['::'],
      loopback: ['::1', '0:0:0:0:0:0:0:1'],
      'link-local fe80::/10': ['fe80::1', 'febf:ffff::1'],
      'unique local fc00::/7': ['fc00::1', 'fdff:ffff::1'],
      multicast: ['ff00::1', 'ff02::1', 'ff0e::1'],
      'documentation 2001:db8::/32': ['2001:db8::1', '2001:0db8:ffff::1'],
      'discard-only 100::/64': ['100::1', '100::ffff:ffff:ffff:ffff'],
      'ORCHID 2001:10::/28': ['2001:10::1', '2001:1f::1'],
      'ORCHIDv2 2001:20::/28': ['2001:20::1', '2001:2f::1'],
      'site-local fec0::/10': ['fec0::1', 'feff::1'],
      'IPv4-compatible of loopback': ['::127.0.0.1', '::7f00:1'],
      'IPv4-compatible of private': ['::10.0.0.1', '::a00:1', '::c0a8:101'],
      'NAT64 local-use 64:ff9b:1::/48': ['64:ff9b:1::1', '64:ff9b:1::808:808', '64:ff9b:1:ffff::1'],
      'Teredo 2001::/32': ['2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:0:ffff:ffff::1'],
    };
    for (const [name, ips] of Object.entries(blocked)) {
      it(`blocks ${name}`, () => {
        for (const ip of ips) expect(isPublicAddress(ip), ip).toBe(false);
      });
    }

    it('accepts global unicast addresses next to blocked ranges', () => {
      for (const ip of ['2001:4860::1', '2a00:1450:4001::1', '2001:db9::1', '2001:200::1', '2607:f8b0::1']) {
        expect(isPublicAddress(ip), ip).toBe(true);
      }
    });

    it('is case-insensitive and accepts non-canonical but well-formed IPv6 spellings', () => {
      expect(isPublicAddress('2606:4700:4700:0:0:0:0:1111')).toBe(true);
      expect(isPublicAddress('2606:4700:4700::1111'.toUpperCase())).toBe(true);
      expect(isPublicAddress('FE80::1')).toBe(false);
    });
  });

  describe('embedded IPv4 addresses', () => {
    it('unwraps IPv4-mapped: public only when the embedded address is public', () => {
      expect(isPublicAddress('::ffff:8.8.8.8')).toBe(true);
      expect(isPublicAddress('::ffff:808:808')).toBe(true);
      expect(isPublicAddress('::ffff:169.254.169.254')).toBe(false);
      expect(isPublicAddress('::ffff:a9fe:a9fe')).toBe(false);
      expect(isPublicAddress('::ffff:0.0.0.0')).toBe(false);
    });

    it('blocks IPv4-compatible addresses entirely, even over a public IPv4 (deprecated form)', () => {
      for (const ip of ['::8.8.8.8', '::808:808', '::192.168.0.1', '::c0a8:1', '0:0:0:0:0:0:808:808', '::7f00:1']) {
        expect(classifyAddress(ip), ip).toEqual({ public: false, reason: 'ipv4Compatible-deprecated' });
      }
      // :: and ::1 keep their own names.
      expect(classifyAddress('::').reason).toBe('unspecified');
      expect(classifyAddress('::1').reason).toBe('loopback');
    });

    it('6to4 addresses carrying an ISATAP identifier need BOTH embedded IPv4 addresses to be public', () => {
      expect(isPublicAddress('2002:0808:0808:0:0:5efe:7f00:1'), 'public 6to4, loopback ISATAP').toBe(false);
      expect(isPublicAddress('2002:0808:0808:0:200:5efe:a00:1'), 'public 6to4, private ISATAP').toBe(false);
      expect(isPublicAddress('2002:0808:0808::1'), 'public 6to4, plain host').toBe(true);
      expect(isPublicAddress('2002:0808:0808:0:0:5efe:808:808'), 'both public').toBe(true);
    });

    it('unwraps the NAT64 well-known prefix 64:ff9b::/96', () => {
      expect(isPublicAddress('64:ff9b::808:808')).toBe(true);
      expect(isPublicAddress('64:ff9b::8.8.8.8')).toBe(true);
      expect(isPublicAddress('64:ff9b::7f00:1')).toBe(false);
      expect(isPublicAddress('64:ff9b::a9fe:a9fe')).toBe(false);
    });

    it('unwraps 6to4 from bits 16..48', () => {
      expect(isPublicAddress('2002:808:808::1')).toBe(true);
      expect(isPublicAddress('2002:a00:1::1')).toBe(false);
      expect(isPublicAddress('2002:a9fe:a9fe::1')).toBe(false);
      expect(isPublicAddress('2002:c0a8:101:ffff::1')).toBe(false);
    });

    it('does not take the 6to4 embedded address from the wrong bits', () => {
      // Public 8.8.8.8 sits in bits 48..80 here, private 10.0.0.1 in bits 16..48: still blocked.
      expect(isPublicAddress('2002:a00:1:808:808::')).toBe(false);
      // Private-looking low bits do not matter when the embedded (high) address is public.
      expect(isPublicAddress('2002:808:808:0:0:0:a00:1')).toBe(true);
    });
  });

  describe('only global unicast 2000::/3 is public (after unwrapping non-global wrappers)', () => {
    // [address, expected verdict, expected reason]
    const table: Array<[string, boolean, string]> = [
      ['2600::5efe:7f00:1', false, 'isatap-embedded-loopback'],
      ['2600:0:0:0:0200:5efe:a9fe:a9fe', false, 'isatap-embedded-linkLocal'],
      ['2600:0:0:0:0:5efe:808:808', true, 'isatap'],
      ['2600:0:0:0:200:5efe:808:808', true, 'isatap'],
      ['64:ff9b:0:1::7f00:1', false, 'not-global-unicast'],
      ['64:ff9b:7f00:1::', false, 'not-global-unicast'],
      ['64:ff9b:2::7f00:1', false, 'not-global-unicast'],
      ['fe00::', false, 'not-global-unicast'],
      ['100::1:0:0:0:0', false, 'not-global-unicast'],
      ['::1:7f00:1', false, 'not-global-unicast'],
      ['1::7f00:1', false, 'not-global-unicast'],
      ['4000::1', false, 'not-global-unicast'],
      ['3fff::1', false, 'reserved'],
      // NAT64 well-known prefix keeps inheriting the embedded address: a gateway forwards to that IPv4 host.
      ['64:ff9b::808:808', true, 'nat64'],
      ['2606:4700:4700::1111', true, 'unicast'],
    ];
    for (const [ip, verdict, reason] of table) {
      it(`${ip} is ${verdict ? 'public' : 'blocked'} (${reason})`, () => {
        expect(classifyAddress(ip)).toEqual({ public: verdict, reason });
      });
    }
  });

  describe('input hygiene', () => {
    const rejected: Record<string, string> = {
      'short IPv4': '127.1',
      'short IPv4 (3 parts)': '1.2.3',
      'hex IPv4': '0x7f.0.0.1',
      'hex IPv4 (whole)': '0x7f000001',
      'octal IPv4 (whole)': '017700000001',
      'octal IPv4 (dotted)': '010.0.0.1',
      'leading zeros': '08.8.8.8',
      'decimal integer': '2130706433',
      'zone id': 'fe80::1%eth0',
      'zone id on a public address': '2606:4700:4700::1111%eth0',
      'bracketed IPv6': '[2606:4700:4700::1111]',
      'bracketed loopback': '[::1]',
      'IPv4 with port': '8.8.8.8:80',
      'bracketed IPv6 with port': '[2606:4700:4700::1111]:443',
      'IPv4 CIDR': '8.8.8.0/24',
      'IPv6 CIDR': '2606:4700::/32',
      'leading whitespace': ' 8.8.8.8',
      'trailing whitespace': '8.8.8.8 ',
      'trailing newline': '8.8.8.8\n',
      'empty string': '',
      'out-of-range octet': '256.1.1.1',
      hostname: 'example.com',
      'too many groups': '1:2:3:4:5:6:7:8:9',
      // ipaddr.js parseInt()s a dotted tail, so these used to parse; Node's own isIP() rejects them all.
      'mapped with octal-looking octet': '::ffff:0177.0.0.1',
      'compatible with octal-looking octet': '::0177.0.0.1',
      'NAT64 with octal-looking octet': '64:ff9b::0177.0.0.1',
      'mapped with hex octet': '::ffff:0x08.8.8.8',
      'mapped with leading zero': '::ffff:08.8.8.8',
      'mapped with over-padded octet': '::ffff:00127.0.0.1',
    };
    for (const [name, ip] of Object.entries(rejected)) {
      it(`rejects ${name}`, () => {
        expect(isPublicAddress(ip), JSON.stringify(ip)).toBe(false);
        expect(classifyAddress(ip)).toEqual({ public: false, reason: 'invalid' });
      });
    }

    it('rejects non-string input defensively', () => {
      expect(isPublicAddress(undefined as unknown as string)).toBe(false);
      expect(isPublicAddress(null as unknown as string)).toBe(false);
      expect(isPublicAddress(2130706433 as unknown as string)).toBe(false);
    });
  });

  describe('classifyAddress', () => {
    it('names the matched range', () => {
      expect(classifyAddress('127.0.0.1')).toEqual({ public: false, reason: 'loopback' });
      expect(classifyAddress('10.1.2.3')).toEqual({ public: false, reason: 'private' });
      expect(classifyAddress('169.254.169.254')).toEqual({ public: false, reason: 'linkLocal' });
      expect(classifyAddress('::1')).toEqual({ public: false, reason: 'loopback' });
      expect(classifyAddress('fc00::1')).toEqual({ public: false, reason: 'uniqueLocal' });
      expect(classifyAddress('2001:db8::1')).toEqual({ public: false, reason: 'reserved' });
      expect(classifyAddress('2001::1')).toEqual({ public: false, reason: 'teredo' });
      expect(classifyAddress('64:ff9b:1::1')).toEqual({ public: false, reason: 'nat64-local-use' });
    });

    it('names the wrapper and the embedded range for embedded IPv4', () => {
      expect(classifyAddress('64:ff9b::a00:1').reason).toBe('nat64-embedded-private');
      expect(classifyAddress('::ffff:127.0.0.1').reason).toBe('ipv4Mapped-embedded-loopback');
      expect(classifyAddress('2002:7f00:1::').reason).toBe('6to4-embedded-loopback');
      expect(classifyAddress('::7f00:1').reason).toBe('ipv4Compatible-deprecated');
    });

    it('reports public addresses as public', () => {
      expect(classifyAddress('8.8.8.8')).toEqual({ public: true, reason: 'unicast' });
      expect(classifyAddress('2606:4700:4700::1111').public).toBe(true);
    });

    it('agrees with isPublicAddress', () => {
      for (const ip of [...NON_PUBLIC, ...PUBLIC_V4, ...PUBLIC_V6]) {
        expect(isPublicAddress(ip)).toBe(classifyAddress(ip).public);
      }
    });
  });
});

// Encodings of an IPv4 address inside IPv6, built from the numeric value so the test does not share parsing code
// with the implementation.
function hex16(n: number): string {
  return n.toString(16);
}
function encodings(octets: number[]) {
  const [a, b, c, d] = octets as [number, number, number, number];
  const hi = hex16(a * 256 + b);
  const lo = hex16(c * 256 + d);
  return {
    mapped: `::ffff:${hi}:${lo}`,
    compatible: `::${hi}:${lo}`,
    mappedDotted: `::ffff:${octets.join('.')}`,
    nat64: `64:ff9b::${hi}:${lo}`,
    sixToFour: `2002:${hi}:${lo}::`,
    sixToFourHost: `2002:${hi}:${lo}:1:2:3:4:5`,
  };
}

function inCidr(cidr: string, pick: number): number[] {
  const [base, bits] = cidr.split('/') as [string, string];
  const prefix = Number(bits);
  const baseValue = base.split('.').reduce((acc, part) => acc * 256 + Number(part), 0);
  const hostBits = 32 - prefix;
  const size = 2 ** hostBits;
  const value = baseValue + (pick % size);
  return [
    Math.floor(value / 2 ** 24) % 256,
    Math.floor(value / 65536) % 256,
    Math.floor(value / 256) % 256,
    value % 256,
  ];
}

describe('isPublicAddress properties', () => {
  for (const [cidr] of BLOCKED_V4) {
    it(`random addresses inside ${cidr} are blocked in every encoding`, () => {
      fc.assert(
        fc.property(fc.nat({ max: 2 ** 32 - 1 }), (pick) => {
          const octets = inCidr(cidr, pick);
          const ip = octets.join('.');
          expect(isPublicAddress(ip), ip).toBe(false);
          for (const [name, encoded] of Object.entries(encodings(octets))) {
            expect(isPublicAddress(encoded), `${name} ${encoded} (${ip})`).toBe(false);
          }
        }),
        { numRuns: 100 },
      );
    });
  }

  it('wrappers of a public IPv4 address inherit its status (mapped, NAT64, 6to4) for known public addresses', () => {
    for (const ip of PUBLIC_V4) {
      const octets = ip.split('.').map(Number);
      expect(isPublicAddress(ip)).toBe(true);
      for (const [name, encoded] of Object.entries(encodings(octets))) {
        // The deprecated IPv4-compatible form is never public, even over a public IPv4 address.
        expect(isPublicAddress(encoded), `${name} ${encoded}`).toBe(name !== 'compatible');
      }
    }
    for (const ip of PUBLIC_V6) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it('wrapper verdict always equals the embedded IPv4 verdict, for any IPv4 address', () => {
    fc.assert(
      fc.property(fc.tuple(...Array.from({ length: 4 }, () => fc.integer({ min: 0, max: 255 }))), (octets) => {
        const expected = isPublicAddress(octets.join('.'));
        const e = encodings(octets);
        expect(isPublicAddress(e.mapped)).toBe(expected);
        // Compatible form is deprecated and never public, whatever it wraps.
        expect(isPublicAddress(e.compatible)).toBe(false);
        expect(isPublicAddress(e.mappedDotted)).toBe(expected);
        expect(isPublicAddress(e.nat64)).toBe(expected);
        expect(isPublicAddress(e.sixToFour)).toBe(expected);
        expect(isPublicAddress(e.sixToFourHost)).toBe(expected);
      }),
      { numRuns: 500 },
    );
  });

  it('never throws on arbitrary strings and never accepts a string containing a non-address character', () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        const result = isPublicAddress(text);
        if (/[^0-9a-fA-F.:]/.test(text)) expect(result).toBe(false);
      }),
      { numRuns: 500 },
    );
  });
});
