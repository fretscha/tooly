import { describe, expect, it } from 'vitest';
import { TABLE_BUDGET, VALUE_LIMIT, matchTable, type TableMatch } from './matchTable.ts';

const match = (text: string, groups: (string | null)[] = []): TableMatch => ({ index: 0, text, groups, named: [] });
const shownLength = (rows: TableMatch[]): number =>
  rows.reduce((sum, row) => sum + row.text.length + row.groups.reduce((n, g) => n + (g?.length ?? 0), 0), 0);

describe('matchTable', () => {
  it('passes short values through unchanged and reports nothing cut', () => {
    const matches = [match('ab', ['a', null]), { ...match('c'), named: [{ name: 'x', value: 'c' }] }];
    expect(matchTable(matches)).toEqual({ rows: matches, cut: false });
  });

  it('cuts a long value to the limit with an ellipsis', () => {
    const { rows, cut } = matchTable([match('m', ['g'.repeat(VALUE_LIMIT + 1)])]);
    expect(cut).toBe(true);
    expect(rows[0]?.groups[0]).toBe(`${'g'.repeat(VALUE_LIMIT)}…`);
  });

  it('never splits a cluster when it cuts', () => {
    const family = '👨‍👩‍👧';
    const { rows } = matchTable([match(`${'a'.repeat(VALUE_LIMIT - 2)}${family}`)]);
    expect(rows[0]?.text).toBe(`${'a'.repeat(VALUE_LIMIT - 2)}…`);
  });

  it('stops at the table budget and says so', () => {
    const matches = Array.from({ length: 1_000 }, () => match('x'.repeat(10_000), ['y'.repeat(10_000)]));
    const { rows, cut } = matchTable(matches);
    expect(cut).toBe(true);
    expect(rows.length).toBeLessThan(matches.length);
    expect(shownLength(rows)).toBeLessThanOrEqual(TABLE_BUDGET + 2 * rows.length);
  });
});
