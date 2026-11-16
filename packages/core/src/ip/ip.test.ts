import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { seededSource } from '../testSupport.ts';
import { convertIpv4, generateUla, rangeToCidr, subnetInfo } from './ip.ts';

describe('subnetInfo', () => {
  test('subnet', () => {
    expect(subnetInfo('192.168.1.10/24')).toEqual({
      network: '192.168.1.0',
      prefix: 24,
      mask: '255.255.255.0',
      wildcard: '0.0.0.255',
      broadcast: '192.168.1.255',
      firstHost: '192.168.1.1',
      lastHost: '192.168.1.254',
      hosts: 254,
      addresses: 256,
      addressClass: 'C',
      private: true,
    });
    expect(subnetInfo(' 10.1.2.3/255.255.240.0 ')).toMatchObject({
      network: '10.1.0.0',
      prefix: 20,
      broadcast: '10.1.15.255',
      firstHost: '10.1.0.1',
      lastHost: '10.1.15.254',
      hosts: 4094,
      addresses: 4096,
      addressClass: 'A',
    });
    expect(subnetInfo('203.0.113.5/31')).toMatchObject({
      network: '203.0.113.4',
      broadcast: '',
      firstHost: '203.0.113.4',
      lastHost: '203.0.113.5',
      hosts: 2,
      private: false,
    });
    expect(subnetInfo('203.0.113.5/32')).toMatchObject({
      broadcast: '',
      firstHost: '203.0.113.5',
      lastHost: '203.0.113.5',
      hosts: 1,
    });
    expect(subnetInfo('0.0.0.0/0')).toMatchObject({
      addresses: 4_294_967_296,
      hosts: 4_294_967_294,
      mask: '0.0.0.0',
    });
  });

  test.each([
    ['010.0.0.1/8', 'invalid-ip'],
    ['192.168.1/24', 'invalid-ip'],
    ['0x7f.0.0.1/8', 'invalid-ip'],
    ['256.1.1.1/8', 'invalid-ip'],
    ['1.2.3.4', 'invalid-cidr'],
    ['1.2.3.4/33', 'invalid-cidr'],
    ['1.2.3.4/-1', 'invalid-cidr'],
    ['1.2.3.4/08', 'invalid-cidr'],
    ['1.2.3.4/255.0.255.0', 'invalid-mask'],
    ['::1/64', 'ipv6-not-supported'],
    ['', 'invalid-cidr'],
  ])('%j is refused with %s', (cidr, code) => {
    expect(() => subnetInfo(cidr)).toThrow(expect.objectContaining({ code, field: 'cidr' }));
  });

  test('a block that only partly lies inside a private range is not private', () => {
    expect(subnetInfo('10.0.0.0/7').private).toBe(false);
    expect(subnetInfo('172.16.5.1/12').private).toBe(true);
    expect(subnetInfo('172.32.0.1/24').private).toBe(false);
  });

  test('classes follow the first octet', () => {
    const classOf = (address: string) => subnetInfo(`${address}/32`).addressClass;
    const addresses = ['1.0.0.0', '130.0.0.0', '200.0.0.0', '230.0.0.0', '250.0.0.0'];
    expect(addresses.map(classOf)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  test('the first and last host lie in the network and the network is stable', () => {
    const octet = fc.integer({ min: 0, max: 255 });
    const value = (address: string) => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
    fc.assert(
      fc.property(fc.tuple(octet, octet, octet, octet), fc.integer({ min: 0, max: 30 }), (octets, prefix) => {
        const info = subnetInfo(`${octets.join('.')}/${String(prefix)}`);
        const network = value(info.network);
        expect(value(info.firstHost)).toBeGreaterThan(network);
        expect(value(info.lastHost)).toBeLessThan(network + info.addresses - 1);
        expect(info.hosts).toBe(info.addresses - 2);
        expect(subnetInfo(`${info.network}/${String(prefix)}`).network).toBe(info.network);
      }),
    );
  });
});

describe('rangeToCidr', () => {
  test('range', () => {
    expect(rangeToCidr({ start: '192.168.1.100', end: '192.168.1.255' })).toEqual({
      cidr: '192.168.1.0/24',
      first: '192.168.1.0',
      last: '192.168.1.255',
      addresses: 256,
      requested: 156,
    });
    expect(rangeToCidr({ start: '10.0.0.1', end: '10.0.1.0' })).toMatchObject({
      cidr: '10.0.0.0/23',
      addresses: 512,
      requested: 256,
    });
    expect(rangeToCidr({ start: '8.8.8.8', end: '8.8.8.8' })).toMatchObject({ cidr: '8.8.8.8/32', requested: 1 });
    expect(rangeToCidr({ start: '0.0.0.0', end: '255.255.255.255' })).toMatchObject({ cidr: '0.0.0.0/0' });
    expect(() => rangeToCidr({ start: '10.0.0.2', end: '10.0.0.1' })).toThrow(
      expect.objectContaining({ code: 'invalid-range', field: 'end' }),
    );
    expect(() => rangeToCidr({ start: '010.0.0.1', end: '10.0.0.9' })).toThrow(
      expect.objectContaining({ code: 'invalid-ip', field: 'start' }),
    );
  });

  test('a bad end address is reported on the end field', () => {
    expect(() => rangeToCidr({ start: '10.0.0.1', end: '::1' })).toThrow(
      expect.objectContaining({ code: 'ipv6-not-supported', field: 'end' }),
    );
  });
});

describe('convertIpv4', () => {
  test('convert', () => {
    expect(convertIpv4('192.168.1.1')).toEqual({
      decimal: 3_232_235_777,
      hex: 'C0A80101',
      binary: '11000000101010000000000100000001',
      ipv6Mapped: '::ffff:c0a8:101',
      ipv6Full: '0000:0000:0000:0000:0000:ffff:c0a8:0101',
    });
    expect(convertIpv4('0.0.0.0')).toMatchObject({ decimal: 0, hex: '00000000', ipv6Mapped: '::ffff:0:0' });
    expect(convertIpv4('255.255.255.255').decimal).toBe(4_294_967_295);
  });

  test('refuses what is not a plain dotted-decimal address', () => {
    expect(() => convertIpv4('1.2.3')).toThrow(expect.objectContaining({ code: 'invalid-ip', field: 'address' }));
    expect(() => convertIpv4('fe80::1')).toThrow(
      expect.objectContaining({ code: 'ipv6-not-supported', field: 'address' }),
    );
  });
});

describe('generateUla', () => {
  test('ULA', () => {
    const fixed = (bytes: number[]) => ({ randomBytes: (n: number) => Uint8Array.from(bytes.slice(0, n)) });
    expect(generateUla({ subnet: 1 }, fixed([0x12, 0x34, 0x56, 0x78, 0x9a]))).toEqual({
      prefix: 'fd12:3456:789a::/48',
      subnet: 'fd12:3456:789a:1::/64',
    });
    expect(generateUla({ subnet: 0xff }, fixed([0, 0, 0, 0, 1]))).toEqual({
      prefix: 'fd00:0:1::/48',
      subnet: 'fd00:0:1:ff::/64',
    });
  });

  test('a seeded source gives a locally assigned prefix', () => {
    expect(generateUla({ subnet: 65_535 }, seededSource(7)).subnet).toMatch(/^fd[0-9a-f]{2}:.*:ffff::\/64$/);
  });
});
