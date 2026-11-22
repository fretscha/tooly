import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const normalizeModeSpec = defineModeSpec({
  id: 'normalize',
  title: 'Normalize',
  input: v.object({ emails: v.pipe(v.string(), v.maxLength(100_000)) }),
  output: v.object({
    text: v.string(),
    total: v.pipe(v.number(), v.integer(), v.minValue(0)),
    invalid: v.pipe(v.number(), v.integer(), v.minValue(0)),
  }),
  runsOn: 'browser',
  // 100,000 characters of one-character lines make 50,000 refused lines, and the library throws for each: about 84 ms
  // measured, close enough to the 100 ms limit for inline modes that a slower machine would pass it.
  heavy: true,
  // Email addresses are personal data: no urlFields and no persistFields, so they reach neither the URL nor storage.
  ui: { fields: { emails: { widget: 'textarea' } } },
  example: { emails: 'John.Doe+spam@GoogleMail.com\nA.B+c@example.org' },
});

export const emailNormalizeSpec = defineToolSpec({
  slug: 'email-normalize',
  name: 'Email normaliser',
  description:
    'Normalise email addresses, one per line: lower case, and for Gmail, Googlemail, Live, Outlook and Hotmail the plus tags and, where they do not matter, the dots. A line that is not an address becomes an empty line.',
  category: 'validate',
  keywords: ['email', 'normalise', 'normalize', 'address', 'gmail', 'dedupe', 'canonical'],
  aliases: [{ slug: 'email-normalizer', mode: 'normalize' }],
  modes: [normalizeModeSpec],
});
