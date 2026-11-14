import { describe, expect, it, vi } from 'vitest';
import { MAX_WRITTEN_LENGTH } from '../format/limits.ts';

// Real inputs reach the limit only through ~1,600 levels of nesting, where the library's stack depth (and so whether
// it overflows first) depends on JIT state. A stand-in formatter makes the guard itself deterministic.
const formatted = vi.hoisted(() => ({ length: 0 }));
vi.mock('sql-formatter', () => ({ format: () => 'x'.repeat(formatted.length) }));

const { formatSql } = await import('./sql.ts');
const input = { text: 'select 1', dialect: 'sql', keywordCase: 'upper', indent: 8 } as const;

describe('formatSql output limit', () => {
  it('returns output that is exactly at the shared limit', () => {
    formatted.length = MAX_WRITTEN_LENGTH;
    expect(formatSql(input)).toHaveLength(MAX_WRITTEN_LENGTH);
  });

  it('refuses output above the shared limit with output-too-large, before returning it', () => {
    formatted.length = MAX_WRITTEN_LENGTH + 1;
    expect(() => formatSql(input)).toThrow(expect.objectContaining({ code: 'output-too-large', field: 'text' }));
  });
});
