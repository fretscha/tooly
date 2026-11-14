import { applyPatch } from 'diff';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { collapseLines, diffText } from './text.ts';

/** The regular expression collapseLines used before; quadratic on a long line that ends in a lone carriage return. */
function collapseLinesByRegExp(text: string): string {
  return text.replace(/[^\r\n]*(?:\r\n|\n|$)/g, (line) => {
    const body = line.replace(/\r?\n$/, '');
    return `${body.replace(/\s+/g, ' ').trim()}${line.slice(body.length)}`;
  });
}

describe('collapseLines', () => {
  it.each([
    ['a  b\n  c \t d  \n', 'a b\nc d\n'],
    ['a  b\r\nc  d', 'a b\r\nc d'],
    ['  \n\n', '\n\n'],
    // A lone carriage return is no line end: the text before it on its line stays as written.
    ['a  b\rc  d\n', 'a  b\rc d\n'],
    ['x  y\ra  b\rc  d', 'x  y\ra  b\rc d'],
    ['a \r', 'a \r'],
    ['\r\r\n  a  ', '\r\r\na'],
    ['', ''],
    [' ', ''],
    ['\u2028a  \u00a0b', 'a b'],
  ])('collapses %j to %j', (text, collapsed) => {
    expect(collapseLines(text)).toBe(collapsed);
  });

  it('gives the same result as the regular expression it replaced', () => {
    const text = fc.string({ unit: fc.constantFrom('a', 'b', ' ', '\t', '\r', '\n', '\u00a0'), maxLength: 40 });
    fc.assert(
      fc.property(text, (t) => {
        expect(collapseLines(t)).toBe(collapseLinesByRegExp(t));
      }),
      { numRuns: 2000 },
    );
  });

  it('handles a schema-size line that ends in a lone carriage return', () => {
    // 500,000 characters is the schema bound of each side; the old expression took minutes on this.
    const before = `${'a'.repeat(499_998)}\rb`;
    const r = diffText({ before, after: 'x', granularity: 'line', ignoreWhitespace: true });
    expect(r.changes).toEqual([
      { kind: 'removed', text: before },
      { kind: 'added', text: 'x' },
    ]);
  });
});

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

  describe('unified patch', () => {
    const numbered = (n: number, change: (i: number) => string | undefined = () => undefined): string =>
      Array.from({ length: n }, (_, i) => `${change(i) ?? `line ${String(i)}`}\n`).join('');

    it('round-trips through applyPatch to the after text, with several hunks', () => {
      const before = numbered(40);
      const after = numbered(40, (i) => (i === 3 || i === 30 ? `changed ${String(i)}` : undefined));
      const { unified } = diffText({ before, after, granularity: 'line', ignoreWhitespace: false });
      expect(unified.match(/^@@ /gm)).toHaveLength(2);
      expect(unified).toMatch(/^--- before$/m);
      expect(applyPatch(before, unified)).toBe(after);
    });

    it('has correct ranges for additions at the start and removals at the end', () => {
      const cases: Array<[string, string]> = [
        ['b\nc\n', 'a\nb\nc\n'],
        ['a\nb\nc\n', 'a\nb\n'],
        ['', 'x\ny\n'],
        ['x\ny\n', ''],
      ];
      for (const [before, after] of cases) {
        const { unified } = diffText({ before, after, granularity: 'line', ignoreWhitespace: false });
        expect(applyPatch(before, unified), JSON.stringify([before, after])).toBe(after);
      }
    });

    it('marks a missing newline at the end of file', () => {
      const { unified } = diffText({ before: 'a\nb', after: 'a\nc\n', granularity: 'line', ignoreWhitespace: false });
      expect(unified).toContain('\\ No newline at end of file');
      expect(applyPatch('a\nb', unified)).toBe('a\nc\n');
    });

    it('describes the original inputs when whitespace is ignored: whitespace-only lines are old-side context', () => {
      const before = 'a  b\nx\nc\n';
      const after = 'a b\ny\nc\n';
      const { unified, changes } = diffText({ before, after, granularity: 'line', ignoreWhitespace: true });
      expect(unified).toMatch(/^ a {2}b$/m);
      expect(unified).not.toMatch(/^[ +-]a b$/m);
      expect(unified).toMatch(/^-x$/m);
      expect(unified).toMatch(/^\+y$/m);
      // The patch applies to the real "before" text; the whitespace-only difference stays untouched.
      expect(applyPatch(before, unified)).toBe('a  b\ny\nc\n');
      expect(changes[0]).toEqual({ kind: 'equal', text: 'a b\n' });
    });
  });

  it('ignoreWhitespace does not apply to characters: multi-line input stays as written', () => {
    const r = diffText({ before: 'a\n b', after: 'a\n c', granularity: 'char', ignoreWhitespace: true });
    expect(r.changes).toEqual([
      { kind: 'equal', text: 'a\n ' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'c' },
    ]);
  });
});
