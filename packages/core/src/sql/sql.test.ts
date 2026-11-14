import { describe, expect, it } from 'vitest';
import { ToolError } from '../errors.ts';
import { SQL_DIALECTS, formatSql, type SqlDialect } from './sql.ts';

const opts = { dialect: 'sql', keywordCase: 'upper', indent: 2 } as const;

function thrown(fn: () => unknown): ToolError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ToolError) return error;
    throw error;
  }
  throw new Error('expected a ToolError');
}

describe('formatSql', () => {
  it('formats a statement', () => {
    expect(formatSql({ text: 'select a,b from t where x=1', ...opts })).toBe(
      'SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1',
    );
  });

  it('applies keyword case and indent', () => {
    expect(formatSql({ text: 'SELECT a FROM t', dialect: 'sql', keywordCase: 'lower', indent: 4 })).toBe(
      'select\n    a\nfrom\n    t',
    );
    expect(formatSql({ text: 'Select a From t', ...opts, keywordCase: 'preserve' })).toContain('Select');
  });

  it('does not alter string literals and comments', () => {
    const out = formatSql({ text: "select 'from  where' as s -- select x\nfrom t", ...opts });
    expect(out).toContain("'from  where'");
    expect(out).toContain('-- select x');
  });

  it('gives empty output for blank input', () => {
    expect(formatSql({ text: '   ', ...opts })).toBe('');
  });

  it('accepts every dialect it lists', () => {
    for (const dialect of SQL_DIALECTS satisfies readonly SqlDialect[])
      expect(formatSql({ text: 'select 1', ...opts, dialect })).toBe('SELECT\n  1');
  });

  it('reports unparseable input as invalid-sql with line and column, without echoing the input', () => {
    const error = thrown(() => formatSql({ text: 'select 1;\nselect `SECRET_TOKEN', ...opts }));
    expect(error.code).toBe('invalid-sql');
    expect(error.field).toBe('text');
    expect(error.message).toContain('line 2, column 8');
    expect(error.message).not.toContain('SECRET_TOKEN');
    expect(String(error.cause)).not.toContain('SECRET_TOKEN');
  });

  it('reports a parser failure without a position as invalid-sql with a fixed message', () => {
    const error = thrown(() => formatSql({ text: 'select (SECRET_TOKEN', ...opts, dialect: 'postgresql' }));
    expect(error.code).toBe('invalid-sql');
    expect(error.message).not.toContain('SECRET_TOKEN');
  });

  it('reports absurd nesting as invalid-sql instead of crashing', () => {
    const error = thrown(() => formatSql({ text: `select ${'('.repeat(20_000)}1${')'.repeat(20_000)}`, ...opts }));
    expect(error.code).toBe('invalid-sql');
    expect(error.message).toContain('nested too deeply');
  });
});
