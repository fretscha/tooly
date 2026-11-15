import { decodeBase64, encodeBase64 } from '../base64.ts';
import { utf8Bytes } from '../crypto/encoding.ts';
import { requireSubtle } from '../crypto/webcrypto.ts';
import { ToolError } from '../errors.ts';
import { LEGACY_HEADER_BYTES, LEGACY_MAGIC, LEGACY_SALT_BYTES, legacyKeyAndIv } from './legacy.ts';

/** Fixed in code: it is part of the format, so no input and no Deps value can lower it. */
export const PBKDF2_ITERATIONS = 600_000;

/** The slice of Deps this module needs, so core never reaches for a global random source. */
export type EncryptSource = { randomBytes(n: number): Uint8Array };

export type DecryptFormat = 'tooly-v1' | 'openssl-legacy';

const encoder = new TextEncoder();
const MAGIC = encoder.encode('TLY1');
const LEGACY_MAGIC_BYTES = encoder.encode(LEGACY_MAGIC);
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BODY_OFFSET = MAGIC.length + SALT_BYTES + IV_BYTES;
const MIN_TLY1_BYTES = BODY_OFFSET + TAG_BYTES;
const AES_BLOCK_BYTES = 16;

// The WebCrypto typings only take buffers known not to be shared; a copy is cheap next to 600,000 hash rounds.
const own = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => bytes.slice();

async function deriveKey(
  subtle: SubtleCrypto,
  passphrase: Uint8Array,
  salt: Uint8Array,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const material = await subtle.importKey('raw', own(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: own(salt), iterations: PBKDF2_ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

export async function encryptText(input: { text: string; passphrase: string }, deps: EncryptSource): Promise<string> {
  const subtle = requireSubtle();
  const plaintext = utf8Bytes(input.text, 'text');
  const passphrase = utf8Bytes(input.passphrase, 'passphrase');
  // Order matters for reproducible tests: salt first, then IV.
  const salt = deps.randomBytes(SALT_BYTES);
  const iv = deps.randomBytes(IV_BYTES);
  const key = await deriveKey(subtle, passphrase, salt, 'encrypt');
  // WebCrypto appends the 16 byte tag to the ciphertext, which is the layout of the format.
  const sealed = new Uint8Array(
    await subtle.encrypt(
      { name: 'AES-GCM', iv: own(iv), additionalData: MAGIC, tagLength: TAG_BYTES * 8 },
      key,
      own(plaintext),
    ),
  );
  const out = new Uint8Array(BODY_OFFSET + sealed.length);
  out.set(MAGIC, 0);
  out.set(salt, MAGIC.length);
  out.set(iv, MAGIC.length + SALT_BYTES);
  out.set(sealed, BODY_OFFSET);
  return encodeBase64(out);
}

// The decoder's own message is not used: this tool has one error for input that is not a ciphertext.
const invalidCiphertext = () =>
  new ToolError('invalid-ciphertext', 'The input is not a ciphertext this tool can read.', { field: 'ciphertext' });

// One message for every failure after the header parsed, so nothing tells a wrong passphrase from a changed message.
const decryptFailed = () => new ToolError('decrypt-failed', 'Wrong passphrase, or the ciphertext was changed.');

const startsWith = (bytes: Uint8Array, prefix: Uint8Array) => prefix.every((byte, i) => bytes[i] === byte);

// Fatal, so a wrong key that happens to pass the unauthenticated legacy padding check is not shown as U+FFFD noise.
const toText = (bytes: ArrayBuffer) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

export async function decryptText(input: {
  ciphertext: string;
  passphrase: string;
}): Promise<{ text: string; format: DecryptFormat }> {
  // Before the try blocks below, which turn every failure into decrypt-failed.
  const subtle = requireSubtle();
  const passphrase = utf8Bytes(input.passphrase, 'passphrase');
  let raw: Uint8Array;
  try {
    raw = decodeBase64(input.ciphertext, 'base64');
  } catch {
    throw invalidCiphertext();
  }

  if (startsWith(raw, MAGIC)) {
    if (raw.length < MIN_TLY1_BYTES) throw invalidCiphertext();
    const salt = raw.subarray(MAGIC.length, MAGIC.length + SALT_BYTES);
    const iv = raw.subarray(MAGIC.length + SALT_BYTES, BODY_OFFSET);
    try {
      const key = await deriveKey(subtle, passphrase, salt, 'decrypt');
      const plain = await subtle.decrypt(
        { name: 'AES-GCM', iv: own(iv), additionalData: MAGIC, tagLength: TAG_BYTES * 8 },
        key,
        own(raw.subarray(BODY_OFFSET)),
      );
      return { text: toText(plain), format: 'tooly-v1' };
    } catch {
      throw decryptFailed();
    }
  }

  if (startsWith(raw, LEGACY_MAGIC_BYTES)) {
    const body = raw.subarray(LEGACY_HEADER_BYTES);
    if (body.length === 0 || body.length % AES_BLOCK_BYTES !== 0) throw invalidCiphertext();
    try {
      const salt = raw.subarray(LEGACY_MAGIC_BYTES.length, LEGACY_MAGIC_BYTES.length + LEGACY_SALT_BYTES);
      const { key, iv } = legacyKeyAndIv(passphrase, salt);
      const aesKey = await subtle.importKey('raw', own(key), 'AES-CBC', false, ['decrypt']);
      const plain = await subtle.decrypt({ name: 'AES-CBC', iv: own(iv) }, aesKey, own(body));
      return { text: toText(plain), format: 'openssl-legacy' };
    } catch {
      throw decryptFailed();
    }
  }

  throw invalidCiphertext();
}
