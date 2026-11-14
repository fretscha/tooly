import { describe, expect, it } from 'vitest';
import { ToolError } from '../errors.ts';
import {
  MAX_CASES,
  MAX_NESTING,
  MAX_NESTING_BUDGET,
  MAX_STATEMENTS,
  SQL_DIALECTS,
  formatSql,
  type SqlDialect,
} from './sql.ts';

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

  describe("pre-checks that bound the library's time and memory", () => {
    const run = (text: string) => formatSql({ text, ...opts });

    it('allows exactly MAX_STATEMENTS semicolons and refuses one more', () => {
      expect(() => run(';'.repeat(MAX_STATEMENTS))).not.toThrow();
      expect(thrown(() => run(';'.repeat(MAX_STATEMENTS + 1))).code).toBe('too-many-statements');
    });

    it('allows nesting of exactly MAX_NESTING parentheses and refuses one more', () => {
      const nested = (n: number) => `select ${'('.repeat(n)}1${')'.repeat(n)}`;
      expect(() => run(nested(MAX_NESTING))).not.toThrow();
      expect(thrown(() => run(nested(MAX_NESTING + 1))).code).toBe('nested-too-deeply');
    });

    it('counts square brackets in the nesting depth, mixed with parentheses', () => {
      const text = `select ${'(['.repeat(MAX_NESTING / 2 + 1)}1`;
      expect(thrown(() => formatSql({ text, ...opts, dialect: 'bigquery' })).code).toBe('nested-too-deeply');
    });

    // The budget is the sum, over every opener, of the depth it opens at: a nest n deep costs n(n+1)/2, so 24 levels
    // cost 300 and MAX_NESTING_BUDGET / 300 such statements use it up exactly.
    it('allows a nesting budget of exactly MAX_NESTING_BUDGET and refuses one more opener', () => {
      const statement = `select ${'('.repeat(24)}1${')'.repeat(24)};`;
      const atBudget = statement.repeat(MAX_NESTING_BUDGET / 300);
      expect(() => run(atBudget)).not.toThrow();
      expect(thrown(() => run(`${atBudget}select (1);`)).code).toBe('nested-too-deeply');
    });

    it('refuses deep nesting repeated across statements, though each statement is within the depth cap', () => {
      const statement = `select ${'('.repeat(250)}1${')'.repeat(250)};`;
      expect(thrown(() => run(statement.repeat(190))).code).toBe('nested-too-deeply');
      const subselects = `${'select * from ('.repeat(250)}select 1${') t'.repeat(250)};`;
      expect(thrown(() => run(subselects.repeat(20))).code).toBe('nested-too-deeply');
    });

    // This script uses about 19,000 of the 150,000 budget (counted by the same rule).
    it('formats a realistic 2,000-statement script far inside the budget', () => {
      const script = Array.from({ length: MAX_STATEMENTS }, (_, i) =>
        i % 2 === 0
          ? `insert into t (a, b, c) values (${String(i)}, 'x', lower('Y')), (2, upper('z'), coalesce(1, 2));`
          : `select max(a), coalesce(sum(b), 0) from (select a, b from (select a, b from u where c in (1, 2, 3)) x) y;`,
      ).join('\n');
      expect(() => run(script)).not.toThrow();
    });

    it('allows MAX_CASES case words, any letter case, and refuses one more', () => {
      // `end` also closes begin/if blocks in some dialects, so depth cannot be derived from it soundly: the cap is on
      // the number of case words instead.
      const cases = (n: number) => `select ${'CaSe when a then 1 end, '.repeat(n)}1`;
      expect(() => run(cases(MAX_CASES))).not.toThrow();
      expect(thrown(() => run(cases(MAX_CASES + 1))).code).toBe('nested-too-deeply');
    });

    it('does not count case inside a longer word', () => {
      expect(() => run(`select ${'lowercase, '.repeat(MAX_CASES + 1)}1`)).not.toThrow();
    });

    it('refuses inputs within the size bound before the library sees them', () => {
      expect(thrown(() => run(';'.repeat(100_000))).code).toBe('too-many-statements');
      expect(thrown(() => run('('.repeat(100_000))).code).toBe('nested-too-deeply');
    });

    // Known, accepted behaviour: the scan is linear and does not tokenise, so a semicolon or parenthesis inside a
    // string literal or comment counts too. Over-counting is safe; the caps are far above ordinary scripts.
    it('counts semicolons and parentheses inside string literals', () => {
      expect(thrown(() => run(`select '${';'.repeat(MAX_STATEMENTS + 1)}'`)).code).toBe('too-many-statements');
      expect(thrown(() => run(`select '${'('.repeat(MAX_NESTING + 1)}'`)).code).toBe('nested-too-deeply');
    });

    it('names no input in the refusal messages', () => {
      for (const text of [`select 'SECRET'${';'.repeat(MAX_STATEMENTS + 1)}`, `SECRET${'('.repeat(MAX_NESTING + 1)}`])
        expect(thrown(() => run(text)).message).not.toContain('SECRET');
    });

    it('formats an ordinary script of a few thousand statements within the cap', () => {
      expect(() => run('select a from t;\n'.repeat(MAX_STATEMENTS))).not.toThrow();
    });
  });
});
