import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// A copy of RegexFlag in core: a schema imports no core values. The g flag is implied, so it is not offered.
export const REGEX_FLAG_IDS = ['i', 'm', 's', 'u', 'v', 'y'] as const;
const SECTIONS = [
  'characters',
  'classes',
  'anchors',
  'quantifiers',
  'groups',
  'lookaround',
  'flags',
  'replacement',
] as const;

const matchSchema = v.object({
  index: v.number(),
  end: v.number(),
  text: v.string(),
  groups: v.array(v.nullable(v.string())),
  named: v.array(v.object({ name: v.string(), value: v.nullable(v.string()) })),
});

export const testModeSpec = defineModeSpec({
  id: 'test',
  title: 'Test',
  input: v.object({
    pattern: v.pipe(v.string(), v.maxLength(1_000)),
    flags: v.optional(v.pipe(v.array(v.picklist(REGEX_FLAG_IDS)), v.maxLength(REGEX_FLAG_IDS.length)), []),
    text: v.pipe(v.string(), v.maxLength(100_000)),
  }),
  output: v.object({ count: v.number(), truncated: v.boolean(), matches: v.array(matchSchema) }),
  runsOn: 'browser',
  // A pattern can backtrack for as long as it likes; the server runs it in the worker pool, which has a time limit.
  heavy: true,
  urlFields: ['flags'],
  persistFields: ['flags'],
  example: { pattern: '(?<word>\\w+)@(\\w+)', flags: ['i'], text: 'ada@example, bob@example' },
});

export const cheatSheetModeSpec = defineModeSpec({
  id: 'cheat-sheet',
  title: 'Cheat sheet',
  input: v.object({}),
  output: v.object({
    entries: v.array(
      v.object({ id: v.string(), section: v.picklist(SECTIONS), syntax: v.string(), meaning: v.string() }),
    ),
  }),
  runsOn: 'browser',
  example: {},
});

export const regexSpec = defineToolSpec({
  slug: 'regex',
  name: 'Regex tester and cheat sheet',
  description:
    'Try a JavaScript regular expression on a text and see every match with its groups, or look up the syntax in a cheat sheet. A pattern of up to 1,000 characters on a text of up to 100,000; at most 1,000 matches are listed, with positions in UTF-16 code units.',
  category: 'text',
  keywords: ['regex', 'regexp', 'regular expression', 'pattern', 'match', 'test', 'groups', 'cheat sheet'],
  aliases: [
    { slug: 'regex-tester', mode: 'test' },
    { slug: 'regex-memo', mode: 'cheat-sheet' },
  ],
  modes: [testModeSpec, cheatSheetModeSpec],
});
