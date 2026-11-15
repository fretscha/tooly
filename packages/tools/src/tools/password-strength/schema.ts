import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Mirrors STRENGTH_MAX_LENGTH in core, which the zxcvbn-ts options use as well; the tool test compares both.
export const PASSWORD_MAX_LENGTH = 256;

// The password is a credential, so no urlFields or persistFields. 'live' is explicit because a secret mode would
// otherwise wait for a button: the analysis only reads the field and sends nothing anywhere.
export const analyseModeSpec = defineModeSpec({
  id: 'analyse',
  title: 'Analyse',
  input: v.object({ password: v.pipe(v.string(), v.maxLength(PASSWORD_MAX_LENGTH)) }),
  output: v.object({
    score: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(4)),
    guessesLog10: v.number(),
    crackTimeSeconds: v.number(),
    length: v.pipe(v.number(), v.integer(), v.minValue(0)),
    warning: v.string(),
    suggestions: v.array(v.string()),
  }),
  runsOn: 'browser',
  // zxcvbn's check is synchronous and takes close to a second for some 256-character passwords ('1' repeated), which
  // would stall the server's event loop; in the pool it stalls one thread only.
  heavy: true,
  secret: true,
  ui: { run: 'live', fields: { password: { widget: 'secret' } } },
  example: { password: 'correct horse battery staple' },
});

export const passwordStrengthSpec = defineToolSpec({
  slug: 'password-strength',
  name: 'Password strength',
  description:
    'Estimate how guessable a password is: a score from 0 to 4, the number of guesses, the time an attacker with a stolen hash database would need, and advice. Passwords are at most 256 characters.',
  category: 'crypto',
  keywords: ['password', 'strength', 'zxcvbn', 'entropy', 'crack time', 'checker', 'meter'],
  aliases: [{ slug: 'password-strength-analyser', mode: 'analyse' }],
  modes: [analyseModeSpec],
});
