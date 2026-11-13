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
});
