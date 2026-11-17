import { describe, expect, test } from 'vitest';
import { seededSource } from '../testSupport.ts';
import { generateLorem } from './lorem.ts';

const opts = { paragraphs: 3, sentences: 5, words: 10, startWithLorem: true, asHtml: false };

describe('generateLorem', () => {
  test('shape', () => {
    const text = generateLorem(opts, seededSource(1));
    const paragraphs = text.split('\n\n');
    expect(paragraphs).toHaveLength(3);
    expect(text.startsWith('Lorem ipsum dolor sit amet, consectetur adipiscing elit. ')).toBe(true);
    for (const p of paragraphs) {
      const sentences = p.split(/(?<=\.) /);
      expect(sentences).toHaveLength(5);
      for (const s of sentences.slice(p === paragraphs[0] ? 1 : 0)) {
        expect(s).toMatch(/^[A-Z][a-z]+( [a-z]+)*\.$/);
        expect(s.split(' ').length).toBeGreaterThanOrEqual(7);
        expect(s.split(' ').length).toBeLessThanOrEqual(13);
      }
    }
  });

  test('seeds, HTML, limits', () => {
    expect(generateLorem(opts, seededSource(1))).toBe(generateLorem(opts, seededSource(1)));
    expect(generateLorem(opts, seededSource(1))).not.toBe(generateLorem(opts, seededSource(2)));
    expect(generateLorem({ ...opts, paragraphs: 2, asHtml: true }, seededSource(1))).toMatch(
      /^<p>Lorem ipsum[^<]*<\/p>\n<p>[^<]*<\/p>$/,
    );
    expect(
      generateLorem({ ...opts, paragraphs: 1, sentences: 1, words: 1, startWithLorem: false }, seededSource(1)),
    ).toMatch(/^[A-Z][a-z]*( [a-z]+){0,3}\.$/);
    expect(generateLorem({ ...opts, paragraphs: 100, sentences: 50, words: 50 }, seededSource(1)).length).toBeLessThan(
      3_000_000,
    );
  });

  test('without startWithLorem only the first sentence changes, to a random one', () => {
    const opening = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.';
    for (let seed = 1; seed <= 20; seed++) {
      const without = generateLorem({ ...opts, startWithLorem: false }, seededSource(seed));
      const withOpening = generateLorem(opts, seededSource(seed));
      const [first = '', ...rest] = without.split(/(?<=\.) /);
      expect(first).not.toBe(opening);
      expect(first).toMatch(/^[A-Z][a-z]+( [a-z]+)*\.$/);
      expect(withOpening).toBe([opening, ...rest].join(' '));
    }
  });
});
