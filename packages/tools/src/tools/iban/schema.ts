import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// The codes of the core's IbanError. A schema may not import a core value, so the list is repeated here and the
// tool's test compares it with the core's IBAN_ERRORS (both directions).
export const IBAN_ERRORS = [
  'no-iban',
  'unknown-country',
  'wrong-length',
  'wrong-format',
  'checksum-not-a-number',
  'wrong-checksum',
  'wrong-national-checksum',
  'qr-iban-not-allowed',
] as const;

export const validateModeSpec = defineModeSpec({
  id: 'validate',
  title: 'Validate',
  input: v.object({ iban: v.pipe(v.string(), v.minLength(1), v.maxLength(64)) }),
  output: v.object({
    valid: v.boolean(),
    errors: v.array(v.picklist(IBAN_ERRORS)),
    iban: v.string(),
    formatted: v.string(),
    countryCode: v.string(),
    bban: v.string(),
    bankIdentifier: v.string(),
    branchIdentifier: v.string(),
    accountNumber: v.string(),
  }),
  runsOn: 'browser',
  // An IBAN identifies a bank account: no urlFields and no persistFields, so it reaches neither the URL nor storage.
  example: { iban: 'DE89 3704 0044 0532 0130 00' },
});

export const ibanSpec = defineToolSpec({
  slug: 'iban',
  name: 'IBAN validator',
  description:
    'Check an IBAN and read its country, bank, branch and account number. Spaces, hyphens and case are ignored.',
  category: 'validate',
  keywords: ['iban', 'bank', 'account', 'validate', 'parse', 'sepa', 'checksum'],
  aliases: [{ slug: 'iban-validator-and-parser', mode: 'validate' }],
  modes: [validateModeSpec],
});
