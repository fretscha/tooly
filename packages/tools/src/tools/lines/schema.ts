import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const TEXT_MAX = 1_000_000;
const AFFIX_MAX = 50;

const affix = (fallback: string) => v.optional(v.pipe(v.string(), v.maxLength(AFFIX_MAX)), fallback);
const flag = (fallback: boolean) => v.optional(v.boolean(), fallback);

export const convertModeSpec = defineModeSpec({
  id: 'convert',
  title: 'Convert',
  input: v.object({
    text: v.pipe(v.string(), v.maxLength(TEXT_MAX)),
    trim: flag(true),
    removeEmpty: flag(true),
    lowercase: flag(false),
    dedupe: flag(false),
    sort: v.optional(v.picklist(['none', 'asc', 'desc']), 'none'),
    reverse: flag(false),
    itemPrefix: affix(''),
    itemSuffix: affix(''),
    separator: affix(', '),
    listPrefix: affix(''),
    listSuffix: affix(''),
  }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  // The costliest accepted input found is a million characters of distinct numeric-looking lines in shuffled order,
  // sorted (about 0.43 s; one-character lines cost about 0.04 s). The server runs it in the worker pool.
  heavy: true,
  persistFields: [
    'trim',
    'removeEmpty',
    'lowercase',
    'dedupe',
    'sort',
    'reverse',
    'itemPrefix',
    'itemSuffix',
    'separator',
    'listPrefix',
    'listSuffix',
  ],
  // A separator may be a line break, which a single-line field cannot hold.
  ui: { fields: { separator: { widget: 'textarea' } } },
  example: {
    text: 'banana\n apple \n\ncherry\napple',
    trim: true,
    removeEmpty: true,
    lowercase: false,
    dedupe: true,
    sort: 'asc',
    reverse: false,
    itemPrefix: '"',
    itemSuffix: '"',
    separator: ', ',
    listPrefix: '[',
    listSuffix: ']',
  },
});

export const linesSpec = defineToolSpec({
  slug: 'lines',
  name: 'List converter',
  description:
    'Turn a pasted column of lines into a list: trim each line, drop empty lines, lower-case, remove duplicates, sort, reverse, wrap every item and join them with a separator of your choice. Takes up to 1,000,000 characters.',
  category: 'text',
  keywords: ['lines', 'list', 'column', 'join', 'split', 'sort', 'dedupe', 'unique', 'trim', 'comma separated'],
  aliases: [{ slug: 'list-converter', mode: 'convert' }],
  modes: [convertModeSpec],
});
