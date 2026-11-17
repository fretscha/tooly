import { describe, expect, test } from 'vitest';
import { seededSource } from '../testSupport.ts';
import { generateMacs, lookupVendor } from './mac.ts';

// Plays the given bytes in a loop, so a test can state exactly which octets the generator receives.
const bytes = (list: number[]) => {
  let i = 0;
  return { randomBytes: (n: number) => Uint8Array.from({ length: n }, () => list[i++ % list.length] ?? 0) };
};
const base = { count: 1, prefix: '', separator: 'colon', uppercase: true } as const;

describe('generateMacs', () => {
  test('generate', () => {
    // Without a prefix the first octet is made locally administered (bit 1 set) and unicast (bit 0 clear).
    expect(generateMacs(base, bytes([0xff, 1, 2, 3, 4, 5]))).toEqual(['FE:01:02:03:04:05']);
    expect(generateMacs({ ...base, prefix: '00-1a-2b' }, bytes([0xff, 1, 2]))).toEqual(['00:1A:2B:FF:01:02']);
    expect(generateMacs({ ...base, separator: 'dot', uppercase: false }, bytes([0xff, 1, 2, 3, 4, 5]))).toEqual([
      'fe01.0203.0405',
    ]);
    expect(generateMacs({ ...base, separator: 'none' }, bytes([0, 1, 2, 3, 4, 5]))).toEqual(['020102030405']);
    expect(generateMacs({ ...base, count: 100 }, seededSource())).toHaveLength(100);
    for (const prefix of ['zz', '0', '00:11:22:33:44:55', '00:11:22:33:44:5'])
      expect(() => generateMacs({ ...base, prefix }, seededSource())).toThrow(
        expect.objectContaining({ code: 'invalid-prefix', field: 'prefix' }),
      );
  });

  test('a given prefix is kept as it is, even when it is multicast', () => {
    expect(generateMacs({ ...base, prefix: '01:00:5e' }, bytes([7, 8, 9]))).toEqual(['01:00:5E:07:08:09']);
  });

  test('hyphen separator and every accepted prefix spelling', () => {
    const expected = ['00-1A-2B-0A-0B-0C'];
    for (const prefix of ['00:1a:2b', '00-1a-2b', '001a2b', ' 00:1A:2B '])
      expect(generateMacs({ ...base, prefix, separator: 'hyphen' }, bytes([10, 11, 12]))).toEqual(expected);
  });

  test('a prefix of five octets leaves one random octet', () => {
    expect(generateMacs({ ...base, prefix: '00:11:22:33:44' }, bytes([0xab]))).toEqual(['00:11:22:33:44:AB']);
  });

  test('mixed separators and single-digit groups are not a prefix', () => {
    for (const prefix of ['00:11-22', '0:1:2', '00:11:2', '001:122', '00:11:'])
      expect(() => generateMacs({ ...base, prefix }, seededSource())).toThrow(
        expect.objectContaining({ code: 'invalid-prefix' }),
      );
  });

  test('the error never quotes the prefix', () => {
    expect(() => generateMacs({ ...base, prefix: 'zz-secret' }, seededSource())).toThrow(
      expect.objectContaining({ code: 'invalid-prefix', message: expect.not.stringContaining('secret') as string }),
    );
  });
});

const table = new Map([
  ['00000C', 'Cisco Systems, Inc'],
  ['0055DA0', 'Short Prefix Ltd'],
  ['70B3D5001', 'Tiny Block GmbH'],
]);

describe('lookupVendor', () => {
  test.each(['00:00:0c:12:34:56', '00-00-0C-12-34-56', '0000.0c12.3456', '00000C123456', ' 00:00:0c ', '00000c'])(
    '%j is Cisco',
    (address) => {
      expect(lookupVendor(address, table)).toEqual({
        prefix: '00:00:0C',
        vendor: 'Cisco Systems, Inc',
        found: true,
        locallyAdministered: false,
        multicast: false,
      });
    },
  );

  test('longest registered prefix wins; unknown and special addresses', () => {
    expect(lookupVendor('70:B3:D5:00:1F:FF', table)).toMatchObject({ vendor: 'Tiny Block GmbH', found: true });
    expect(lookupVendor('00:55:DA:0F:00:00', table)).toMatchObject({ vendor: 'Short Prefix Ltd', found: true });
    // Three octets cannot select a 28-bit block.
    expect(lookupVendor('00:55:DA', table)).toMatchObject({ found: false });
    expect(lookupVendor('AC:DE:48:00:00:00', table)).toMatchObject({
      found: false,
      vendor: '',
      locallyAdministered: false,
    });
    expect(lookupVendor('02:00:00:00:00:00', table)).toMatchObject({ found: false, locallyAdministered: true });
    expect(lookupVendor('01:00:5E:00:00:01', table)).toMatchObject({ multicast: true });
    for (const address of ['', '00:00', 'zz:zz:zz', '00:00:0c:12:34:56:78', '0:0:c'])
      expect(() => lookupVendor(address, table)).toThrow(
        expect.objectContaining({ code: 'invalid-mac', field: 'address' }),
      );
  });

  test('a shorter match is used when the longer block is not registered', () => {
    expect(lookupVendor('00:00:0C:12:34:56', table)).toMatchObject({ vendor: 'Cisco Systems, Inc' });
    expect(lookupVendor('70:B3:D5:00:2F:FF', table)).toMatchObject({ found: false });
  });

  test('the prefix of a longer block shows its half octet', () => {
    expect(lookupVendor('70:B3:D5:00:1F:FF', table).prefix).toBe('70:B3:D5:00:1');
    expect(lookupVendor('00:55:DA:0F:00:00', table).prefix).toBe('00:55:DA:0');
  });

  test('flags read the first octet', () => {
    expect(lookupVendor('03:00:00:00:00:00', table)).toMatchObject({ locallyAdministered: true, multicast: true });
    expect(lookupVendor('FE:00:00:00:00:00', table)).toMatchObject({ locallyAdministered: true, multicast: false });
  });

  test('the error never quotes the address', () => {
    expect(() => lookupVendor('zz-secret', table)).toThrow(
      expect.objectContaining({ code: 'invalid-mac', message: expect.not.stringContaining('secret') as string }),
    );
  });
});
