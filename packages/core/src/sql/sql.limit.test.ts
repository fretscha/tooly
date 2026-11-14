import { describe, expect, it, vi } from 'vitest';
import { MAX_WRITTEN_LENGTH } from '../format/limits.ts';

// Real inputs reach these limits only through shapes whose outcome depends on JIT state (how deep the library's stack
// goes before it overflows), so a stand-in formatter makes each guard deterministic.
const behaviour = vi.hoisted(() => ({ run: (): string => '' }));
vi.mock('sql-formatter', () => ({ format: () => behaviour.run() }));

const { formatSql } = await import('./sql.ts');
const input = { text: 'select 1', dialect: 'sql', keywordCase: 'upper', indent: 8 } as const;

describe('formatSql backstops', () => {
  it('returns output that is exactly at the shared limit', () => {
    behaviour.run = () => 'x'.repeat(MAX_WRITTEN_LENGTH);
    expect(formatSql(input)).toHaveLength(MAX_WRITTEN_LENGTH);
  });

  it('refuses output above the shared limit with output-too-large, before returning it', () => {
    behaviour.run = () => 'x'.repeat(MAX_WRITTEN_LENGTH + 1);
    expect(() => formatSql(input)).toThrow(expect.objectContaining({ code: 'output-too-large', field: 'text' }));
  });

  it('maps a stack overflow to nested-too-deeply', () => {
    behaviour.run = () => {
      throw new RangeError('Maximum call stack size exceeded');
    };
    expect(() => formatSql(input)).toThrow(expect.objectContaining({ code: 'nested-too-deeply' }));
  });

  it('maps a string-length RangeError to output-too-large, not to nesting', () => {
    behaviour.run = () => {
      throw new RangeError('Invalid string length');
    };
    expect(() => formatSql(input)).toThrow(expect.objectContaining({ code: 'output-too-large' }));
  });
});
