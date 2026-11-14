import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Mirrors SQL_DIALECTS in @tooly/core: a spec may not import core values, so tool.test.ts pins the two together.
export const SQL_DIALECT_IDS = [
  'sql',
  'postgresql',
  'mysql',
  'mariadb',
  'sqlite',
  'transactsql',
  'plsql',
  'bigquery',
] as const;

export const formatModeSpec = defineModeSpec({
  id: 'format',
  title: 'Format',
  input: v.object({
    text: v.pipe(v.string(), v.maxLength(100_000)),
    dialect: v.optional(v.picklist(SQL_DIALECT_IDS), 'sql'),
    keywordCase: v.optional(v.picklist(['preserve', 'upper', 'lower']), 'upper'),
    indent: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(8)), 2),
  }),
  output: v.object({ text: v.string() }),
  example: { text: 'select a,b from t where x=1', dialect: 'sql', keywordCase: 'upper', indent: 2 },
  runsOn: 'browser',
  heavy: true,
  urlFields: ['dialect', 'keywordCase', 'indent'],
  persistFields: ['dialect', 'keywordCase', 'indent'],
});

export const sqlFormatSpec = defineToolSpec({
  slug: 'sql-format',
  name: 'SQL formatter',
  description:
    'Format SQL queries for several dialects: one clause per line, chosen keyword case and indent. Input up to 100,000 characters, at most 2,000 semicolons, 256 levels of parentheses or brackets and 500 CASE words; deeply nested SQL repeated many times is refused. Nesting is counted on the raw characters, so brackets inside string literals or comments count too; unusual input that slips past the check is stopped by the time limit instead of a clean error.',
  category: 'data-formats',
  keywords: ['sql', 'format', 'prettify', 'beautify', 'query', 'postgresql', 'mysql', 'sqlite'],
  aliases: [{ slug: 'sql-prettify', mode: 'format' }],
  modes: [formatModeSpec],
});
