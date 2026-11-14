import { format } from 'sql-formatter';
import { ToolError } from '../errors.ts';
import { MAX_WRITTEN_LENGTH } from '../format/limits.ts';

export const SQL_DIALECTS = [
  'sql',
  'postgresql',
  'mysql',
  'mariadb',
  'sqlite',
  'transactsql',
  'plsql',
  'bigquery',
] as const;
export type SqlDialect = (typeof SQL_DIALECTS)[number];

export interface SqlFormatInput {
  text: string;
  dialect: SqlDialect;
  keywordCase: 'preserve' | 'upper' | 'lower';
  indent: number;
}

/*
 * Linear pre-checks that run before the library. Its memory grows roughly quadratically with the number of
 * statements, and its time and output with the nesting depth, so a small input can exhaust a 256 MB worker or the
 * 5 s browser limit. Measured on the library (worker thread, 256 MB old generation, indent 8):
 * 10,000 `;` run out of memory, 5,000 take 215 MB; 500 nested parentheses take 0.4 s and 1,000 take 1.4 s.
 * The caps sit far above ordinary scripts and leave headroom under those figures.
 */
export const MAX_STATEMENTS = 2_000;
export const MAX_NESTING = 256;
/** Cap on the case words of the whole text, not on their depth: see assertWithinCaps. */
export const MAX_CASES = 500;
/**
 * Cap on the sum, over every opener, of the depth it opens at. The depth cap alone bounds one nest, but the output is
 * written per level at an indent proportional to depth, so many deep nests in one text cost their sum: 190
 * statements 250 deep took 16 s and 300 MB. A statement nested n deep costs about n(n+1)/2.
 */
export const MAX_NESTING_BUDGET = 150_000;

function assertWithinCaps(text: string): void {
  let statements = 0;
  let depth = 0;
  let budget = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 59) {
      if (++statements > MAX_STATEMENTS)
        throw new ToolError('too-many-statements', `The input has more than ${String(MAX_STATEMENTS)} statements.`, {
          field: 'text',
        });
    } else if (c === 40 || c === 91) {
      depth++;
      budget += depth;
      if (depth > MAX_NESTING || budget > MAX_NESTING_BUDGET) throw tooDeep();
    } else if ((c === 41 || c === 93) && depth > 0) {
      depth--;
    }
  }
  // `end` also closes begin and if blocks in some dialects, so a case/end depth could be under-counted; counting the
  // case words themselves can only over-count. Like the characters above, they are counted inside literals too.
  const caseWord = /\bcase\b/gi;
  for (let cases = 0; caseWord.test(text);) if (++cases > MAX_CASES) throw tooDeep();
}

function tooDeep(): ToolError {
  return new ToolError('nested-too-deeply', 'The SQL is nested too deeply to format.', { field: 'text' });
}

// The library's lexer error ends with "at line L column C." and one fixed dialect hint. Anchoring on that hint means
// text quoted from the input earlier in the message cannot be mistaken for the position.
const POSITION = /\bat line (\d{1,9}) column (\d{1,9})\.\n(?:This likely happens[^]*|SQL dialect used: "[a-z0-9]+"\.)$/;

/**
 * The library's messages quote the offending input, so they are never passed on: only a position taken from them as
 * numbers, under a fixed message.
 */
function invalidSql(error: unknown): ToolError {
  // Backstop for what the pre-checks miss. A RangeError is a stack overflow or, when the output string would be too
  // long, an invalid string length; only the first one is about nesting.
  if (error instanceof RangeError) return /call stack/i.test(error.message) ? tooDeep() : tooLarge();
  const message = error instanceof Error ? error.message : '';
  const match = POSITION.exec(message);
  const where = match ? ` at line ${match[1] ?? ''}, column ${match[2] ?? ''}` : '';
  return new ToolError('invalid-sql', `The input is not valid SQL for this dialect${where}.`, { field: 'text' });
}

/** Reformats SQL text. Blank input gives blank output. */
export function formatSql({ text, dialect, keywordCase, indent }: SqlFormatInput): string {
  if (text.trim() === '') return '';
  assertWithinCaps(text);
  let out: string;
  try {
    out = format(text, { language: dialect, keywordCase, tabWidth: indent });
  } catch (error) {
    throw invalidSql(error);
  }
  if (out.length > MAX_WRITTEN_LENGTH) {
    throw tooLarge();
  }
  return out;
}

function tooLarge(): ToolError {
  return new ToolError(
    'output-too-large',
    `The formatted text would be longer than the limit of ${String(MAX_WRITTEN_LENGTH)} characters. Use a smaller indent or split the input.`,
    { field: 'text' },
  );
}
