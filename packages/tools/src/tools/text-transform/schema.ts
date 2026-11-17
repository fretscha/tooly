import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const CASE_TEXT_MAX = 100_000;
const TEXT_MAX = 10_000;
const KEEP_MAX = 100;

const keepCount = (fallback: number) =>
  v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(KEEP_MAX)), fallback);

export const caseModeSpec = defineModeSpec({
  id: 'case',
  title: 'Case styles',
  input: v.object({ text: v.pipe(v.string(), v.maxLength(CASE_TEXT_MAX)) }),
  output: v.object({
    lower: v.string(),
    upper: v.string(),
    camel: v.string(),
    pascal: v.string(),
    capital: v.string(),
    sentence: v.string(),
    constant: v.string(),
    snake: v.string(),
    kebab: v.string(),
    dot: v.string(),
    path: v.string(),
    train: v.string(),
  }),
  runsOn: 'browser',
  // Twelve change-case calls per line: 50,000 short lines took about 0.2 s on a fast laptop, more on a server CPU,
  // and an inline call on the server's event loop cannot be stopped by the call time limit.
  heavy: true,
  example: { text: 'fooBar baz-qux' },
});

export const slugModeSpec = defineModeSpec({
  id: 'slug',
  title: 'Slug',
  input: v.object({
    text: v.pipe(v.string(), v.maxLength(TEXT_MAX)),
    separator: v.optional(v.picklist(['hyphen', 'underscore']), 'hyphen'),
    lowercase: v.optional(v.boolean(), true),
  }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  persistFields: ['separator', 'lowercase'],
  example: { text: 'Déjà Vu & Füße!', separator: 'hyphen', lowercase: true },
});

export const numeronymModeSpec = defineModeSpec({
  id: 'numeronym',
  title: 'Numeronym',
  input: v.object({ text: v.pipe(v.string(), v.maxLength(TEXT_MAX)) }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  example: { text: 'internationalization and localization' },
});

// The text is what is being protected, so it stays out of the URL and of browser storage. 'live' is explicit because
// a secret mode would otherwise wait for a button: hiding characters only reads the field and sends nothing anywhere.
export const obfuscateModeSpec = defineModeSpec({
  id: 'obfuscate',
  title: 'Obfuscate',
  input: v.object({
    text: v.pipe(v.string(), v.maxLength(TEXT_MAX)),
    keepFirst: keepCount(4),
    keepLast: keepCount(4),
    keepSpaces: v.optional(v.boolean(), true),
  }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  secret: true,
  ui: { run: 'live' },
  example: { text: 'Lorem ipsum dolor', keepFirst: 4, keepLast: 4, keepSpaces: true },
});

export const textTransformSpec = defineToolSpec({
  slug: 'text-transform',
  name: 'Text transform',
  description:
    'Rewrite text: convert it to twelve case styles at once, make a URL slug, shorten long words to numeronyms such as i18n, or hide all but the first and last characters. Case conversion takes up to 100,000 characters, the other modes up to 10,000.',
  category: 'text',
  keywords: [
    'text',
    'case',
    'camelcase',
    'snake case',
    'kebab case',
    'slug',
    'slugify',
    'numeronym',
    'i18n',
    'obfuscate',
    'mask',
    'redact',
  ],
  aliases: [
    { slug: 'case-converter', mode: 'case' },
    { slug: 'slugify-string', mode: 'slug' },
    { slug: 'numeronym-generator', mode: 'numeronym' },
    { slug: 'string-obfuscator', mode: 'obfuscate' },
  ],
  modes: [caseModeSpec, slugModeSpec, numeronymModeSpec, obfuscateModeSpec],
});
