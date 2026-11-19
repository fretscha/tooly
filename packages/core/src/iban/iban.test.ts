import { ValidationErrorsIBAN } from 'ibantools';
import { expect, test } from 'vitest';
import { checkIban, IBAN_ERROR_BY_LIBRARY_CODE } from './iban.ts';

test('IBAN', () => {
  expect(checkIban('de89 3704 0044 0532 0130 00')).toEqual({
    valid: true,
    errors: [],
    iban: 'DE89370400440532013000',
    formatted: 'DE89 3704 0044 0532 0130 00',
    countryCode: 'DE',
    bban: '370400440532013000',
    bankIdentifier: '37040044',
    branchIdentifier: '',
    accountNumber: '0532013000',
  });
  expect(checkIban('GB29-NWBK-6016-1331-9268-19')).toMatchObject({
    valid: true,
    bankIdentifier: 'NWBK',
    branchIdentifier: '601613',
  });
  expect(checkIban('CH9300762011623852957')).toMatchObject({
    valid: true,
    formatted: 'CH93 0076 2011 6238 5295 7',
    bankIdentifier: '00762',
  });
  expect(checkIban('DE89370400440532013001')).toMatchObject({
    valid: false,
    errors: ['wrong-checksum'],
    iban: 'DE89370400440532013001',
    countryCode: 'DE',
  });
  expect(checkIban('XX00')).toMatchObject({ valid: false, bban: '' });
  expect(checkIban('XX00').errors).toContain('unknown-country');
  expect(checkIban('DE89')).toMatchObject({ valid: false });
  expect(checkIban('DE89').errors).toContain('wrong-length');
  expect(checkIban('   ')).toMatchObject({ valid: false, errors: ['no-iban'], iban: '' });
  expect(() => checkIban('DE89<script>')).toThrow(
    expect.objectContaining({ code: 'invalid-characters', field: 'iban' }),
  );
});

test('an invalid IBAN gives no parts it could not read', () => {
  expect(checkIban('DE89370400440532013001')).toMatchObject({
    bban: '',
    bankIdentifier: '',
    branchIdentifier: '',
    accountNumber: '',
  });
  expect(checkIban('1234')).toMatchObject({ countryCode: '' });
});

test('look-alike characters are refused before any case folding', () => {
  // U+0131 dotless i, U+017F long s and U+212A Kelvin sign fold into ASCII letters when the case is changed.
  for (const lookalike of ['ı', 'ſ', 'K']) {
    expect(() => checkIban(`DE89370400440532013000${lookalike}`)).toThrow(
      expect.objectContaining({ code: 'invalid-characters', field: 'iban' }),
    );
    expect(() => checkIban(`${lookalike}E89 3704`)).toThrow(expect.objectContaining({ code: 'invalid-characters' }));
  }
});

test.each(['DE89\t3704', 'DE89\n3704', 'DE89_3704', 'DE89.3704', 'DE89 3704', 'DE89‐'])(
  'refuses %j: only letters, digits, spaces and hyphens are read',
  (text) => {
    expect(() => checkIban(text)).toThrow(expect.objectContaining({ code: 'invalid-characters' }));
  },
);

test('the error never quotes the input', () => {
  // Matching the message directly: `toThrow(expect.not.stringContaining(...))` would assert nothing.
  let message = '';
  try {
    checkIban('DE89<secret>');
  } catch (error) {
    message = error instanceof Error ? error.message : '';
  }
  expect(message).not.toBe('');
  expect(message).not.toContain('secret');
  expect(message).not.toContain('<');
});

test('every error number of the library has a code', () => {
  const numbers = Object.values(ValidationErrorsIBAN).filter(
    (value): value is ValidationErrorsIBAN => typeof value === 'number',
  );
  expect(numbers).toHaveLength(8);
  for (const number of numbers) expect(IBAN_ERROR_BY_LIBRARY_CODE[number]).toBeTypeOf('string');
  expect(new Set(Object.values(IBAN_ERROR_BY_LIBRARY_CODE)).size).toBe(8);
});

test('a number that is wrong only in the national part of an IBAN is reported as such', () => {
  const bad = checkIban('FR1420041010050500013M02607');
  expect(bad.valid).toBe(false);
  expect(bad.errors).toContain('wrong-national-checksum');
  expect(checkIban('FR1420041010050500013M02606')).toMatchObject({ valid: true, errors: [] });
});

test('a QR-IBAN is valid: the library default allows it, so qr-iban-not-allowed is never reported', () => {
  expect(checkIban('CH4431999123000889012')).toMatchObject({ valid: true, errors: [] });
});
