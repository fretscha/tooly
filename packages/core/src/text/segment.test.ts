import { expect, test } from 'vitest';
import { graphemes } from './segment.ts';

test('a cluster is one element, whatever its length in code units', () => {
  expect(graphemes('a👨‍👩‍👧é')).toEqual(['a', '👨‍👩‍👧', 'é']);
  expect(graphemes('')).toEqual([]);
});

test('a CRLF pair is one cluster', () => {
  expect(graphemes('a\r\nb')).toEqual(['a', '\r\n', 'b']);
});
