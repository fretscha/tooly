import { encodeBase64 } from '../base64.ts';
import { requireSubtle } from '../crypto/webcrypto.ts';

export type KeyPairType = 'rsa-2048' | 'rsa-3072' | 'rsa-4096';

const MODULUS_BITS: Record<KeyPairType, number> = { 'rsa-2048': 2048, 'rsa-3072': 3072, 'rsa-4096': 4096 };
const PEM_LINE = /.{1,64}/g;

function toPem(label: string, der: ArrayBuffer): string {
  const body = encodeBase64(new Uint8Array(der));
  const lines = body.match(PEM_LINE) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

// Unlike every other tool this takes no Deps: WebCrypto generates the key with its own entropy and offers no way to
// seed it, so the randomness cannot come through Deps.randomBytes and the result is never reproducible.
export async function generateRsaKeyPair(input: {
  type: KeyPairType;
}): Promise<{ publicKey: string; privateKey: string }> {
  const subtle = requireSubtle();
  const { publicKey, privateKey } = await subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: MODULUS_BITS[input.type],
      publicExponent: new Uint8Array([0x01, 0x00, 0x01]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const [spki, pkcs8] = await Promise.all([subtle.exportKey('spki', publicKey), subtle.exportKey('pkcs8', privateKey)]);
  return { publicKey: toPem('PUBLIC KEY', spki), privateKey: toPem('PRIVATE KEY', pkcs8) };
}
