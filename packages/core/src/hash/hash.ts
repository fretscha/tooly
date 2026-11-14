import { hmac } from '@noble/hashes/hmac.js';
import { md5, ripemd160, sha1 } from '@noble/hashes/legacy.js';
import { sha224, sha256, sha384, sha512 } from '@noble/hashes/sha2.js';
import { sha3_224, sha3_256, sha3_384, sha3_512 } from '@noble/hashes/sha3.js';
import { encodeBytes, utf8Bytes, type ByteEncoding } from '../crypto/encoding.ts';

export type HashAlgorithm =
  | 'md5'
  | 'sha1'
  | 'sha224'
  | 'sha256'
  | 'sha384'
  | 'sha512'
  | 'sha3-224'
  | 'sha3-256'
  | 'sha3-384'
  | 'sha3-512'
  | 'ripemd160';

const HASHES = {
  md5,
  sha1,
  sha224,
  sha256,
  sha384,
  sha512,
  'sha3-224': sha3_224,
  'sha3-256': sha3_256,
  'sha3-384': sha3_384,
  'sha3-512': sha3_512,
  ripemd160,
} satisfies Record<HashAlgorithm, unknown>;

export function digestText(input: { text: string; encoding: ByteEncoding }): Record<HashAlgorithm, string> {
  const bytes = utf8Bytes(input.text, 'text');
  const digests = {} as Record<HashAlgorithm, string>;
  for (const algorithm of Object.keys(HASHES) as HashAlgorithm[]) {
    digests[algorithm] = encodeBytes(HASHES[algorithm](bytes), input.encoding);
  }
  return digests;
}

export function hmacText(input: {
  text: string;
  key: string;
  algorithm: HashAlgorithm;
  encoding: ByteEncoding;
}): string {
  const message = utf8Bytes(input.text, 'text');
  const key = utf8Bytes(input.key, 'key');
  return encodeBytes(hmac(HASHES[input.algorithm], key, message), input.encoding);
}
