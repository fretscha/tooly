import fc from 'fast-check';
import { expect, test } from 'vitest';
import { numeronym } from './numeronym.ts';

test('numeronym', () => {
  expect(numeronym('internationalization')).toBe('i18n');
  expect(numeronym('Kubernetes, localization and more!')).toBe('K8s, l10n and m2e!'); // words of up to 3 characters stay
  expect(numeronym('the cat')).toBe('the cat');
  expect(numeronym('Müllabfuhr')).toBe('M8r');
  expect(numeronym('résumés')).toBe('r5s'); // combining accents count with their letter
  expect(numeronym('line one\n\tline two')).toBe('l2e one\n\tl2e two');
});

test('a decomposed accent counts with its letter', () => {
  // NFD: each accent is its own code point after the letter; the line above has the composed (NFC) letters.
  expect(numeronym('re\u0301sume\u0301s')).toBe('r5s');
});

test('a word of exactly four clusters is shortened', () => {
  expect(numeronym('abcd')).toBe('a2d');
  expect(numeronym('abc')).toBe('abc');
});

const loneSurrogate = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

test('property: no lone surrogate appears when the input has none', () => {
  fc.assert(
    fc.property(fc.string({ unit: 'binary' }), (text) => {
      fc.pre(!loneSurrogate.test(text));
      expect(loneSurrogate.test(numeronym(text))).toBe(false);
    }),
  );
});
