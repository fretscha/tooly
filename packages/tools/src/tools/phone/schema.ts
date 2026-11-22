import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// The type names of the core's PHONE_TYPES. A schema may not import a core value, so the list is repeated here and the
// tool's test compares it with the core's list (both directions).
export const PHONE_TYPES = [
  'premium-rate',
  'toll-free',
  'shared-cost',
  'voip',
  'personal-number',
  'pager',
  'uan',
  'voicemail',
  'fixed-line-or-mobile',
  'fixed-line',
  'mobile',
] as const;

export const parseModeSpec = defineModeSpec({
  id: 'parse',
  title: 'Parse',
  input: v.object({
    number: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
    // Two letters, or empty for none; core refuses anything but a country the library knows (one letter included).
    defaultCountry: v.optional(v.pipe(v.string(), v.maxLength(2)), ''),
  }),
  output: v.object({
    valid: v.boolean(),
    possible: v.boolean(),
    country: v.string(),
    callingCode: v.string(),
    type: v.picklist(['', ...PHONE_TYPES]),
    international: v.string(),
    national: v.string(),
    e164: v.string(),
    rfc3966: v.string(),
  }),
  runsOn: 'browser',
  // A phone number identifies a person: `number` is in neither urlFields nor persistFields, so it reaches neither the URL
  // nor storage. The default country is a setting, not personal data, and is remembered.
  persistFields: ['defaultCountry'],
  example: { number: '044 668 18 00', defaultCountry: 'CH' },
});

export const phoneSpec = defineToolSpec({
  slug: 'phone',
  name: 'Phone number parser',
  description:
    'Check a phone number and read its country, type and its international, national, E.164 and RFC 3966 forms. A number without a plus sign and country code needs a default country.',
  category: 'validate',
  keywords: ['phone', 'telephone', 'number', 'mobile', 'e164', 'international', 'format', 'parse', 'validate'],
  aliases: [{ slug: 'phone-parser-and-formatter', mode: 'parse' }],
  modes: [parseModeSpec],
});
