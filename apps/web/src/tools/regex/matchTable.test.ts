import { describe, expect, it } from 'vitest';
import { CELL_BUDGET, TABLE_BUDGET, VALUE_LIMIT, matchTable, type TableMatch } from './matchTable.ts';

const match = (text: string, groups: (string | null)[] = []): TableMatch => ({ index: 0, text, groups, named: [] });
const shownLength = (rows: TableMatch[]): number =>
  rows.reduce((sum, row) => sum + row.text.length + row.groups.reduce((n, g) => n + (g?.length ?? 0), 0), 0);

describe('matchTable', () => {
  it('passes short values through unchanged and reports nothing cut', () => {
    const matches = [match('ab', ['a', null]), { ...match('c'), named: [{ name: 'x', value: 'c' }] }];
    expect(matchTable(matches)).toEqual({ rows: matches, shortened: false, omitted: 0 });
  });

  it('cuts a long value to the limit with an ellipsis', () => {
    const { rows, shortened } = matchTable([match('m', ['g'.repeat(VALUE_LIMIT + 1)])]);
    expect(shortened).toBe(true);
    expect(rows[0]?.groups[0]).toBe(`${'g'.repeat(VALUE_LIMIT)}…`);
  });

  it('never splits a cluster when it cuts', () => {
    const family = '👨‍👩‍👧';
    const { rows } = matchTable([match(`${'a'.repeat(VALUE_LIMIT - 2)}${family}`)]);
    expect(rows[0]?.text).toBe(`${'a'.repeat(VALUE_LIMIT - 2)}…`);
  });

  it('stops at the table budget and says so', () => {
    const matches = Array.from({ length: 1_000 }, () => match('x'.repeat(10_000), ['y'.repeat(10_000)]));
    const { rows, shortened, omitted } = matchTable(matches);
    expect(shortened).toBe(true);
    expect(omitted).toBe(matches.length - rows.length);
    expect(rows.length).toBeLessThan(matches.length);
    expect(shownLength(rows)).toBeLessThanOrEqual(TABLE_BUDGET + 2 * rows.length);
  });

  it('shows at most the cell budget of group cells and counts the matches left out', () => {
    const empty = { index: 0, text: '', groups: Array.from({ length: 500 }, () => ''), named: [] };
    const matches = Array.from({ length: 1_000 }, () => empty);
    const { rows, shortened, omitted } = matchTable(matches);
    // Empty groups lose nothing, so no note about shortened values may show.
    expect(shortened).toBe(false);
    expect(rows).toHaveLength(CELL_BUDGET / 500);
    expect(omitted).toBe(1_000 - rows.length);
  });

  it('counts named groups as cells and an unset group as one cell', () => {
    const row: TableMatch = {
      index: 0,
      text: 'm',
      groups: [null, 'a'],
      named: [{ name: 'n', value: null }],
    };
    const { rows, omitted } = matchTable(Array.from({ length: CELL_BUDGET }, () => row));
    expect(rows).toHaveLength(Math.floor(CELL_BUDGET / 3));
    expect(omitted).toBe(CELL_BUDGET - rows.length);
  });

  it('reports no omitted matches when everything fits', () => {
    expect(matchTable([match('a', ['b'])]).omitted).toBe(0);
  });

  it('never needs to cut the cells of one match: the longest pattern has fewer groups than the budget', () => {
    // The schema allows 1,000 pattern characters and the shortest group, `()`, takes two.
    const groups = new RegExp('()'.repeat(500)).exec('')?.length ?? 0;
    expect(groups - 1).toBe(500);
    expect(groups - 1).toBeLessThan(CELL_BUDGET);
  });
});
