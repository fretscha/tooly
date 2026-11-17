import fc from 'fast-check';
import { expect, test } from 'vitest';
import { graphemes } from './segment.ts';
import { obfuscate } from './obfuscate.ts';

const base = { keepFirst: 4, keepLast: 4, keepSpaces: true };

test('obfuscate', () => {
  expect(obfuscate({ ...base, text: 'Lorem ipsum dolor' })).toBe('Lore* ***** *olor');
  expect(obfuscate({ ...base, text: 'Lorem ipsum dolor', keepSpaces: false })).toBe('Lore*********olor');
  expect(obfuscate({ ...base, text: 'short' })).toBe('short'); // nothing left to hide
  expect(obfuscate({ ...base, text: 'sk-👨‍👩‍👧-secret-key', keepFirst: 3, keepLast: 0 })).toBe('sk-************');
  expect(obfuscate({ ...base, text: 'abcdef', keepFirst: 0, keepLast: 0 })).toBe('******');
});

test('the kept ends are counted in clusters, so an emoji is never cut', () => {
  expect(obfuscate({ ...base, text: '👨‍👩‍👧abcdefg👨‍👩‍👧', keepFirst: 1, keepLast: 1 })).toBe('👨‍👩‍👧*******👨‍👩‍👧');
});

test('keepFirst and keepLast that overlap keep the whole text', () => {
  expect(obfuscate({ ...base, text: 'abcdefg', keepFirst: 5, keepLast: 5 })).toBe('abcdefg');
});

test('line breaks are white space too', () => {
  expect(obfuscate({ ...base, text: 'abcdefgh\r\nijklmnop', keepFirst: 0, keepLast: 0 })).toBe('********\r\n********');
  expect(obfuscate({ ...base, text: 'ab\ncd', keepFirst: 0, keepLast: 0, keepSpaces: false })).toBe('*****');
});

const loneSurrogate = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

test('property: no lone surrogate, and as many clusters out as in', () => {
  fc.assert(
    fc.property(
      fc.string({ unit: 'binary' }),
      fc.integer({ min: 0, max: 100 }),
      fc.integer({ min: 0, max: 100 }),
      fc.boolean(),
      (text, keepFirst, keepLast, keepSpaces) => {
        fc.pre(!loneSurrogate.test(text));
        const result = obfuscate({ text, keepFirst, keepLast, keepSpaces });
        expect(loneSurrogate.test(result)).toBe(false);
        expect(graphemes(result)).toHaveLength(graphemes(text).length);
      },
    ),
  );
});
