import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const TEXT_MAX = 1_000_000;

export const countModeSpec = defineModeSpec({
  id: 'count',
  title: 'Count',
  input: v.object({ text: v.pipe(v.string(), v.maxLength(TEXT_MAX)) }),
  output: v.object({
    characters: v.number(),
    charactersNoSpaces: v.number(),
    words: v.number(),
    lines: v.number(),
    codePoints: v.number(),
    bytes: v.number(),
  }),
  runsOn: 'browser',
  // Segmenting a million characters takes noticeable time; the server runs it in the worker pool.
  heavy: true,
  example: { text: 'Hello, wörld!\nSecond line.' },
});

export const textStatsSpec = defineToolSpec({
  slug: 'text-stats',
  name: 'Text statistics',
  description:
    'Count the characters, words, lines, Unicode code points and UTF-8 bytes of a text. Characters are what a reader sees, so an emoji or an accented letter counts once. Takes up to 1,000,000 characters.',
  category: 'text',
  keywords: ['text', 'statistics', 'count', 'characters', 'words', 'lines', 'bytes', 'length', 'code points'],
  aliases: [{ slug: 'text-statistics', mode: 'count' }],
  modes: [countModeSpec],
});
