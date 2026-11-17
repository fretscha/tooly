import { countWordLike, eachGrapheme } from '../text/segment.ts';

export interface TextStats {
  characters: number;
  charactersNoSpaces: number;
  words: number;
  lines: number;
  codePoints: number;
  bytes: number;
}

const WHITE_SPACE = /^\s+$/u;

/**
 * Counts in one pass over the text and iterates the segmenters instead of materialising them: a million characters
 * would otherwise allocate a million cluster strings.
 */
export function countText(text: string): TextStats {
  let codePoints = 0;
  let bytes = 0;
  let breaks = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    codePoints++;
    if (unit < 0x80) {
      bytes += 1;
      if (unit === 0x0a) breaks++;
      else if (unit === 0x0d) {
        // CRLF is one break: count it at the CR and skip the LF.
        breaks++;
        if (text.charCodeAt(i + 1) === 0x0a) {
          i++;
          codePoints++;
          bytes += 1;
        }
      }
    } else if (unit < 0x800) {
      bytes += 2;
    } else if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length && isLowSurrogate(text.charCodeAt(i + 1))) {
      bytes += 4;
      i++;
    } else {
      // A lone surrogate is 3 bytes: what TextEncoder writes for its replacement character.
      bytes += 3;
    }
  }

  let characters = 0;
  let charactersNoSpaces = 0;
  for (const cluster of eachGrapheme(text)) {
    characters++;
    if (!WHITE_SPACE.test(cluster)) charactersNoSpaces++;
  }

  const words = countWordLike(text);
  const endsWithBreak = text.endsWith('\n') || text.endsWith('\r');
  const lines = text === '' ? 0 : breaks + (endsWithBreak ? 0 : 1);
  return { characters, charactersNoSpaces, words, lines, codePoints, bytes };
}

function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff;
}
