import { expect, test } from 'vitest';
import { normalizeEmails } from './email.ts';

test('emails', () => {
  expect(normalizeEmails('John.Doe+spam@GoogleMail.com\r\n\r\n  A.B+c@Example.org \nnot an email\na@@b\n')).toEqual({
    text: 'johndoe@gmail.com\n\na.b+c@example.org\n\n',
    total: 4,
    invalid: 2,
  });
  expect(normalizeEmails('')).toEqual({ text: '', total: 0, invalid: 0 });
  expect(normalizeEmails(`${'a'.repeat(400)}@example.org`)).toMatchObject({ invalid: 1 });
});

test.each([
  ['\r\n', 'a@example.org\r\nB@Example.org', 'a@example.org\nb@example.org'],
  ['\n', 'a@example.org\nB@Example.org', 'a@example.org\nb@example.org'],
  ['\r', 'a@example.org\rB@Example.org', 'a@example.org\nb@example.org'],
])('lines end with %j', (_name, text, expected) => {
  expect(normalizeEmails(text)).toEqual({ text: expected, total: 2, invalid: 0 });
});

test('a final line break starts no line, and an empty line stays empty and is not counted', () => {
  expect(normalizeEmails('a@example.org\n')).toEqual({ text: 'a@example.org', total: 1, invalid: 0 });
  expect(normalizeEmails('a@example.org\n\n')).toEqual({ text: 'a@example.org\n', total: 1, invalid: 0 });
  expect(normalizeEmails('\n')).toEqual({ text: '', total: 0, invalid: 0 });
  expect(normalizeEmails('  \t \n')).toEqual({ text: '', total: 0, invalid: 0 });
});

test('a line the library refuses gives an empty line and counts as invalid', () => {
  expect(normalizeEmails('nope\na@b')).toEqual({ text: '\n', total: 2, invalid: 2 });
});

test('a line of 320 characters is read, one of 321 is invalid', () => {
  const at = (length: number): string => `${'a'.repeat(length - '@example.org'.length)}@example.org`;
  expect(normalizeEmails(at(320))).toEqual({ text: at(320), total: 1, invalid: 0 });
  expect(normalizeEmails(at(321))).toEqual({ text: '', total: 1, invalid: 1 });
  // The limit counts the trimmed line.
  expect(normalizeEmails(`  ${at(320)}  `)).toMatchObject({ invalid: 0 });
});

test('look-alike letters are not read as ASCII letters', () => {
  // U+0131 dotless i, U+017F long s and U+212A Kelvin sign fold into ASCII letters when the case is changed.
  for (const lookalike of ['ı', 'ſ', 'K']) {
    expect(normalizeEmails(`a@exampl${lookalike}.org`)).toEqual({ text: '', total: 1, invalid: 1 });
    expect(normalizeEmails(`${lookalike}@example.org`)).toEqual({ text: '', total: 1, invalid: 1 });
    expect(normalizeEmails(`a@gma${lookalike}l.com`)).toEqual({ text: '', total: 1, invalid: 1 });
  }
});

test('outlook and hotmail keep their dots, and only gmail and live drop them', () => {
  expect(normalizeEmails('A.B+x@Outlook.com\nA.B+x@live.com\nA.B+x@hotmail.com')).toEqual({
    text: 'a.b@outlook.com\nab@live.com\na.b@hotmail.com',
    total: 3,
    invalid: 0,
  });
});

test('a line whose normalised address has no local part is invalid', () => {
  // The library strips the plus tag after the dots, so `+a@gmail.com` would come out as `@gmail.com`.
  expect(normalizeEmails('+a@gmail.com\n.@gmail.com\nb@gmail.com')).toEqual({
    text: '\n\nb@gmail.com',
    total: 3,
    invalid: 2,
  });
  // Other domains keep the plus tag, so there is nothing to refuse.
  expect(normalizeEmails('+a@example.org')).toEqual({ text: '+a@example.org', total: 1, invalid: 0 });
});
