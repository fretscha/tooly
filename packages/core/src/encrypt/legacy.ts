import { md5 } from '@noble/hashes/legacy.js';

export const LEGACY_MAGIC = 'Salted__';
export const LEGACY_SALT_BYTES = 8;
export const LEGACY_HEADER_BYTES = LEGACY_MAGIC.length + LEGACY_SALT_BYTES;

const KEY_BYTES = 32;
const IV_BYTES = 16;

/**
 * The key and IV of `openssl enc -aes-256-cbc -md md5` (EVP_BytesToKey, one iteration): D1 = MD5(passphrase | salt),
 * Dn = MD5(Dn-1 | passphrase | salt), and the first 48 bytes of D1 | D2 | D3 are key then IV. Read-only: this format
 * is weak and exists here only so old ciphertexts stay readable.
 */
export function legacyKeyAndIv(passphrase: Uint8Array, salt: Uint8Array): { key: Uint8Array; iv: Uint8Array } {
  const blocks: Uint8Array[] = [];
  let previous = new Uint8Array(0);
  let length = 0;
  while (length < KEY_BYTES + IV_BYTES) {
    const input = new Uint8Array(previous.length + passphrase.length + salt.length);
    input.set(previous, 0);
    input.set(passphrase, previous.length);
    input.set(salt, previous.length + passphrase.length);
    previous = md5(input);
    blocks.push(previous);
    length += previous.length;
  }
  const material = new Uint8Array(length);
  let offset = 0;
  for (const block of blocks) {
    material.set(block, offset);
    offset += block.length;
  }
  return { key: material.slice(0, KEY_BYTES), iv: material.slice(KEY_BYTES, KEY_BYTES + IV_BYTES) };
}
