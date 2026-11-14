import { describe, expect, it } from 'vitest';
import { diffJson } from './json.ts';

describe('diffJson', () => {
  it('reports pointers and keeps big integers', () => {
    expect(
      diffJson({
        before: '{"a":1,"b":[1,2],"c":9223372036854775807}',
        after: '{"a":1,"b":[1,3],"c":9223372036854775808,"d":null}',
      }),
    ).toEqual({
      equal: false,
      truncated: false,
      changes: [
        { path: '/b/1', kind: 'changed', before: '2', after: '3' },
        { path: '/c', kind: 'changed', before: '9223372036854775807', after: '9223372036854775808' },
        { path: '/d', kind: 'added', after: 'null' },
      ],
    });
  });

  it('key order and number spelling do not count', () => {
    expect(diffJson({ before: '{"a":1,"b":2.0,"c":1e2,"z":-0}', after: '{"z":0,"c":100,"b":2,"a":1}' })).toMatchObject({
      equal: true,
      changes: [],
    });
  });

  it('compares a schema-size number with a long run of inner zeros', () => {
    // 500,000 characters is the schema bound of each side; trimming the zeros by regular expression took minutes.
    const before = `1${'0'.repeat(499_998)}1`;
    expect(diffJson({ before, after: '2' })).toEqual({
      equal: false,
      truncated: false,
      changes: [{ path: '', kind: 'changed', before: `${before.slice(0, 199)}…`, after: '2' }],
    });
    expect(diffJson({ before: `1${'0'.repeat(499_998)}`, after: '1e499998' })).toMatchObject({ equal: true });
  });

  it('pointer escaping, removed keys, type changes, longer lists', () => {
    expect(diffJson({ before: '{"a/b":1,"x~y":[1],"t":1}', after: '{"x~y":[1,2],"t":"1"}' }).changes).toEqual([
      { path: '/a~1b', kind: 'removed', before: '1' },
      { path: '/t', kind: 'changed', before: '1', after: '"1"' },
      { path: '/x~0y/1', kind: 'added', after: '2' },
    ]);
  });

  it('orders list indexes numerically and compares the root', () => {
    const before = JSON.stringify(Array.from({ length: 12 }, () => 0));
    const after = JSON.stringify(Array.from({ length: 12 }, (_, i) => (i === 2 || i === 10 ? 1 : 0)));
    expect(diffJson({ before, after }).changes.map((c) => c.path)).toEqual(['/2', '/10']);
    expect(diffJson({ before: '1', after: '[]' }).changes).toEqual([
      { path: '', kind: 'changed', before: '1', after: '[]' },
    ]);
  });

  it('clips long values to 200 characters', () => {
    const r = diffJson({ before: '{"a":"x"}', after: `{"a":"${'y'.repeat(500)}"}` });
    expect(r.changes[0]?.after).toHaveLength(200);
  });

  it('more than 1000 changes are truncated; invalid JSON names the side', () => {
    const list = (n: number) => JSON.stringify(Array.from({ length: 1500 }, (_, i) => i + n));
    const big = diffJson({ before: list(0), after: list(5000) });
    expect(big.truncated).toBe(true);
    expect(big.changes).toHaveLength(1000);
    expect(() => diffJson({ before: '{', after: '{}' })).toThrow(
      expect.objectContaining({ code: 'invalid-json', field: 'before' }),
    );
    expect(() => diffJson({ before: '{}', after: '{' })).toThrow(
      expect.objectContaining({ code: 'invalid-json', field: 'after' }),
    );
  });

  it('refuses a result whose paths would be enormous', () => {
    // Every change repeats the full path of its parents: 20 keys of 1,000 characters, 1,000 changed leaves.
    const nest = (leaf: string): string =>
      Array.from({ length: 20 }, (_, i) => `{"${String(i).padEnd(1000, 'k')}":`).join('') + leaf + '}'.repeat(20);
    const leaves = (n: number) => JSON.stringify(Array.from({ length: 1000 }, () => n));
    expect(() => diffJson({ before: nest(leaves(0)), after: nest(leaves(1)) })).toThrow(
      expect.objectContaining({ code: 'output-too-large' }),
    );
  });

  it('clips by code point and marks the cut', () => {
    const r = diffJson({ before: '{"a":"x"}', after: `{"a":"${'👍'.repeat(300)}"}` });
    const shown = r.changes[0]?.after ?? '';
    expect(Array.from(shown)).toHaveLength(200);
    expect(shown.endsWith('…')).toBe(true);
    expect(shown.slice(0, -1)).not.toMatch(/[\ud800-\udbff]$/);
    expect(diffJson({ before: '1', after: '2' }).changes[0]?.after).toBe('2');
  });

  it('does not echo key names in a duplicate-key error', () => {
    let message = '';
    try {
      diffJson({ before: '{"secret":1,"secret":2}', after: '{}' });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toMatch(/: Duplicate key at line 1, column \d+$/);
  });
});
