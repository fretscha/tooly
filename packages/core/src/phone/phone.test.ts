import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it, test } from 'vitest';
import { PHONE_TYPES, parsePhone } from './phone.ts';

const run = (number: string, defaultCountry = '') => parsePhone({ number, defaultCountry });

test('phone numbers', () => {
  expect(run('+1 (202) 555-0123')).toEqual({
    valid: true,
    possible: true,
    country: 'US',
    callingCode: '1',
    type: 'fixed-line-or-mobile',
    international: '+1 202 555 0123',
    national: '(202) 555-0123',
    e164: '+12025550123',
    rfc3966: 'tel:+12025550123',
  });
  expect(run('044 668 18 00', 'ch')).toMatchObject({
    valid: true,
    country: 'CH',
    callingCode: '41',
    type: 'fixed-line',
    international: '+41 44 668 18 00',
    e164: '+41446681800',
  });
  expect(run('+41 79 123 45 67')).toMatchObject({ type: 'mobile', valid: true });
  expect(run('12', 'CH')).toMatchObject({ valid: false });
  for (const number of ['abc', '044 668 18 00', '+', '   '])
    expect(() => run(number)).toThrow(expect.objectContaining({ code: 'invalid-phone', field: 'number' }));
  for (const country of ['XX', 'C', 'CHE'])
    expect(() => run('044 668 18 00', country)).toThrow(
      expect.objectContaining({ code: 'invalid-country', field: 'defaultCountry' }),
    );
});

describe('the default country', () => {
  it('is compared without regard to case', () => {
    for (const country of ['ch', 'Ch', 'cH', 'CH']) expect(run('044 668 18 00', country).country).toBe('CH');
  });

  it('is not needed for a number that carries its own calling code, and does not override it', () => {
    expect(run('+41 44 668 18 00', 'US')).toMatchObject({ country: 'CH', valid: true });
    expect(run('+41 44 668 18 00', '').country).toBe('CH');
  });

  // toUpperCase() turns U+0131 into I and U+017F into S (toLowerCase() turns the Kelvin sign U+212A into k), so a
  // country written with them must be refused, not read as ID or SK.
  it.each([
    ['dotless i, as in ID', 'ıd'],
    ['long s, as in SK', 'ſk'],
    ['Kelvin sign, as in KI', 'Ki'],
    ['Kelvin sign and long s', 'Kſ'],
    ['full-width letters', 'ＣＨ'],
    ['a letter with a combining accent', 'Ć'],
    ['digits', '41'],
    ['a space around the letters', ' CH'],
    ['a trailing line break', 'C\n'],
    ['a lone letter', 'C'],
    ['three letters', 'CHE'],
    ['a code the library does not know', 'XX'],
    ['the code of the world', '001'],
  ])('refuses %s with invalid-country', (_name, country) => {
    expect(() => run('044 668 18 00', country)).toThrow(
      expect.objectContaining({ code: 'invalid-country', field: 'defaultCountry' }),
    );
  });
});

