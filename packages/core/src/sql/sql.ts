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

// The library's lexer error ends with "at line L column C." and one fixed dialect hint. Anchoring on that hint means
// text quoted from the input earlier in the message cannot be mistaken for the position.
const POSITION = /\bat line (\d{1,9}) column (\d{1,9})\.\n(?:This likely happens[^]*|SQL dialect used: "[a-z0-9]+"\.)$/;

/**
 * The library's messages quote the offending input, so they are never passed on: only a position taken from them as
 * numbers, under a fixed message.
 */
function invalidSql(error: unknown): ToolError {
  // The recursive parser overflows the stack on thousands of nested parentheses.
  if (error instanceof RangeError)
    return new ToolError('invalid-sql', 'The SQL is nested too deeply to format.', { field: 'text' });
  const message = error instanceof Error ? error.message : '';
  const match = POSITION.exec(message);
  const where = match ? ` at line ${match[1] ?? ''}, column ${match[2] ?? ''}` : '';
  return new ToolError('invalid-sql', `The input is not valid SQL for this dialect${where}.`, { field: 'text' });
}

/** Reformats SQL text. Blank input gives blank output. */
export function formatSql({ text, dialect, keywordCase, indent }: SqlFormatInput): string {
  if (text.trim() === '') return '';
  let out: string;
  try {
    out = format(text, { language: dialect, keywordCase, tabWidth: indent });
  } catch (error) {
    throw invalidSql(error);
  }
  if (out.length > MAX_WRITTEN_LENGTH) {
    throw new ToolError(
      'output-too-large',
      `The formatted text would be longer than the limit of ${String(MAX_WRITTEN_LENGTH)} characters. Use a smaller indent or split the input.`,
      { field: 'text' },
    );
  }
  return out;
}
