import { describe, expect, it, vi } from 'vitest';

// No input has been found that makes the library throw (a 300,000 input fuzz run found none), but a library may
// change; the tool must then still answer with its own error, never with the library's text.
vi.mock('libphonenumber-js/max', async (importOriginal) => {
  const original = await importOriginal<typeof import('libphonenumber-js/max')>();
  return {
    ...original,
    parsePhoneNumberFromString: () => {
      throw new Error('SENTINEL-LIBRARY-TEXT');
    },
  };
});

const { parsePhone } = await import('./phone.ts');

describe('a library that throws', () => {
  it('is answered with invalid-phone and a fixed message', () => {
    expect(() => parsePhone({ number: '+41 44 668 18 00', defaultCountry: '' })).toThrow(
      expect.objectContaining({
        code: 'invalid-phone',
        field: 'number',
        message: expect.not.stringContaining('SENTINEL') as unknown,
      }),
    );
  });
});
