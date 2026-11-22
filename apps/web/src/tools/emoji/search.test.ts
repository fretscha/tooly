import { describe, expect, it } from 'vitest';
import { codePoints, searchEmoji, type Emoji } from './search.ts';

const all: Emoji[] = [
  { emoji: '😀', name: 'grinning face', slug: 'grinning_face', group: 'smileys_emotion' },
  { emoji: '😃', name: 'grinning face with big eyes', slug: 'grinning_face_with_big_eyes', group: 'smileys_emotion' },
  { emoji: '👍', name: 'thumbs up', slug: 'thumbs_up', group: 'people_body' },
  { emoji: '🚀', name: 'rocket', slug: 'rocket', group: 'travel_places' },
];

describe('searchEmoji', () => {
  it('finds a word of the name', () => {
    expect(searchEmoji(all, 'grin').map((entry) => entry.name)).toEqual([
      'grinning face',
      'grinning face with big eyes',
    ]);
  });

  it('requires every word, in any order and any case', () => {
    expect(searchEmoji(all, 'FACE grin')).toEqual(searchEmoji(all, 'grin'));
    expect(searchEmoji(all, 'eyes grinning').map((entry) => entry.emoji)).toEqual(['😃']);
  });

  it('finds thumbs up by its two words', () => {
    expect(searchEmoji(all, 'thumbs up').map((entry) => entry.emoji)).toEqual(['👍']);
  });

  it('also matches the slug', () => {
    expect(searchEmoji(all, 'thumbs_up').map((entry) => entry.emoji)).toEqual(['👍']);
  });

  it('keeps everything, in the order of the data, for an empty or blank query', () => {
    expect(searchEmoji(all, '')).toEqual(all);
    expect(searchEmoji(all, '  \t ')).toEqual(all);
  });

  it('gives none when nothing matches', () => {
    expect(searchEmoji(all, 'zzz')).toEqual([]);
    expect(searchEmoji(all, 'rocket zzz')).toEqual([]);
  });

  it('does not throw for a query of 1,000 characters', () => {
    expect(searchEmoji(all, 'a'.repeat(1_000))).toEqual([]);
    expect(searchEmoji(all, 'a '.repeat(500))).toEqual(searchEmoji(all, 'a'));
  });

  it('treats characters that are special in a pattern as plain text', () => {
    expect(searchEmoji(all, '(.*')).toEqual([]);
  });
});

describe('codePoints', () => {
  it('lists each code point', () => {
    expect(codePoints('👍🏽')).toBe('U+1F44D U+1F3FD');
    expect(codePoints('🚀')).toBe('U+1F680');
  });

  it('pads short code points to four digits', () => {
    expect(codePoints('©️')).toBe('U+00A9 U+FE0F');
  });
});
