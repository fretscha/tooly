import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// The token is a credential, so no urlFields or persistFields: neither the settings nor the result reach the URL or
// storage, and the form runs on a button, which doubles as "generate another".
export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object({
    length: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(512)), 64),
    uppercase: v.optional(v.boolean(), true),
    lowercase: v.optional(v.boolean(), true),
    numbers: v.optional(v.boolean(), true),
    symbols: v.optional(v.boolean(), false),
  }),
  output: v.object({ token: v.string() }),
  runsOn: 'browser',
  secret: true,
  example: { length: 64, uppercase: true, lowercase: true, numbers: true, symbols: false },
});

export const tokenSpec = defineToolSpec({
  slug: 'token',
  name: 'Token generator',
  description:
    'Generate a random token from uppercase and lowercase letters, digits and symbols. Every character is equally likely.',
  category: 'crypto',
  keywords: ['token', 'random', 'string', 'password', 'secret', 'api key', 'generator'],
  aliases: [{ slug: 'token-generator', mode: 'generate' }],
  modes: [generateModeSpec],
});
