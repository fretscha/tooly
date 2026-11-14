import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// 1,000,000 characters of 3 UTF-8 bytes each, plus 48 bytes of framing, is 4,000,064 base64 characters; the decrypt
// bound leaves a little room for pasted line breaks. The tool test checks that it is never below the longest output.
export const MAX_TEXT = 1_000_000;
export const MAX_CIPHERTEXT = 4_100_000;
const passphrase = v.pipe(v.string(), v.minLength(1), v.maxLength(1_024));

// Generated once with encryptText; harmless sample text, so the decrypt example decrypts with the example passphrase.
const EXAMPLE_PASSPHRASE = 'correct horse battery staple';
const EXAMPLE_CIPHERTEXT =
  'VExZMRVhMFyPqGLylroZ0kG77z148Ify3wVV/fE7SurfadpAtJ+FPfNpE250L641IHzXKAcnXGPRXHQC/gXRxZua0rRh/MSNqECuyhTt+A==';

// Both inputs are credentials or ciphertext of one, so no urlFields or persistFields on either mode. The output is
// random (a fresh salt and IV per call), so the server contract test lists encrypt as relaxed.
export const encryptModeSpec = defineModeSpec({
  id: 'encrypt',
  title: 'Encrypt',
  input: v.object({ text: v.pipe(v.string(), v.maxLength(MAX_TEXT)), passphrase }),
  output: v.object({ ciphertext: v.string() }),
  runsOn: 'browser',
  heavy: true,
  secret: true,
  ui: { fields: { passphrase: { widget: 'secret' } } },
  example: { text: 'Meet at the old bridge at noon.', passphrase: EXAMPLE_PASSPHRASE },
});

export const decryptModeSpec = defineModeSpec({
  id: 'decrypt',
  title: 'Decrypt',
  input: v.object({ ciphertext: v.pipe(v.string(), v.maxLength(MAX_CIPHERTEXT)), passphrase }),
  output: v.object({ text: v.string(), format: v.picklist(['tooly-v1', 'openssl-legacy']) }),
  runsOn: 'browser',
  heavy: true,
  secret: true,
  ui: { fields: { passphrase: { widget: 'secret' } } },
  example: { ciphertext: EXAMPLE_CIPHERTEXT, passphrase: EXAMPLE_PASSPHRASE },
});

export const encryptSpec = defineToolSpec({
  slug: 'encrypt',
  name: 'Encrypt and decrypt (AES)',
  description:
    'Encrypt text with a passphrase (AES-256-GCM, key from PBKDF2) and decrypt it again. Also reads ciphertexts made by OpenSSL with aes-256-cbc and md5.',
  category: 'crypto',
  keywords: ['encrypt', 'decrypt', 'aes', 'gcm', 'passphrase', 'pbkdf2', 'cipher', 'openssl', 'secret'],
  aliases: [{ slug: 'encryption', mode: 'encrypt' }],
  modes: [encryptModeSpec, decryptModeSpec],
});
