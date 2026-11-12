import { describe, expect, it } from 'vitest';
import { exceedsOutputLimit } from '../api/outputSize.ts';

describe('exceedsOutputLimit', () => {
  it('sums string lengths (UTF-16 units) and byte lengths across nested values', () => {
    const value = { a: 'abc', b: [new Uint8Array(4), { c: '😀' }], n: 5, big: 10n, flag: true, none: null };
    // 3 + 4 + 2 (one emoji is two code units)
    expect(exceedsOutputLimit(value, 9)).toBe(false);
    expect(exceedsOutputLimit(value, 8)).toBe(true);
  });

  it('does not count keys or numbers', () => {
    expect(exceedsOutputLimit({ aVeryLongKeyName: 123_456_789 }, 0)).toBe(false);
  });

  it('stops early instead of walking the whole structure', () => {
    let visited = 0;
    const items = Array.from({ length: 1000 }, (_, i) => ({
      get text() {
        visited++;
        return `row-${String(i)}`;
      },
    }));
    expect(exceedsOutputLimit(items, 10)).toBe(true);
    expect(visited).toBeLessThan(10);
  });

  it('survives cyclic structures and very deep nesting', () => {
    const cyclic: Record<string, unknown> = { text: 'ab' };
    cyclic['self'] = cyclic;
    expect(exceedsOutputLimit(cyclic, 1)).toBe(true);
    let deep: unknown = 'x';
    for (let i = 0; i < 100_000; i++) deep = [deep];
    expect(exceedsOutputLimit(deep, 10)).toBe(false);
  });
});
