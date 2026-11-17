import { expect, test } from 'vitest';
import { countWordLike, eachGrapheme, graphemes } from './segment.ts';

test('a cluster is one element, whatever its length in code units', () => {
  expect(graphemes('a👨‍👩‍👧é')).toEqual(['a', '👨‍👩‍👧', 'é']);
  expect(graphemes('')).toEqual([]);
});

test('a CRLF pair is one cluster', () => {
  expect(graphemes('a\r\nb')).toEqual(['a', '\r\n', 'b']);
});

test('eachGrapheme yields the clusters graphemes returns', () => {
  expect([...eachGrapheme('a👨‍👩‍👧é\r\n')]).toEqual(graphemes('a👨‍👩‍👧é\r\n'));
});

test('countWordLike skips spaces and punctuation and counts a word with an apostrophe once', () => {
  expect(countWordLike("don't stop, 42!")).toBe(3);
  expect(countWordLike(' , ! ')).toBe(0);
  expect(countWordLike('')).toBe(0);
});
