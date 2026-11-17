import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { countText } from './textstats.ts';

describe('countText', () => {
  it('counts', () => {
    expect(countText('')).toEqual({
      characters: 0,
      charactersNoSpaces: 0,
      words: 0,
      lines: 0,
      codePoints: 0,
      bytes: 0,
    });
    expect(countText('Hello, wörld! 👨‍👩‍👧')).toEqual({
      characters: 15,
      charactersNoSpaces: 13,
      words: 2,
      lines: 1,
      codePoints: 19,
      bytes: 33,
    });
    expect(countText('a\nb\r\nc\n')).toMatchObject({ lines: 3, words: 3 });
    expect(countText('\n')).toMatchObject({ lines: 1, characters: 1, words: 0 });
    expect(countText("don't stop")).toMatchObject({ words: 2 });
    expect(countText('\ud83d')).toMatchObject({ bytes: 3, codePoints: 1 });
  });

  it('counts a CRLF pair as one white-space character and one line break', () => {
    expect(countText('a\r\nb')).toMatchObject({ characters: 3, charactersNoSpaces: 2, lines: 2 });
  });

  it('ends a line at a lone carriage return', () => {
    expect(countText('a\rb')).toMatchObject({ lines: 2 });
  });

  it('counts white-space-only text as characters without words', () => {
    expect(countText(' \t ')).toMatchObject({ characters: 3, charactersNoSpaces: 0, words: 0, lines: 1 });
  });

  it('counts a lone low surrogate as 3 bytes', () => {
    expect(countText('a\udc00b')).toMatchObject({ bytes: 5, codePoints: 3 });
  });

  it('agrees with the platform on any text without lone surrogates', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 200 }), (text) => {
        const counted = countText(text);
        expect(counted.bytes).toBe(new TextEncoder().encode(text).length);
        expect(counted.codePoints).toBe(Array.from(text).length);
      }),
    );
  });
});
