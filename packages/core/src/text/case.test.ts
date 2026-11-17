import { expect, test, vi } from 'vitest';
import { convertCase } from './case.ts';

test('case styles', () => {
  expect(convertCase('fooBar baz-qux')).toEqual({
    lower: 'foobar baz-qux',
    upper: 'FOOBAR BAZ-QUX',
    camel: 'fooBarBazQux',
    pascal: 'FooBarBazQux',
    capital: 'Foo Bar Baz Qux',
    sentence: 'Foo bar baz qux',
    constant: 'FOO_BAR_BAZ_QUX',
    snake: 'foo_bar_baz_qux',
    kebab: 'foo-bar-baz-qux',
    dot: 'foo.bar.baz.qux',
    path: 'foo/bar/baz/qux',
    train: 'Foo-Bar-Baz-Qux',
  });
});

test('each line is converted on its own; line endings survive', () => {
  expect(convertCase('first name\r\nlast name\n').snake).toBe('first_name\r\nlast_name\n');
  expect(convertCase('').camel).toBe('');
});

test('every locale-sensitive call gets the fixed locale English', () => {
  const lower = vi.spyOn(String.prototype, 'toLocaleLowerCase');
  const upper = vi.spyOn(String.prototype, 'toLocaleUpperCase');
  try {
    convertCase('I want the Istanbul route');
    const locales = [...lower.mock.calls, ...upper.mock.calls].map((call) => call[0]);
    expect(locales.length).toBeGreaterThan(0);
    expect(new Set(locales)).toEqual(new Set(['en']));
  } finally {
    lower.mockRestore();
    upper.mockRestore();
  }
});
