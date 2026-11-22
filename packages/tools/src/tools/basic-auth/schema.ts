import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const field = v.optional(v.pipe(v.string(), v.maxLength(255)), '');

// The header is a credential, so the mode is secret: no urlFields or persistFields, and the form runs on a button.
export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object({ username: field, password: field }),
  output: v.object({ header: v.string(), token: v.string() }),
  runsOn: 'browser',
  secret: true,
  ui: { fields: { password: { widget: 'secret' } } },
  example: { username: 'Aladdin', password: 'open sesame' },
});

export const basicAuthSpec = defineToolSpec({
  slug: 'basic-auth',
  name: 'Basic-auth header',
  description:
    'Build the HTTP Basic authentication header for a user name and a password: the Base64 of the UTF-8 bytes of username:password, as RFC 7617 defines it. The user name may not contain a colon.',
  category: 'web',
  keywords: ['basic', 'auth', 'authorization', 'header', 'http', 'base64', 'credentials', 'password', 'rfc 7617'],
  aliases: [{ slug: 'basic-auth-generator', mode: 'generate' }],
  modes: [generateModeSpec],
});
