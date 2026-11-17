import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const count = (max: number, fallback: number) =>
  v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(max)), fallback);

export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object({
    paragraphs: count(100, 3),
    sentences: count(50, 5),
    words: count(50, 10),
    startWithLorem: v.optional(v.boolean(), true),
    asHtml: v.optional(v.boolean(), false),
  }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  ui: { run: 'submit' },
  persistFields: ['paragraphs', 'sentences', 'words', 'startWithLorem', 'asHtml'],
  example: { paragraphs: 2, sentences: 3, words: 8, startWithLorem: true, asHtml: false },
});

export const loremSpec = defineToolSpec({
  slug: 'lorem',
  name: 'Lorem ipsum generator',
  description:
    'Generate placeholder text: 1 to 100 paragraphs of 1 to 50 sentences, each sentence about the number of words you ask for (within 3 either way), optionally opening with the classic "Lorem ipsum dolor sit amet" line and optionally wrapped in paragraph tags.',
  category: 'text',
  keywords: ['lorem', 'ipsum', 'placeholder', 'dummy text', 'filler', 'paragraphs', 'sentences', 'random text'],
  aliases: [{ slug: 'lorem-ipsum-generator', mode: 'generate' }],
  modes: [generateModeSpec],
});