describe('what a number gives', () => {
  it('keeps an extension in the readable forms and out of the E.164 form', () => {
    expect(run('+41 44 668 18 00 ext. 123')).toMatchObject({
      international: '+41 44 668 18 00 ext. 123',
      national: '044 668 18 00 ext. 123',
      e164: '+41446681800',
      rfc3966: 'tel:+41446681800;ext=123',
    });
  });

  it('reads a tel: URI and a number inside text', () => {
    expect(run('tel:+41446681800;ext=55')).toMatchObject({ e164: '+41446681800' });
    expect(run('call +41 44 668 18 00 now')).toMatchObject({ e164: '+41446681800', valid: true });
  });

  it('reads full-width digits', () => {
    expect(run('+１ ２０２ ５５５ ０１２３').e164).toBe('+12025550123');
  });

  it('gives no country to a number that belongs to none, and still a calling code', () => {
    expect(run('+800 1234 5678')).toMatchObject({ valid: true, country: '', callingCode: '800', type: 'toll-free' });
  });

  it('gives no type to a number whose type is unknown', () => {
    expect(run('12', 'CH')).toMatchObject({ valid: false, possible: false, type: '', country: 'CH' });
  });

  it('tells a number that is possible but not valid from one that is neither', () => {
    // One digit short: the length fits some British number, no British numbering plan entry matches.
    expect(run('+44 20 7946 095')).toMatchObject({
      valid: false,
      possible: true,
      type: '',
      country: '',
      callingCode: '44',
    });
    expect(run('+44 20 7946 0958')).toMatchObject({ valid: true, possible: true, type: 'fixed-line' });
    // One digit too many.
    expect(run('+44 20 7946 09581')).toMatchObject({ valid: false, possible: false, type: '' });
  });

  it('drops an isub parameter of a tel: URI, and refuses a phone-context that is a domain', () => {
    expect(run('tel:+41446681800;isub=x').rfc3966).toBe('tel:+41446681800');
    expect(() => run('tel:044-668-18-00;phone-context=example.com', 'CH')).toThrow(
      expect.objectContaining({ code: 'invalid-phone' }),
    );
    expect(run('tel:044-668-18-00', 'CH').e164).toBe('+41446681800');
  });

  it('only ever names a type of the PHONE_TYPES list', () => {
    for (const number of [
      '+41 44 668 18 00',
      '+41 79 123 45 67',
      '+800 1234 5678',
      '+1 900 555 0123',
      '+44 70 1234 5678',
    ]) {
      const { type } = run(number);
      expect(type === '' || (PHONE_TYPES as readonly string[]).includes(type), number).toBe(true);
    }
  });
});

describe('errors', () => {
  // The library has texts of its own for a refusal; none of them, and nothing the user typed, is passed on.
  it('never repeats the input or the country in a message', () => {
    expect(() => run('SENTINEL-NUMBER')).toThrow(
      expect.objectContaining({ code: 'invalid-phone', message: expect.not.stringContaining('SENTINEL') as unknown }),
    );
    expect(() => run('044 668 18 00', 'SENTINEL')).toThrow(
      expect.objectContaining({ code: 'invalid-country', message: expect.not.stringContaining('SENTINEL') as unknown }),
    );
  });

  it('answers hostile text of 64 characters with a result or invalid-phone, never another exception', () => {
    const shapes = [
      '9'.repeat(64),
      '+'.repeat(64),
      `+${'9'.repeat(63)}`,
      `${'()-'.repeat(21)}(`,
      'a'.repeat(64),
      `${'+41'.repeat(21)}+`,
      `tel:+41446681800;${'ext=1;'.repeat(8)}`,
      '١'.repeat(64),
      '\uD83D'.repeat(64),
      '\u{1F600}'.repeat(32),
      '+41 44 668 18 00 ext. 123456789012345678901234567890123456789012',
    ];
    for (const shape of shapes) {
      try {
        expect(typeof run(shape, 'CH').valid, shape).toBe('boolean');
      } catch (error) {
        expect(error, shape).toEqual(expect.objectContaining({ code: 'invalid-phone', field: 'number' }));
      }
    }
  });
});

describe('PHONE_TYPES', () => {
  // The library's list of type names is its TypeScript union; every one needs a label in both catalogues, so the list
  // is read from the installed package and not written out from memory.
  it('holds exactly the types the installed library defines, lower-cased with hyphens', () => {
    const root = dirname(createRequire(import.meta.url).resolve('libphonenumber-js/max'));
    const declaration = readFileSync(join(root, '..', 'types.d.ts'), 'utf8');
    const union = /export type PhoneNumberType = ([^;]+);/.exec(declaration)?.[1];
    expect(union, 'the library declares PhoneNumberType').toBeDefined();
    const names = [...(union ?? '').matchAll(/'([A-Z_]+)'/g)].map((match) =>
      (match[1] ?? '').toLowerCase().replaceAll('_', '-'),
    );
    expect(names.length).toBeGreaterThan(5);
    expect([...PHONE_TYPES].sort()).toEqual([...names].sort());
  });
});
