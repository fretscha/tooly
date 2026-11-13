import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const side = v.pipe(v.string(), v.maxLength(500_000));

export const textModeSpec = defineModeSpec({
  id: 'text',
  title: 'Text',
  input: v.object({
    before: side,
    after: side,
    granularity: v.optional(v.picklist(['line', 'word', 'char']), 'line'),
    ignoreWhitespace: v.optional(v.boolean(), false),
  }),
  output: v.object({
    changes: v.array(v.object({ kind: v.picklist(['equal', 'added', 'removed']), text: v.string() })),
    added: v.number(),
    removed: v.number(),
    unified: v.string(),
  }),
  example: { before: 'a\nb\nc\n', after: 'a\nx\nc\n', granularity: 'line' },
  runsOn: 'browser',
  // The edit search is quadratic in the edit length (capped at 20,000 tokens).
  heavy: true,
  urlFields: ['granularity', 'ignoreWhitespace'],
});

export const jsonModeSpec = defineModeSpec({
  id: 'json',
  title: 'JSON',
  input: v.object({ before: side, after: side }),
  output: v.object({
    equal: v.boolean(),
    changes: v.array(
      v.object({
        path: v.string(),
        kind: v.picklist(['added', 'removed', 'changed']),
        before: v.optional(v.string()),
        after: v.optional(v.string()),
      }),
    ),
    truncated: v.boolean(),
  }),
  example: { before: '{"a":1,"b":[1,2]}', after: '{"a":1,"b":[1,3],"c":true}' },
  runsOn: 'browser',
  heavy: true,
});

export const diffSpec = defineToolSpec({
  slug: 'diff',
  name: 'Diff',
  description:
    'Compare two texts by line, word or character, or compare two JSON documents by structure. Large integers keep every digit and key order does not matter.',
  category: 'data-formats',
  keywords: ['diff', 'compare', 'difference', 'patch', 'unified', 'json', 'text', 'merge'],
  aliases: [
    { slug: 'text-diff', mode: 'text' },
    { slug: 'json-diff', mode: 'json' },
  ],
  modes: [textModeSpec, jsonModeSpec],
});
