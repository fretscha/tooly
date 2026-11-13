import { describe, expect, it } from 'vitest';
import { diffText } from './text.ts';

describe('diffText', () => {
  it('line diff', () => {
    const r = diffText({ before: 'a\nb\nc\n', after: 'a\nx\nc\n', granularity: 'line', ignoreWhitespace: false });
    expect(r.changes).toEqual([
      { kind: 'equal', text: 'a\n' },
      { kind: 'removed', text: 'b\n' },
      { kind: 'added', text: 'x\n' },
      { kind: 'equal', text: 'c\n' },
    ]);
    expect(r).toMatchObject({ added: 1, removed: 1 });
    expect(r.unified).toMatch(/^-b$/m);
    expect(r.unified).toMatch(/^\+x$/m);
  });

  it('identical texts', () => {
    expect(diffText({ before: 'same', after: 'same', granularity: 'word', ignoreWhitespace: false })).toMatchObject({
      changes: [{ kind: 'equal', text: 'same' }],
      added: 0,
      removed: 0,
      unified: '',
    });
  });

  it('whitespace-only differences can be ignored', () => {
    const input = { before: 'a  b\n', after: 'a b  \n', granularity: 'line' as const };
    expect(diffText({ ...input, ignoreWhitespace: true })).toMatchObject({ added: 0, removed: 0, unified: '' });
    expect(diffText({ ...input, ignoreWhitespace: false })).toMatchObject({ added: 1, removed: 1 });
  });

  it('shows the original lines when whitespace is ignored', () => {
    const r = diffText({ before: 'a  b\nx\n', after: 'a b\ny\n', granularity: 'line', ignoreWhitespace: true });
    expect(r.changes).toEqual([
      { kind: 'equal', text: 'a b\n' },
      { kind: 'removed', text: 'x\n' },
      { kind: 'added', text: 'y\n' },
    ]);
  });

  it('astral characters are never split', () => {
    const r = diffText({ before: '👋a', after: '👍a', granularity: 'char', ignoreWhitespace: false });
    expect(r.changes).toEqual([
      { kind: 'removed', text: '👋' },
      { kind: 'added', text: '👍' },
      { kind: 'equal', text: 'a' },
    ]);
  });

  it('word granularity marks the changed word', () => {
    const r = diffText({
      before: 'the quick fox',
      after: 'the slow fox',
      granularity: 'word',
      ignoreWhitespace: false,
    });
    expect(r.changes.filter((c) => c.kind === 'removed').map((c) => c.text.trim())).toEqual(['quick']);
    expect(r.changes.filter((c) => c.kind === 'added').map((c) => c.text.trim())).toEqual(['slow']);
  });

  it('two large unrelated texts are refused, not ground through', () => {
    const lines = (p: string) => Array.from({ length: 30_000 }, (_, i) => `${p}${String(i)}`).join('\n');
    expect(() =>
      diffText({ before: lines('a'), after: lines('b'), granularity: 'line', ignoreWhitespace: false }),
    ).toThrow(expect.objectContaining({ code: 'diff-too-large' }));
    // Not an assertion about speed: the search itself needs a few seconds before it gives up.
  }, 30_000);
});
