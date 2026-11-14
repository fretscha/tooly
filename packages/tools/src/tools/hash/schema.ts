import type { HashAlgorithm } from '@tooly/core';
import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Kept here rather than imported from core so the schema carries no runtime code of core (and the hash library with
// it). Keyed by core's HashAlgorithm type, so the compiler flags an algorithm missing here or unknown to core.
const ALGORITHMS: Record<HashAlgorithm, true> = {
  md5: true,
  sha1: true,
  sha224: true,
  sha256: true,
  sha384: true,
  sha512: true,
  'sha3-224': true,
  'sha3-256': true,
  'sha3-384': true,
  'sha3-512': true,
  ripemd160: true,
};
const HASH_ALGORITHMS = Object.keys(ALGORITHMS) as HashAlgorithm[];

const text = v.pipe(v.string(), v.maxLength(1_000_000));
const encoding = v.optional(v.picklist(['hex', 'base64', 'base64url', 'binary']), 'hex');

export const digestModeSpec = defineModeSpec({
  id: 'digest',
  title: 'Digest',
  input: v.object({ text, encoding }),
  output: v.object(
    Object.fromEntries(HASH_ALGORITHMS.map((algorithm) => [algorithm, v.string()])) as Record<
      HashAlgorithm,
      v.StringSchema<undefined>
    >,
  ),
  runsOn: 'browser',
  heavy: true,
  urlFields: ['encoding'],
  persistFields: ['encoding'],
  example: { text: 'abc', encoding: 'hex' },
});

// The key is a credential, so no urlFields or persistFields: nothing of this mode reaches the URL or storage.
export const hmacModeSpec = defineModeSpec({
  id: 'hmac',
  title: 'HMAC',
  input: v.object({
    text,
    key: v.pipe(v.string(), v.maxLength(1_024)),
    algorithm: v.optional(v.picklist(HASH_ALGORITHMS), 'sha256'),
    encoding,
  }),
  output: v.object({ mac: v.string() }),
  runsOn: 'browser',
  heavy: true,
  secret: true,
  ui: { fields: { key: { widget: 'secret' } } },
  example: { text: 'The quick brown fox jumps over the lazy dog', key: 'key', algorithm: 'sha256', encoding: 'hex' },
});

export const hashSpec = defineToolSpec({
  slug: 'hash',
  name: 'Hash and HMAC',
  description:
    'Hash text with MD5, SHA-1, SHA-2, SHA-3 and RIPEMD-160, or compute an HMAC. Text is hashed as UTF-8. MD5 and SHA-1 are broken for security use.',
  category: 'crypto',
  keywords: ['hash', 'digest', 'checksum', 'hmac', 'md5', 'sha1', 'sha256', 'sha512', 'sha3', 'ripemd'],
  aliases: [
    { slug: 'hash-text', mode: 'digest' },
    { slug: 'hmac-generator', mode: 'hmac' },
  ],
  modes: [digestModeSpec, hmacModeSpec],
});
