import { extractIBAN, friendlyFormatIBAN, validateIBAN, ValidationErrorsIBAN } from 'ibantools';
import { ToolError } from '../errors.ts';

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
export type IbanError = (typeof IBAN_ERRORS)[number];

// Keyed by the library's enum, so TypeScript fails the build when a new error number appears that has no code here.
// `qr-iban-not-allowed` is in the map for completeness only: validateIBAN runs with the library's default, which
// allows QR-IBANs (CH4431999123000889012 is valid), so this tool never reports it.
export const IBAN_ERROR_BY_LIBRARY_CODE: Record<ValidationErrorsIBAN, IbanError> = {
  [ValidationErrorsIBAN.NoIBANProvided]: 'no-iban',
  [ValidationErrorsIBAN.NoIBANCountry]: 'unknown-country',
  [ValidationErrorsIBAN.WrongBBANLength]: 'wrong-length',
  [ValidationErrorsIBAN.WrongBBANFormat]: 'wrong-format',
  [ValidationErrorsIBAN.ChecksumNotNumber]: 'checksum-not-a-number',
  [ValidationErrorsIBAN.WrongIBANChecksum]: 'wrong-checksum',
  [ValidationErrorsIBAN.WrongAccountBankBranchChecksum]: 'wrong-national-checksum',
  [ValidationErrorsIBAN.QRIBANNotAllowed]: 'qr-iban-not-allowed',
};

export interface IbanResult {
  valid: boolean;
  errors: IbanError[];
  /** Letters and digits only, upper case: what was read, also when it is not valid. */
  iban: string;
  /** Groups of four. */
  formatted: string;
  /** Empty when the library could not tell. */
  countryCode: string;
  bban: string;
  bankIdentifier: string;
  branchIdentifier: string;
  accountNumber: string;
}

// Decided on the raw characters: toUpperCase() turns U+0131, U+017F and U+212A into ASCII letters, so a check made
// after case folding would accept look-alikes that are not what the user typed.
const NOT_IBAN_TEXT = /[^A-Za-z0-9 -]/;

export function checkIban(text: string): IbanResult {
  if (NOT_IBAN_TEXT.test(text)) {
    throw new ToolError('invalid-characters', 'An IBAN holds only letters, digits, spaces and hyphens.', {
      field: 'iban',
    });
  }
  const iban = text.replace(/[ -]/g, '').toUpperCase();
  const { errorCodes, valid } = validateIBAN(iban);
  const errors = errorCodes.map((code) => {
    const mapped = IBAN_ERROR_BY_LIBRARY_CODE[code] as IbanError | undefined;
    // A new library error number is caught at compile time and by the test; this is the last guard at run time.
    if (mapped === undefined)
      throw new Error(`ibantools reported an error number this tool does not know: ${String(code)}.`);
    return mapped;
  });
  const parts = extractIBAN(iban);
  return {
    valid,
    errors,
    iban,
    formatted: friendlyFormatIBAN(iban) ?? iban,
    countryCode: parts.countryCode ?? (/^[A-Z]{2}/.test(iban) ? iban.slice(0, 2) : ''),
    bban: parts.bban ?? '',
    bankIdentifier: parts.bankIdentifier ?? '',
    branchIdentifier: parts.branchIdentifier ?? '',
    accountNumber: parts.accountNumber ?? '',
  };
}
