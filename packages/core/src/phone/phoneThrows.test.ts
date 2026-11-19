import { beforeEach, describe, expect, it, vi } from 'vitest';

// No input has been found that makes the library throw (a 300,000 input fuzz run found none), but a library may
// change; the tool must then still answer with its own error, never with the library's text. The parse call and every
// method or property read on the parsed number are covered.
const behaviour = vi.hoisted(() => ({ broken: 'parse' }));

vi.mock('libphonenumber-js/max', async (importOriginal) => {
  const original = await importOriginal<typeof import('libphonenumber-js/max')>();
  return {
    ...original,
    parsePhoneNumberFromString: (...args: Parameters<typeof original.parsePhoneNumberFromString>) => {
      if (behaviour.broken === 'parse') throw new Error('SENTINEL-LIBRARY-TEXT');
      const real = original.parsePhoneNumberFromString(...args);
      if (real === undefined) return real;
      return new Proxy(real, {
        get(target, key) {
          if (key === behaviour.broken) throw new Error('SENTINEL-LIBRARY-TEXT');
          const value = Reflect.get(target, key) as unknown;
          return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
        },
      });
    },
  };
});

const { parsePhone } = await import('./phone.ts');

describe('a library that throws', () => {
  beforeEach(() => {
    behaviour.broken = 'parse';
  });

  it.each([
    'parse',
    'isValid',
    'isPossible',
    'getType',
    'formatInternational',
    'formatNational',
    'getURI',
    'country',
    'countryCallingCode',
    'number',
  ])('is answered with invalid-phone and a fixed message when %s throws', (broken) => {
    behaviour.broken = broken;
    expect(() => parsePhone({ number: '+41 44 668 18 00', defaultCountry: '' })).toThrow(
      expect.objectContaining({
        code: 'invalid-phone',
        field: 'number',
        message: expect.not.stringContaining('SENTINEL') as unknown,
      }),
    );
  });

  it('still answers with invalid-country, outside the guard, for a country the library does not know', () => {
    behaviour.broken = 'parse';
    expect(() => parsePhone({ number: '+41 44 668 18 00', defaultCountry: 'XX' })).toThrow(
      expect.objectContaining({ code: 'invalid-country' }),
    );
  });
});
