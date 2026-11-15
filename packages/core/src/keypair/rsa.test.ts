import { expect, test, vi } from 'vitest';
import { generateRsaKeyPair } from './rsa.ts';

const der = (pem: string) => Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
// The core tsconfig has no DOM lib, so RsaHashedKeyAlgorithm is not a known type here.
const modulusLength = (key: CryptoKey) => (key.algorithm as unknown as { modulusLength: number }).modulusLength;
const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

test('a generated pair is PEM, has the requested size and works together', async () => {
  const { publicKey, privateKey } = await generateRsaKeyPair({ type: 'rsa-2048' });
  expect(publicKey).toMatch(/^-----BEGIN PUBLIC KEY-----\n([A-Za-z0-9+/=]{1,64}\n)+-----END PUBLIC KEY-----\n$/);
  expect(privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----\n([A-Za-z0-9+/=]{1,64}\n)+-----END PRIVATE KEY-----\n$/);
  const pub = await crypto.subtle.importKey('spki', der(publicKey), alg, true, ['verify']);
  const priv = await crypto.subtle.importKey('pkcs8', der(privateKey), alg, false, ['sign']);
  expect(modulusLength(pub)).toBe(2048);
  const data = new TextEncoder().encode('tooly');
  expect(await crypto.subtle.verify(alg, pub, await crypto.subtle.sign(alg, priv, data), data)).toBe(true);
});

test('two calls give different keys; 4096 bits is honoured', async () => {
  const [a, b] = await Promise.all([
    generateRsaKeyPair({ type: 'rsa-2048' }),
    generateRsaKeyPair({ type: 'rsa-2048' }),
  ]);
  expect(a.privateKey).not.toBe(b.privateKey);
  const big = await generateRsaKeyPair({ type: 'rsa-4096' });
  const pub = await crypto.subtle.importKey('spki', der(big.publicKey), alg, true, ['verify']);
  expect(modulusLength(pub)).toBe(4096);
}, 60_000);

test('without WebCrypto (a page on plain http://) it says so instead of a TypeError', async () => {
  vi.stubGlobal('crypto', {});
  try {
    await expect(generateRsaKeyPair({ type: 'rsa-2048' })).rejects.toThrow(
      expect.objectContaining({
        code: 'webcrypto-unavailable',
        message: 'This tool needs WebCrypto, which browsers offer only on a secure page (HTTPS or localhost).',
      }),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
