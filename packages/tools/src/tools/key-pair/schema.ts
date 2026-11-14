import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// The private key is a credential, so no urlFields or persistFields. Heavy because 3072 and 4096 bit generation takes
// noticeable time. The output is random on every call, so the server contract test lists this mode as relaxed.
export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object({
    type: v.optional(v.picklist(['rsa-2048', 'rsa-3072', 'rsa-4096']), 'rsa-2048'),
  }),
  output: v.object({ publicKey: v.string(), privateKey: v.string() }),
  runsOn: 'browser',
  heavy: true,
  secret: true,
  example: { type: 'rsa-2048' },
});

export const keyPairSpec = defineToolSpec({
  slug: 'key-pair',
  name: 'RSA key pair generator',
  description: 'Generate an RSA key pair in PEM format (public key as SPKI, private key as PKCS#8).',
  category: 'crypto',
  keywords: ['rsa', 'key', 'pair', 'public', 'private', 'pem', 'pkcs8', 'spki', 'keygen'],
  aliases: [{ slug: 'rsa-key-pair-generator', mode: 'generate' }],
  modes: [generateModeSpec],
});
