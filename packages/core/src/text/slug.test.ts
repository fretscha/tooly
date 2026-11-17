import { expect, test } from 'vitest';
import { slugify } from './slug.ts';

test('slug', () => {
  expect(slugify({ text: 'Déjà Vu & Füße!', separator: 'hyphen', lowercase: true })).toBe('deja-vu-and-fuesse');
  expect(slugify({ text: 'Hello World', separator: 'underscore', lowercase: false })).toBe('Hello_World');
  expect(slugify({ text: '  ', separator: 'hyphen', lowercase: true })).toBe('');
});
