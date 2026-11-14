import { createHash, createHmac } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { digestText, hmacText, type HashAlgorithm } from './hash.ts';

const ALGORITHMS: HashAlgorithm[] = [
  'md5',
  'sha1',
  'sha224',
  'sha256',
  'sha384',
  'sha512',
  'sha3-224',
  'sha3-256',
  'sha3-384',
  'sha3-512',
  'ripemd160',
];

describe('digestText', () => {
  it('digests of "abc"', () => {
    expect(digestText({ text: 'abc', encoding: 'hex' })).toEqual({
      md5: '900150983cd24fb0d6963f7d28e17f72',
      sha1: 'a9993e364706816aba3e25717850c26c9cd0d89d',
      sha224: '23097d223405d8228642a477bda255b32aadbce4bda0b3f7e36c9da7',
      sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      sha384: 'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
      sha512:
        'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
      'sha3-224': 'e642824c3f8cf24ad09234ee7d3c766fc9a3a5168d0c94ad73b46fdf',
      'sha3-256': '3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532',
      'sha3-384': 'ec01498288516fc926459f58e2c6ad8df9b473cb0fc08c2596da7cf0e49be4b298d88cea927ac7f539f1edf228376d25',
      'sha3-512':
        'b751850b1a57168a5693cd924b6b096e08f621827444f70d884f5d0240d2712e10e116e9192af3c91a7ec57647e3934057340b4cf408d5a56592f8274eec53f0',
      ripemd160: '8eb208f7e05d987a9b044a8e98c6b087f15a0bfc',
    });
  });

  it('handles empty text, UTF-8 and the other encodings', () => {
    expect(digestText({ text: '', encoding: 'hex' }).md5).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(digestText({ text: '👋', encoding: 'hex' }).sha256).toBe(
      '1d0452e3d194cc7950909b578c611d5ad4cd15105c6aeefc38ce213240ffc457',
    );
    expect(digestText({ text: 'abc', encoding: 'base64' }).sha256).toBe('ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=');
    expect(digestText({ text: 'abc', encoding: 'base64url' }).sha256).toBe(
      'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0',
    );
  });

  it('refuses a lone surrogate', () => {
    expect(() => digestText({ text: '\ud83d', encoding: 'hex' })).toThrow(
      expect.objectContaining({ code: 'invalid-unicode', field: 'text' }),
    );
  });

  it('agrees with node:crypto for every algorithm on any well-formed text', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (text) => {
        fc.pre(text.isWellFormed());
        const result = digestText({ text, encoding: 'hex' });
        for (const algorithm of ALGORITHMS) {
          expect(result[algorithm]).toBe(createHash(algorithm).update(text, 'utf8').digest('hex'));
        }
      }),
    );
  });
});

describe('hmacText', () => {
  const text = 'The quick brown fox jumps over the lazy dog';

  it('matches the published HMAC vectors', () => {
    expect(hmacText({ text, key: 'key', algorithm: 'sha256', encoding: 'hex' })).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
    expect(hmacText({ text, key: 'key', algorithm: 'md5', encoding: 'hex' })).toBe('80070713463e7749b90c2dc24911e275');
  });

  it('refuses a lone surrogate in the text and in the key', () => {
    expect(() => hmacText({ text: '\ud83d', key: 'a', algorithm: 'sha256', encoding: 'hex' })).toThrow(
      expect.objectContaining({ code: 'invalid-unicode', field: 'text' }),
    );
    expect(() => hmacText({ text: 'a', key: '\ud83d', algorithm: 'sha256', encoding: 'hex' })).toThrow(
      expect.objectContaining({ code: 'invalid-unicode', field: 'key' }),
    );
  });

  it('agrees with node:crypto for every algorithm, including empty and block-sized keys', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'binary' }),
        fc.oneof(fc.string({ unit: 'binary' }), fc.string({ minLength: 100, maxLength: 200 })),
        (text, key) => {
          fc.pre(text.isWellFormed() && key.isWellFormed());
          for (const algorithm of ALGORITHMS) {
            expect(hmacText({ text, key, algorithm, encoding: 'base64' })).toBe(
              createHmac(algorithm, key).update(text, 'utf8').digest('base64'),
            );
          }
        },
      ),
    );
  });
});
