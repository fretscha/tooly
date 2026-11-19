import {
  isSupportedCountry,
  parsePhoneNumberFromString,
  type CountryCode,
  type PhoneNumberType,
} from 'libphonenumber-js/max';
import { ToolError } from '../errors.ts';

// The type names of libphonenumber-js, lower-cased with hyphens (phone.test.ts compares the list with the library's own
// declaration). A schema may not import a core value, so the tool's schema repeats it and its test compares both.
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
export type PhoneType = (typeof PHONE_TYPES)[number];

// Keyed by the library's type, so TypeScript fails the build when the library adds a type that has no name here.
const TYPE_NAMES: Record<PhoneNumberType, PhoneType> = {
  PREMIUM_RATE: 'premium-rate',
  TOLL_FREE: 'toll-free',
  SHARED_COST: 'shared-cost',
  VOIP: 'voip',
  PERSONAL_NUMBER: 'personal-number',
  PAGER: 'pager',
  UAN: 'uan',
  VOICEMAIL: 'voicemail',
  FIXED_LINE_OR_MOBILE: 'fixed-line-or-mobile',
  FIXED_LINE: 'fixed-line',
  MOBILE: 'mobile',
};

export interface PhoneResult {
  valid: boolean;
  possible: boolean;
  /** ISO 3166-1 alpha-2; empty when the number belongs to no single country. */
  country: string;
  callingCode: string;
  /** Empty when the library cannot tell. */
  type: PhoneType | '';
  international: string;
  national: string;
  e164: string;
  rfc3966: string;
}

// Two ASCII letters, decided on the raw text: toUpperCase() turns U+0131 and U+017F into I and S (and toLowerCase()
// the Kelvin sign U+212A into k), so a look-alike would otherwise be read as a country the user did not type.
const COUNTRY_TEXT = /^[A-Za-z]{2}$/;
const INVALID_COUNTRY = 'The default country is not a two-letter country code that is known.';
const INVALID_PHONE = 'No phone number was found in the text.';

function readCountry(text: string): CountryCode | undefined {
  if (text === '') return undefined;
  const country = COUNTRY_TEXT.test(text) ? text.toUpperCase() : '';
  if (!isSupportedCountry(country)) {
    throw new ToolError('invalid-country', INVALID_COUNTRY, { field: 'defaultCountry' });
  }
  return country;
}

export function parsePhone(input: { number: string; defaultCountry: string }): PhoneResult {
  const defaultCountry = readCountry(input.defaultCountry);
  try {
    const parsed = parsePhoneNumberFromString(
      input.number,
      defaultCountry === undefined ? undefined : { defaultCountry },
    );
    if (parsed === undefined) throw new ToolError('invalid-phone', INVALID_PHONE, { field: 'number' });
    const type = parsed.getType();
    return {
      valid: parsed.isValid(),
      possible: parsed.isPossible(),
      country: parsed.country ?? '',
      callingCode: parsed.countryCallingCode,
      type: type === undefined ? '' : TYPE_NAMES[type],
      international: parsed.formatInternational(),
      national: parsed.formatNational(),
      e164: parsed.number,
      rfc3966: parsed.getURI(),
    };
  } catch (cause) {
    if (cause instanceof ToolError) throw cause;
    // No input is known to make the library throw; if one does, in the parse or in any read of the number, its text
    // (which may quote the input) is not passed on.
    throw new ToolError('invalid-phone', INVALID_PHONE, { field: 'number', cause });
  }
}
